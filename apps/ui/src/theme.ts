import { useEffect, useState } from 'react';

export type Mode = 'system' | 'light' | 'dark';
export interface Appearance { mode: Mode; accent: string; albumTint: boolean }

export const ACCENTS: { id: string; name: string; color: string }[] = [
  { id: 'amber', name: 'Amber', color: '#E8A33D' },
  { id: 'copper', name: 'Copper', color: '#D9774B' },
  { id: 'brass', name: 'Brass', color: '#C9A227' },
  { id: 'emerald', name: 'Emerald', color: '#3FB68B' },
  { id: 'sapphire', name: 'Sapphire', color: '#4C7DF0' },
  { id: 'rose', name: 'Rose', color: '#E26D8C' },
  { id: 'graphite', name: 'Graphite', color: '#9AA0A6' },
];

const KEY = 'streamsorcerer.appearance';
const DEFAULT: Appearance = { mode: 'system', accent: 'amber', albumTint: false };
const listeners = new Set<(a: Appearance) => void>();

function load(): Appearance {
  try { return { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return DEFAULT; }
}
let current = load();

function systemDark() { return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true; }

/** Write the appearance onto <html> as data attributes; CSS tokens do the rest. */
export function applyAppearance(a = current) {
  const root = document.documentElement;
  const dark = a.mode === 'dark' || (a.mode === 'system' && systemDark());
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.accent = ACCENTS.some((x) => x.id === a.accent) ? a.accent : 'amber';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0E0F11' : '#F5F3EF');
}

export function setAppearance(patch: Partial<Appearance>) {
  current = { ...current, ...patch };
  localStorage.setItem(KEY, JSON.stringify(current));
  applyAppearance();
  listeners.forEach((l) => l(current));
}

export function useAppearance(): [Appearance, (p: Partial<Appearance>) => void] {
  const [a, setA] = useState(current);
  useEffect(() => { listeners.add(setA); return () => { listeners.delete(setA); }; }, []);
  return [a, setAppearance];
}

// Follow the OS when the mode is "system".
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => applyAppearance());
