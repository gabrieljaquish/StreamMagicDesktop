import type { ResultKind, SearchResult } from './types.js';

/** Lowercase, strip accents and punctuation, collapse spaces: "Beyoncé!" -> "beyonce". */
export function normalize(s: string): string {
  return s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** Every query word must appear at the start of some word in the text. */
export function matches(text: string, query: string): boolean {
  const words = normalize(text).split(' ');
  return normalize(query).split(' ').filter(Boolean).every((q) => words.some((w) => w.startsWith(q)));
}

const KIND_BONUS: Record<ResultKind, number> = { artist: 6, album: 4, playlist: 3, station: 2, song: 1 };

/** 0-100. Title matches beat subtitle matches; exact beats prefix beats word-start. */
export function score(r: Pick<SearchResult, 'title' | 'subtitle' | 'kind'>, query: string): number {
  const q = normalize(query);
  if (!q) return 0;
  const t = normalize(r.title);
  let s = 0;
  if (t === q) s = 90;
  else if (t.startsWith(q)) s = 75;
  else if (matches(r.title, query)) s = 60;
  else if (t.includes(q)) s = 45;
  else if (r.subtitle && matches(r.subtitle, query)) s = 35;
  else if (r.subtitle && normalize(r.subtitle).includes(q)) s = 20;
  else s = 10; // the server matched on a field we don't show
  return Math.min(100, s + KIND_BONUS[r.kind]);
}

export function rank(results: SearchResult[], query: string): SearchResult[] {
  return results
    .map((r) => ({ ...r, score: score(r, query) }))
    .sort((a, b) => b.score! - a.score! || a.title.localeCompare(b.title));
}

/** Text to ghost after the caret: the best title that starts with what was typed. */
export function completion(results: SearchResult[], typed: string): string | undefined {
  const low = typed.toLowerCase();
  if (!low.trim()) return undefined;
  const hit = results.find((r) => r.title.toLowerCase().startsWith(low) && r.title.length > typed.length);
  return hit ? typed + hit.title.slice(typed.length) : undefined;
}

/** Collapse the same thing found twice (e.g. one album on two servers), keeping the best-scored. */
export function dedupe(results: SearchResult[]): SearchResult[] {
  const seen = new Set<string>();
  return results.filter((r) => {
    const k = `${r.kind}|${normalize(r.title)}|${normalize(r.subtitle ?? '')}|${r.source === 'radio' ? 'r' : 'm'}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
