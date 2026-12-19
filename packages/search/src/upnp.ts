// UPnP AV: device descriptions, ContentDirectory (Browse / Search) and AVTransport.
import { childText, elements, escapeXml } from './xml.js';
import type { Net, ResultKind } from './types.js';

export const CD = 'urn:schemas-upnp-org:service:ContentDirectory:1';
export const AVT = 'urn:schemas-upnp-org:service:AVTransport:1';

export interface UpnpService { type: string; controlUrl: string }

export interface UpnpDevice {
  descriptionUrl: string;
  udn: string;
  name: string;
  deviceType: string;
  modelName?: string;
  manufacturer?: string;
  services: UpnpService[];
}

export class UpnpError extends Error {
  constructor(message: string, public code?: number) { super(message); this.name = 'UpnpError'; }
}

/** Fetch and parse a device description. Services of embedded devices are included. */
export async function loadDevice(net: Net, descriptionUrl: string, signal?: AbortSignal): Promise<UpnpDevice> {
  const { status, text } = await net.fetchText(descriptionUrl, { timeoutMs: 4000, signal });
  if (status !== 200) throw new UpnpError(`${descriptionUrl} answered ${status}`);
  const base = childText(text, 'URLBase') || descriptionUrl;
  const services = elements(text, 'service').map((s) => ({
    type: childText(s.inner, 'serviceType') ?? '',
    controlUrl: new URL(childText(s.inner, 'controlURL') ?? '', base).toString(),
  })).filter((s) => s.type);
  return {
    descriptionUrl,
    udn: (childText(text, 'UDN') ?? descriptionUrl).replace(/^uuid:/, ''),
    name: childText(text, 'friendlyName') ?? new URL(descriptionUrl).host,
    deviceType: childText(text, 'deviceType') ?? '',
    modelName: childText(text, 'modelName'),
    manufacturer: childText(text, 'manufacturer'),
    services,
  };
}

export function findService(dev: UpnpDevice, type: string): UpnpService | undefined {
  const prefix = type.replace(/:\d+$/, '');
  return dev.services.find((s) => s.type.startsWith(prefix));
}

/** Call a SOAP action and return the response's named output arguments. */
export async function soap(net: Net, svc: UpnpService, action: string, args: Record<string, string | number>, opts: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<Record<string, string>> {
  const argXml = Object.entries(args).map(([k, v]) => `<${k}>${escapeXml(String(v))}</${k}>`).join('');
  const body = `<?xml version="1.0" encoding="utf-8"?>\n<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:${action} xmlns:u="${svc.type}">${argXml}</u:${action}></s:Body></s:Envelope>`;
  const { status, text } = await net.fetchText(svc.controlUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPAction: `"${svc.type}#${action}"` },
    body,
    timeoutMs: opts.timeoutMs ?? 8000,
    signal: opts.signal,
  });
  if (status !== 200) {
    const code = Number(childText(text, 'errorCode')) || undefined;
    throw new UpnpError(`${action} failed: ${childText(text, 'errorDescription') ?? `HTTP ${status}`}`, code);
  }
  const resp = elements(text, `${action}Response`)[0]?.inner ?? '';
  const out: Record<string, string> = {};
  for (const m of resp.matchAll(/<([\w-]+)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g)) out[m[1]] = childText(m[0], m[1]) ?? '';
  return out;
}

// ---- DIDL-Lite ----

export interface DidlObject {
  id: string;
  parentId?: string;
  container: boolean;
  childCount?: number;
  title: string;
  cls: string;
  artist?: string;
  album?: string;
  artUrl?: string;
  trackNumber?: number;
  res?: { url: string; protocolInfo?: string; duration?: string; bitsPerSample?: number; sampleFrequency?: number; bitrate?: number };
  /** The object's own XML, for CurrentURIMetaData. */
  xml: string;
}

export function parseDidl(didl: string): DidlObject[] {
  const out: DidlObject[] = [];
  for (const [tag, container] of [['container', true], ['item', false]] as const) {
    for (const e of elements(didl, tag)) {
      const resEl = elements(e.inner, 'res')[0];
      const artists = elements(e.inner, 'artist');
      const albumArtist = artists.find((a) => /albumartist/i.test(a.attrs.role ?? ''));
      const artist = (albumArtist ?? artists[0]) ? childText((albumArtist ?? artists[0]).outer, 'artist') : childText(e.inner, 'creator');
      out.push({
        id: e.attrs.id ?? '',
        parentId: e.attrs.parentID,
        container,
        childCount: e.attrs.childCount !== undefined ? Number(e.attrs.childCount) : undefined,
        title: childText(e.inner, 'title') ?? '',
        cls: childText(e.inner, 'class') ?? '',
        artist,
        album: childText(e.inner, 'album'),
        artUrl: childText(e.inner, 'albumArtURI'),
        trackNumber: Number(childText(e.inner, 'originalTrackNumber')) || undefined,
        res: resEl && resEl.inner.trim() ? {
          url: childText(resEl.outer, 'res') ?? '',
          protocolInfo: resEl.attrs.protocolInfo,
          duration: resEl.attrs.duration,
          bitsPerSample: Number(resEl.attrs.bitsPerSample) || undefined,
          sampleFrequency: Number(resEl.attrs.sampleFrequency) || undefined,
          bitrate: Number(resEl.attrs.bitrate) || undefined,
        } : undefined,
        xml: e.outer,
      });
    }
  }
  return out;
}

export function didlWrap(objectXml: string): string {
  return `<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" xmlns:dlna="urn:schemas-dlna-org:metadata-1-0/">${objectXml}</DIDL-Lite>`;
}

