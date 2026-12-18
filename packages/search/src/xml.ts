// Small, forgiving XML helpers for UPnP device descriptions, SOAP replies and DIDL-Lite.
// These documents are flat and predictable, and a DOM parser isn't available in every
// place this runs (Node tests, the relay), so plain string scanning is enough.

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

export function unescapeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (_, e: string) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e.toLowerCase()] ?? _;
  });
}

export function escapeXml(s: string): string {
  return s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!);
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Text of the first element with this local name (any namespace prefix), unescaped. */
export function childText(xml: string, name: string): string | undefined {
  const m = new RegExp(`<(?:[\\w-]+:)?${esc(name)}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${esc(name)}>`, 'i').exec(xml);
  if (!m) return undefined;
  const raw = m[1].trim();
  const cdata = /^<!\[CDATA\[([\s\S]*)\]\]>$/.exec(raw);
  return cdata ? cdata[1] : unescapeXml(raw);
}

/** Every element with this local name: its opening tag's attributes and inner XML. Not for nested same-name elements. */
export function elements(xml: string, name: string): { attrs: Record<string, string>; inner: string; outer: string }[] {
  const re = new RegExp(`<(?:[\\w-]+:)?${esc(name)}(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</(?:[\\w-]+:)?${esc(name)}>)`, 'gi');
  const out: { attrs: Record<string, string>; inner: string; outer: string }[] = [];
  for (let m; (m = re.exec(xml));) out.push({ attrs: parseAttrs(m[1] ?? ''), inner: m[2] ?? '', outer: m[0] });
  return out;
}

export function parseAttrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) out[m[1]] = unescapeXml(m[3] ?? m[4] ?? '');
  return out;
}
