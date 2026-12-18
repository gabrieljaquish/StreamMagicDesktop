/**
 * The order of the source selector, kept on this computer per streamer (the
 * streamer's own source order is left alone, so other StreamMagic users in the
 * house see no change).
 *
 * - `order`: the user's manual order (ids). Sources not in it follow in the
 *   streamer's preferred order.
 * - `pinned`: ids the user placed by hand; "most used" sorting never moves them.
 * - `auto`: "Keep most-used sources in front".
 * - `usage`: timestamps of source changes, last 30 days.
 */
import { useEffect, useMemo, useState } from 'react';
import type { Source } from '@streamsorcerer/smoip-client';

export interface SourcePrefs { order: string[]; pinned: string[]; auto: boolean; usage: Record<string, number[]> }

const WINDOW_MS = 30 * 24 * 3600 * 1000;
const key = (host: string) => `streamsorcerer.sources.${host}`;
const listeners = new Set<() => void>();

export function loadPrefs(host: string): SourcePrefs {
  try {
    const p = JSON.parse(localStorage.getItem(key(host)) ?? '{}');
    return { order: p.order ?? [], pinned: p.pinned ?? [], auto: !!p.auto, usage: p.usage ?? {} };
  } catch { return { order: [], pinned: [], auto: false, usage: {} }; }
}
function save(host: string, p: SourcePrefs) {
  localStorage.setItem(key(host), JSON.stringify(p));
  listeners.forEach((l) => l());
}

export function recordUse(host: string, id: string, now = Date.now()) {
  const p = loadPrefs(host);
  const keep = (p.usage[id] ?? []).filter((t) => now - t < WINDOW_MS);
  p.usage = Object.fromEntries(Object.entries(p.usage).map(([k, v]) => [k, v.filter((t) => now - t < WINDOW_MS)]).filter(([, v]) => v.length));
  p.usage[id] = [...keep, now].slice(-500);
  // Usage changes the order only the next time the app opens, so don't notify.
  localStorage.setItem(key(host), JSON.stringify(p));
}

export function setAuto(host: string, auto: boolean) { save(host, { ...loadPrefs(host), auto }); }

/** Move `id` to position `to` in the visible list `current` and pin it there. */
export function moveSource(host: string, current: string[], id: string, to: number) {
  const list = current.filter((x) => x !== id);
  list.splice(Math.max(0, Math.min(list.length, to)), 0, id);
  const p = loadPrefs(host);
  save(host, { ...p, order: list, pinned: [...new Set([...p.pinned, id])] });
}

export function resetOrder(host: string) { save(host, { ...loadPrefs(host), order: [], pinned: [] }); }

/** Pure: the display order for these sources and preferences. */
export function orderSources(sources: Source[], p: SourcePrefs, now = Date.now()): Source[] {
  const base = [...sources].sort((a, b) => (a.preferred_order ?? 99) - (b.preferred_order ?? 99));
  const byId = new Map(base.map((s) => [s.id, s]));
  const manual = [...p.order.filter((id) => byId.has(id)), ...base.map((s) => s.id).filter((id) => !p.order.includes(id))];
  if (!p.auto) return manual.map((id) => byId.get(id)!);
  const count = (id: string) => (p.usage[id] ?? []).filter((t) => now - t < WINDOW_MS).length;
  const pinned = new Set(p.pinned);
  const free = manual.filter((id) => !pinned.has(id)).sort((a, b) => count(b) - count(a)); // stable: ties keep manual order
  let i = 0;
  return manual.map((id) => byId.get(pinned.has(id) ? id : free[i++])!);
}

/**
 * The selector's order. With "most used" on, the usage-based order is worked out
 * when the app opens (and when the source list changes), never while you look at it,
 * so buttons don't jump under the cursor. Manual moves apply at once.
 */
export function useSourceOrder(host: string, sources: Source[]) {
  const [rev, setRev] = useState(0);
  useEffect(() => { const l = () => setRev((r) => r + 1); listeners.add(l); return () => { listeners.delete(l); }; }, []);
  const [openedAt] = useState(() => Date.now());
  const ids = sources.map((s) => `${s.id}:${s.name}:${s.ui_selectable}`).join('|');
  const prefs = useMemo(() => loadPrefs(host), [host, rev, ids]);
  const ordered = useMemo(() => orderSources(sources, prefs, openedAt), [ids, prefs, openedAt]);
  return { ordered, prefs };
}
