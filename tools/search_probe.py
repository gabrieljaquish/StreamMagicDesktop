#!/usr/bin/env python3
"""Read-only probe for cross-source search research.

Usage:  python3 tools/search_probe.py <streamer-ip> [--out captures] [--query "Bill Evans"]

Standard library only. Nothing here changes state on any device:
  * UPnP: fetches device descriptions and SCPDs, and sends only the read actions
    GetSearchCapabilities, GetSortCapabilities, Browse and Search to ContentDirectory.
    No AVTransport or RenderingControl action is sent.
  * SSDP: one M-SEARCH for MediaServer:1 on the LAN.
  * SMOIP: parameterless GETs only (a query string would be a write).
Everything lands in <out>/<timestamp>-search-probe/.
"""

from __future__ import annotations

import argparse
import json
import re
import socket
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from html import escape
from pathlib import Path

UA = "StreamSorcerer-search-probe/0.1"
NS = {
    "d": "urn:schemas-upnp-org:device-1-0",
    "didl": "urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/",
    "dc": "http://purl.org/dc/elements/1.1/",
    "upnp": "urn:schemas-upnp-org:metadata-1-0/upnp/",
}
CD = "urn:schemas-upnp-org:service:ContentDirectory:1"

SMOIP_READS = ["system/sources", "presets/list", "queue/list", "queue/info", "zone/play_state",
               "system/services", "system/upnp"]
# Parameterless GETs on names a search/browse API might use. 404 = not there.
SMOIP_GUESSES = [
    "search", "search/spec", "media/search", "browse", "browse/spec", "media",
    "library", "library/browse", "library/search", "upnp", "upnp/servers", "upnp/browse",
    "system/upnp/servers", "media_servers", "servers", "content", "content/browse",
    "stream/browse", "stream/search", "streaming", "services", "services/search",
    "system/services/spec", "tidal", "tidal/search", "qobuz", "qobuz/search", "airable",
    "queue/add/spec", "queue/list/spec", "queue/spec", "queue/play/spec",
    "zone/browse", "zone/search", "favourites", "favorites", "recents", "history",
]


def http(url: str, data: bytes | None = None, headers: dict | None = None, timeout: float = 8.0):
    h = {"User-Agent": UA}
    h.update(headers or {})
    req = urllib.request.Request(url, data=data, headers=h, method="POST" if data else "GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")
    except Exception as e:  # noqa: BLE001
        return None, f"{type(e).__name__}: {e}"


def soap(control_url: str, action: str, args: dict[str, str], service: str = CD):
    body_args = "".join(f"<{k}>{escape(str(v))}</{k}>" for k, v in args.items())
    env = (
        '<?xml version="1.0" encoding="utf-8"?>'
        '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" '
        's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body>'
        f'<u:{action} xmlns:u="{service}">{body_args}</u:{action}></s:Body></s:Envelope>'
    )
    return http(control_url, env.encode(), {
        "Content-Type": 'text/xml; charset="utf-8"',
        "SOAPACTION": f'"{service}#{action}"',
    }, timeout=15)


def soap_value(xml: str, tag: str) -> str | None:
    m = re.search(rf"<{tag}[^>]*>(.*?)</{tag}>", xml, re.S)
    if not m:
        return None
    import html
    return html.unescape(m.group(1))


def parse_didl(didl: str) -> list[dict]:
    out = []
    try:
        root = ET.fromstring(didl)
    except ET.ParseError:
        return out
    for el in root:
        kind = el.tag.split("}")[-1]
        rec = {"kind": kind, "id": el.get("id"), "parentID": el.get("parentID"),
               "childCount": el.get("childCount")}
        for child in el:
            tag = child.tag.split("}")[-1]
            if tag == "res":
                rec.setdefault("res", []).append({"url": child.text, **child.attrib})
            else:
                key = tag if tag not in rec else tag
                if child.attrib.get("role"):
                    key = f"{tag}[{child.attrib['role']}]"
                rec.setdefault(key, child.text)
        out.append(rec)
    return out