/** Map a upnp:class to what we show. Folders and other classes return undefined. */
export function kindOf(cls: string): ResultKind | undefined {
  const c = cls.toLowerCase();
  if (c.startsWith('object.container.person')) return 'artist';
  if (c.startsWith('object.container.album')) return 'album';
  if (c.startsWith('object.container.playlistcontainer')) return 'playlist';
  if (c.startsWith('object.item.audioitem')) return 'song';
  return undefined;
}

export function parseDuration(d?: string): number | undefined {
  if (!d) return undefined;
  const m = /^(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(d);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Math.round(Number(m[3])) : undefined;
}

export function formatResQuality(res: DidlObject['res']): string | undefined {
  if (!res) return undefined;
  const mime = res.protocolInfo?.split(':')[2]?.toLowerCase() ?? '';
  const codec = /flac/.test(mime) ? 'FLAC' : /wav|l16/.test(mime) ? 'WAV' : /aiff/.test(mime) ? 'AIFF' : /dsf|dff|dsd/.test(mime) ? 'DSD'
    : /mpeg|mp3/.test(mime) ? 'MP3' : /mp4|m4a|aac/.test(mime) ? 'AAC' : /ogg|vorbis/.test(mime) ? 'OGG' : /wma/.test(mime) ? 'WMA' : undefined;
  const parts = [codec];
  if (res.bitsPerSample && res.sampleFrequency) parts.push(`${res.bitsPerSample}-bit / ${+(res.sampleFrequency / 1000).toFixed(1)} kHz`);
  else if (res.bitrate) parts.push(`${Math.round((res.bitrate * 8) / 1000)} kbps`); // UPnP bitrate is bytes/s
  const q = parts.filter(Boolean).join(' · ');
  return q || undefined;
}

/** ContentDirectory client for one server. */
export interface ContentDirectoryOptions {
  /** Requests in flight at once. The streamer's own server is small: keep it at 1 there. */
  maxConcurrent?: number;
  /** Objects per Browse page. */
  pageSize?: number;
}

export class ContentDirectory {
  private active = 0;
  private waiting: (() => void)[] = [];
  private readonly max: number;
  readonly pageSize: number;

  constructor(private net: Net, readonly svc: UpnpService, o: ContentDirectoryOptions = {}) {
    this.max = Math.max(1, o.maxConcurrent ?? 6);
    this.pageSize = Math.max(1, o.pageSize ?? 200);
  }

  /** Run one request, waiting for a slot so the server never sees more than `maxConcurrent`. */
  private async slot<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) await new Promise<void>((r) => this.waiting.push(r));
    this.active++;
    try { return await fn(); } finally {
      this.active--;
      this.waiting.shift()?.();
    }
  }

  async searchCapabilities(signal?: AbortSignal): Promise<string[]> {
    const r = await this.slot(() => soap(this.net, this.svc, 'GetSearchCapabilities', {}, { timeoutMs: 4000, signal }));
    return (r.SearchCaps ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  }

  async systemUpdateId(signal?: AbortSignal): Promise<string> {
    return (await this.slot(() => soap(this.net, this.svc, 'GetSystemUpdateID', {}, { timeoutMs: 4000, signal }))).Id ?? '';
  }

  async browse(objectId: string, start = 0, count = this.pageSize, signal?: AbortSignal) {
    const r = await this.slot(() => soap(this.net, this.svc, 'Browse', {
      ObjectID: objectId, BrowseFlag: 'BrowseDirectChildren', Filter: '*', StartingIndex: start, RequestedCount: count, SortCriteria: '',
    }, { signal }));
    return { items: parseDidl(r.Result ?? ''), total: Number(r.TotalMatches) || 0, returned: Number(r.NumberReturned) || 0 };
  }

  /** All direct children of a container, following pages. */
  async browseAll(objectId: string, max = 2000, signal?: AbortSignal): Promise<DidlObject[]> {
    const out: DidlObject[] = [];
    for (let start = 0; out.length < max;) {
      const page = await this.browse(objectId, start, Math.min(this.pageSize, max - out.length), signal);
      out.push(...page.items);
      start += page.returned || page.items.length;
      if (!page.items.length || start >= page.total) break;
    }
    return out;
  }

  async search(containerId: string, criteria: string, count = 20, signal?: AbortSignal): Promise<DidlObject[]> {
    const r = await this.slot(() => soap(this.net, this.svc, 'Search', {
      ContainerID: containerId, SearchCriteria: criteria, Filter: '*', StartingIndex: 0, RequestedCount: count, SortCriteria: '',
    }, { signal }));
    return parseDidl(r.Result ?? '');
  }
}

/** AVTransport client for a renderer (the streamer, port 8050). */
export class AVTransport {
  constructor(private net: Net, readonly svc: UpnpService) {}
  setUri(url: string, metadata = '') { return soap(this.net, this.svc, 'SetAVTransportURI', { InstanceID: 0, CurrentURI: url, CurrentURIMetaData: metadata }); }
  setNextUri(url: string, metadata = '') { return soap(this.net, this.svc, 'SetNextAVTransportURI', { InstanceID: 0, NextURI: url, NextURIMetaData: metadata }); }
  play() { return soap(this.net, this.svc, 'Play', { InstanceID: 0, Speed: 1 }); }
  stop() { return soap(this.net, this.svc, 'Stop', { InstanceID: 0 }); }
  async positionInfo() {
    const r = await soap(this.net, this.svc, 'GetPositionInfo', { InstanceID: 0 }, { timeoutMs: 4000 });
    return { trackUri: r.TrackURI ?? '', track: Number(r.Track) || 0, relTime: r.RelTime };
  }
  async transportState() {
    return (await soap(this.net, this.svc, 'GetTransportInfo', { InstanceID: 0 }, { timeoutMs: 4000 })).CurrentTransportState ?? '';
  }
}
