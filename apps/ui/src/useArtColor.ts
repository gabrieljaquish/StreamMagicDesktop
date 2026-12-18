import { useEffect, useState } from 'react';

const cache = new Map<string, string | null>();

/**
 * Average colour of the album art, for the glow behind the now-playing card.
 * Returns null when it can't be read (no art, or the image server doesn't allow
 * cross-origin reads); the card then glows in the accent colour.
 */
export function useArtColor(url?: string): string | null {
  const [c, setC] = useState<string | null>(url ? cache.get(url) ?? null : null);
  useEffect(() => {
    if (!url) { setC(null); return; }
    if (cache.has(url)) { setC(cache.get(url)!); return; }
    let alive = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      let out: string | null = null;
      try {
        const cv = document.createElement('canvas'); cv.width = cv.height = 16;
        const ctx = cv.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(img, 0, 0, 16, 16);
        const d = ctx.getImageData(0, 0, 16, 16).data;
        let r = 0, g = 0, b = 0, w = 0;
        for (let i = 0; i < d.length; i += 4) {
          // Weight saturated pixels more, so the glow takes the art's colour, not its grey.
          const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
          const k = 0.2 + (mx - mn) / 255;
          r += d[i] * k; g += d[i + 1] * k; b += d[i + 2] * k; w += k;
        }
        out = `rgb(${Math.round(r / w)}, ${Math.round(g / w)}, ${Math.round(b / w)})`;
      } catch { out = null; }
      cache.set(url, out);
      if (alive) setC(out);
    };
    img.onerror = () => { cache.set(url, null); if (alive) setC(null); };
    img.src = url;
    return () => { alive = false; };
  }, [url]);
  return c;
}