def describe(desc_url: str, outdir: Path, label: str) -> dict:
    code, xml = http(desc_url)
    (outdir / f"{label}-description.xml").write_text(xml)
    info = {"description_url": desc_url, "http": code, "services": []}
    if code != 200:
        return info
    try:
        root = ET.fromstring(xml)
    except ET.ParseError as e:
        info["error"] = str(e)
        return info
    base = root.findtext("d:URLBase", default="", namespaces=NS) or desc_url
    dev = root.find(".//d:device", NS)
    for f in ("friendlyName", "manufacturer", "modelName", "modelNumber", "deviceType", "UDN"):
        info[f] = dev.findtext(f"d:{f}", default=None, namespaces=NS) if dev is not None else None
    for svc in root.iter(f"{{{NS['d']}}}service"):
        s = {k: svc.findtext(f"d:{k}", default="", namespaces=NS)
             for k in ("serviceType", "serviceId", "SCPDURL", "controlURL", "eventSubURL")}
        s["scpd_abs"] = urllib.parse.urljoin(base, s["SCPDURL"])
        s["control_abs"] = urllib.parse.urljoin(base, s["controlURL"])
        sc, sx = http(s["scpd_abs"])
        name = s["serviceId"].split(":")[-1] or s["serviceType"].split(":")[-2]
        (outdir / f"{label}-scpd-{name}.xml").write_text(sx)
        s["scpd_http"] = sc
        s["actions"] = re.findall(r"<action>\s*<name>([^<]+)</name>", sx)
        info["services"].append(s)
    return info


def probe_cd(control: str, outdir: Path, label: str, query: str, deep: bool) -> dict:
    res: dict = {}
    for action in ("GetSearchCapabilities", "GetSortCapabilities", "GetSystemUpdateID"):
        c, x = soap(control, action, {})
        (outdir / f"{label}-{action}.xml").write_text(x)
        val = soap_value(x, {"GetSearchCapabilities": "SearchCaps",
                             "GetSortCapabilities": "SortCaps",
                             "GetSystemUpdateID": "Id"}[action])
        res[action] = {"http": c, "value": val}

    def browse(obj: str, flag: str = "BrowseDirectChildren", n: int = 50):
        c, x = soap(control, "Browse", {"ObjectID": obj, "BrowseFlag": flag, "Filter": "*",
                                         "StartingIndex": 0, "RequestedCount": n,
                                         "SortCriteria": ""})
        return c, x, parse_didl(soap_value(x, "Result") or ""), soap_value(x, "TotalMatches")

    c, x, items, total = browse("0")
    (outdir / f"{label}-browse-0.xml").write_text(x)
    res["browse_root"] = {"http": c, "total": total, "items": items}
    if deep:
        res["browse_level2"] = {}
        for it in items:
            if it["kind"] != "container":
                continue
            c2, x2, items2, total2 = browse(it["id"])
            safe = re.sub(r"[^A-Za-z0-9_.-]", "_", it["id"])[:60]
            (outdir / f"{label}-browse-{safe}.xml").write_text(x2)
            res["browse_level2"][it["id"]] = {"title": it.get("title"), "http": c2,
                                              "total": total2, "items": items2}

    caps = (res["GetSearchCapabilities"]["value"] or "").strip()
    if caps:
        q = query.replace('"', '\\"')
        crits = {
            "title": f'upnp:class derivedfrom "object.item.audioItem" and dc:title contains "{q}"',
            "artist": f'upnp:artist contains "{q}"',
            "album_container": f'upnp:class derivedfrom "object.container.album" and upnp:artist contains "{q}"',
            "creator": f'dc:creator contains "{q}"',
        }
        res["search"] = {}
        for key, crit in crits.items():
            c, x = soap(control, "Search", {"ContainerID": "0", "SearchCriteria": crit,
                                             "Filter": "*", "StartingIndex": 0,
                                             "RequestedCount": 20, "SortCriteria": ""})
            (outdir / f"{label}-search-{key}.xml").write_text(x)
            items = parse_didl(soap_value(x, "Result") or "")
            res["search"][key] = {"criteria": crit, "http": c,
                                  "total": soap_value(x, "TotalMatches"),
                                  "returned": soap_value(x, "NumberReturned"),
                                  "fault": soap_value(x, "errorDescription"),
                                  "items": items}
    return res


