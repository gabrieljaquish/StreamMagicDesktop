// Fan a query out to every enabled provider, merge and rank as answers arrive.
import { dedupe, rank } from './rank.js';
import type { ResultKind, SearchProvider, SearchResult } from './types.js';

export interface SearchProgress {
  query: string;
  results: SearchResult[];
  /** Providers still working, by name. */
  pending: string[];
  /** Providers past the soft deadline that are still working. */
  slow: string[];
  errors: { provider: string; message: string }[];
  done: boolean;
}

export interface RunOptions {
  limit: number;
  kinds?: ResultKind[];
  onUpdate(p: SearchProgress): void;
  /** After this, a provider is reported as slow (results still welcome). */
  softTimeoutMs?: number;
  /** After this, a provider is given up on. */
  hardTimeoutMs?: number;
}

export class SearchEngine {
  constructor(private providers: () => SearchProvider[]) {}

  /** Start a search. Call the returned function to cancel it (e.g. on the next keystroke). */
  run(query: string, opts: RunOptions): () => void {
    const ctrl = new AbortController();
    const list = this.providers();
    const state: SearchProgress = { query, results: [], pending: list.map((p) => p.name), slow: [], errors: [], done: list.length === 0 };
    const raw: SearchResult[] = [];
    const emit = () => {
      if (ctrl.signal.aborted) return;
      state.results = dedupe(rank(raw, query));
      state.done = state.pending.length === 0;
      opts.onUpdate({ ...state, pending: [...state.pending], slow: [...state.slow], errors: [...state.errors] });
    };
    emit();
    const softT = setTimeout(() => { state.slow = [...state.pending]; if (state.slow.length) emit(); }, opts.softTimeoutMs ?? 2500);
    for (const p of list) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const hard = new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error('No answer in time')), opts.hardTimeoutMs ?? 12000); });
      Promise.race([p.search(query, { limit: opts.limit, kinds: opts.kinds, signal: ctrl.signal }), hard])
        .then((r) => { raw.push(...r); }, (e) => {
          if (!ctrl.signal.aborted) state.errors.push({ provider: p.name, message: e instanceof Error ? e.message : String(e) });
        })
        .finally(() => {
          clearTimeout(timer);
          state.pending = state.pending.filter((n) => n !== p.name);
          state.slow = state.slow.filter((n) => n !== p.name);
          if (!state.pending.length) clearTimeout(softT);
          emit();
        });
    }
    return () => { clearTimeout(softT); ctrl.abort(); };
  }

  /** Promise form, for the results page and tests. */
  search(query: string, opts: Omit<RunOptions, 'onUpdate'>): Promise<SearchProgress> {
    return new Promise((resolve) => {
      this.run(query, { ...opts, onUpdate: (p) => { if (p.done) resolve(p); } });
    });
  }
}

/** Suggestions for the dropdown: one top result, then a mix that shows every kind found. */
export function suggestions(results: SearchResult[], max = 8): SearchResult[] {
  if (results.length <= max) return results;
  const out: SearchResult[] = [results[0]];
  const kinds = [...new Set(results.map((r) => r.kind))];
  // Round-robin by kind in rank order, so one kind can't crowd out the rest.
  const byKind = new Map(kinds.map((k) => [k, results.filter((r) => r.kind === k && r !== results[0])]));
  while (out.length < max && [...byKind.values()].some((l) => l.length)) {
    for (const k of kinds) { const next = byKind.get(k)!.shift(); if (next && out.length < max) out.push(next); }
  }
  return out;
}
