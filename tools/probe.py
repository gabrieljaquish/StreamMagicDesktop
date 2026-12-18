#!/usr/bin/env python3
"""Read-only probe for a Cambridge Audio StreamMagic device.

Usage:  python3 tools/probe.py <device-ip-or-hostname> [--out captures]

Standard library only. It sends HTTP GETs with NO query parameters, which only
read state, so it does not change anything on the device. It saves:
  * every known /smoip resource and its /spec self-description
  * a set of guessed paths (marked "guess") to find undocumented resources
  * the web admin page and the JavaScript it loads, plus every /smoip path
    referenced inside that JavaScript (the admin UI is the best map we have)
Everything lands in <out>/<timestamp>/ as JSON, with a summary.md.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

KNOWN = [
    "system/info",
    "system/sources",
    "system/power",
    "system/display",
    "system/update",
    "zone/state",
    "zone/play_state",
    "zone/play_state/position",
    "zone/now_playing",
    "zone/audio",
    "zone/audio/output",
    "presets/list",
    # Write-style resources: GET without params should just describe/no-op.
    # They are probed via /spec only, never called bare.
]
SPEC_ONLY = ["zone/play_control", "zone/recall_preset", "stream/radio"]

GUESSES = [
    "", "spec", "system", "zone", "system/network", "system/upnp",
    "system/bluetooth", "system/status", "system/time",
    "system/name", "system/locale", "system/capabilities", "system/features",
    "zone/queue", "zone/queue/list", "zone/browse", "presets", "presets/spec",
    "media", "media/browse", "queue/list", "stream", "stream/spec",
    "system/streaming_services", "system/services", "system/sources/spec",
]

SMOIP_RE = re.compile(r"""["'`](/?smoip/[A-Za-z0-9_/]+|/(?:system|zone|presets|stream|queue|media)/[A-Za-z0-9_/]+)["'`]""")
SCRIPT_RE = re.compile(r"""<script[^>]+src=["']([^"']+)["']""", re.I)


def fetch(url: str, timeout: float = 5.0) -> tuple[int | None, str, str]:
    req = urllib.request.Request(url, headers={"User-Agent": "StreamMagicDesktop-probe/0.1"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.headers.get("Content-Type", ""), r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.headers.get("Content-Type", ""), e.read().decode("utf-8", "replace")
    except Exception as e:  # noqa: BLE001
        return None, "", f"{type(e).__name__}: {e}"


def parse(body: str):
    try:
        return json.loads(body)
    except ValueError:
        return None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("host")
    ap.add_argument("--out", default="captures")
    a = ap.parse_args()

    base = f"http://{a.host}"
    out = Path(a.out) / time.strftime("%Y%m%d-%H%M%S")
    out.mkdir(parents=True, exist_ok=True)
    rows: list[tuple[str, str, int | None]] = []

    def probe(path: str, kind: str) -> None:
        url = f"{base}/smoip/{path}".rstrip("/")
        status, ctype, body = fetch(url)
        data = parse(body)
        name = (path or "root").replace("/", "__") + ".json"
        (out / kind).mkdir(exist_ok=True)
        (out / kind / name).write_text(json.dumps(
            {"url": url, "status": status, "content_type": ctype,
             "json": data, "raw": None if data is not None else body[:4000]},
            indent=2))
        rows.append((kind, path, status))
        print(f"[{kind:5}] {status} {url}")

    for p in KNOWN:
        probe(p, "known")
        probe(p + "/spec", "spec")
    for p in SPEC_ONLY:
        probe(p + "/spec", "spec")
    for p in GUESSES:
        probe(p, "guess")

    # Web admin page and its scripts
    status, _, html = fetch(base + "/")
    (out / "admin_index.html").write_text(html)
    found: set[str] = set()
    scripts = SCRIPT_RE.findall(html)
    (out / "admin_js").mkdir(exist_ok=True)
    for src in scripts:
        url = urllib.parse.urljoin(base + "/", src)
        s, _, js = fetch(url, timeout=10)
        fname = re.sub(r"[^A-Za-z0-9_.-]", "_", src)[-120:]
        (out / "admin_js" / fname).write_text(js)
        found.update(m.lstrip("/").removeprefix("smoip/") for m in SMOIP_RE.findall(js))
        print(f"[js   ] {s} {url}")
    found.update(m.lstrip("/").removeprefix("smoip/") for m in SMOIP_RE.findall(html))

    found = {p.removesuffix("/spec") for p in found}
    # Never touch anything that could reboot or reset the unit, even via /spec.
    found = {p for p in found if not re.search(r"factory|reset|restart|reboot|update", p)} | (found & set(KNOWN))
    new = sorted(p for p in found if p not in KNOWN and p not in SPEC_ONLY)
    for p in new:
        probe(p + "/spec", "admin")

    with open(out / "summary.md", "w") as f:
        f.write(f"# Probe of {a.host}\n\n| kind | path | HTTP |\n|---|---|---|\n")
        for kind, path, st in rows:
            f.write(f"| {kind} | /smoip/{path} | {st} |\n")
        f.write("\n## Paths referenced by the web admin UI\n\n")
        f.write("\n".join(f"- /smoip/{p}" for p in sorted(found)) or "(none found)")
        f.write("\n")
    print(f"\nSaved to {out}. Please share that folder (it contains no passwords, "
          "but it does include your device name, IDs and current track).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