def ssdp(st: str, wait: float = 3.0, iface: str | None = None) -> list[dict]:
    msg = ("M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\n"
           f"MX: 2\r\nST: {st}\r\nUSER-AGENT: {UA}\r\n\r\n").encode()
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
    s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 2)
    s.settimeout(0.5)
    if iface:
        s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(iface))
    s.sendto(msg, ("239.255.255.250", 1900))
    s.sendto(msg, ("239.255.255.250", 1900))
    found: dict[str, dict] = {}
    end = time.time() + wait
    while time.time() < end:
        try:
            data, addr = s.recvfrom(65535)
        except (socket.timeout, OSError):
            continue
        hdrs = {}
        for line in data.decode("utf-8", "replace").split("\r\n")[1:]:
            if ":" in line:
                k, v = line.split(":", 1)
                hdrs[k.strip().lower()] = v.strip()
        loc = hdrs.get("location")
        if loc and loc not in found:
            found[loc] = {"from": addr[0], **hdrs}
    s.close()
    return list(found.values())


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("host")
    ap.add_argument("--out", default="captures")
    ap.add_argument("--query", default="Bill Evans")
    a = ap.parse_args()
    outdir = Path(a.out) / (time.strftime("%Y%m%d-%H%M%S") + "-search-probe")
    for sub in ("streamer", "servers", "smoip"):
        (outdir / sub).mkdir(parents=True, exist_ok=True)
    report: dict = {"host": a.host, "query": a.query, "at": time.strftime("%Y-%m-%dT%H:%M:%S%z")}

    # 4. SMOIP reads (no params) and search-ish guesses
    smoip = {}
    for p in SMOIP_READS + SMOIP_GUESSES:
        c, body = http(f"http://{a.host}/smoip/{p}")
        smoip[p] = c
        if c == 200:
            (outdir / "smoip" / (p.replace("/", "__") + ".json")).write_text(body)
    report["smoip"] = smoip

    # 1+2. Streamer's own UPnP description
    desc_url = None
    c, body = http(f"http://{a.host}/smoip/system/upnp")
    try:
        d = json.loads(body).get("data", {})
        desc_url = next((v for v in d.values() if isinstance(v, str) and v.endswith(".xml")), None)
    except Exception:  # noqa: BLE001
        pass
    desc_url = desc_url or f"http://{a.host}:8050/be914bb8-5fb9-4949-afa1-e8c5d3aa77e7/description.xml"
    st = describe(desc_url, outdir / "streamer", "streamer")
    for s in st["services"]:
        if s["serviceType"].startswith(CD):
            st["content_directory"] = probe_cd(s["control_abs"], outdir / "streamer", "streamer-cd",
                                               a.query, deep=True)
    report["streamer"] = st

    # 3. LAN media servers
    # Send from the interface that routes to the streamer.
    probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    probe.connect((a.host, 80))
    iface = probe.getsockname()[0]
    probe.close()
    report["local_ip"] = iface
    found = ssdp("urn:schemas-upnp-org:device:MediaServer:1", iface=iface)
    report["ssdp"] = found
    servers = []
    for i, f in enumerate(found):
        label = f"server{i}"
        info = describe(f["location"], outdir / "servers", label)
        info["ssdp_server"] = f.get("server")
        for s in info["services"]:
            if s["serviceType"].startswith(CD):
                info["content_directory"] = probe_cd(s["control_abs"], outdir / "servers", label,
                                                     a.query, deep=False)
        servers.append(info)
    report["servers"] = servers

    (outdir / "report.json").write_text(json.dumps(report, indent=2))
    print(outdir)
    return 0


if __name__ == "__main__":
    sys.exit(main())
