import React, { useEffect, useRef, useState } from 'react';
import { IconMute, IconVolume } from './icons';

const START = 135; // degrees, SVG coordinates (0 = 3 o'clock, clockwise)
const SWEEP = 270;
const R = 80;
const SEGMENTS = 120;

const pt = (a: number, r = R) => {
  const rad = (a * Math.PI) / 180;
  return [100 + r * Math.cos(rad), 100 + r * Math.sin(rad)] as const;
};
const arc = (a0: number, a1: number) => {
  const [x0, y0] = pt(a0); const [x1, y1] = pt(a1);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${R} ${R} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
};
/** Colour at a fixed point of the ring: start → accent (55%) → end. The gradient
 * belongs to the ring, not the handle, so higher volume reveals warmer colour. */
const colourAt = (t: number) => t <= 0.55
  ? `color-mix(in oklab, var(--ring-mid) ${Math.round((t / 0.55) * 100)}%, var(--ring-start))`
  : `color-mix(in oklab, var(--ring-end) ${Math.round(((t - 0.55) / 0.45) * 100)}%, var(--ring-mid))`;

// Static: the ring's colour stops never change, only how many are drawn.
const SEG_PATHS = Array.from({ length: SEGMENTS }, (_, i) => ({ d: arc(START + (SWEEP * i) / SEGMENTS, START + (SWEEP * Math.min(i + 1.6, SEGMENTS)) / SEGMENTS), c: colourAt(i / SEGMENTS) }));

export function VolumeRing({ value, db, muted, onCommit, onMute, max = 100 }: {
  value: number; db?: number; muted?: boolean; max?: number; onCommit(v: number): void; onMute(): void;
}) {
  const [drag, setDrag] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const wheelTimer = useRef<number>();
  const v = Math.max(0, Math.min(max, drag ?? value));
  const t = v / max;
  const shown = Math.round(SEGMENTS * t);
  const [hx, hy] = pt(START + SWEEP * t);

  const fromPointer = (e: React.PointerEvent) => {
    const box = svg.current!.getBoundingClientRect();
    const x = e.clientX - (box.left + box.width / 2);
    const y = e.clientY - (box.top + box.height / 2);
    let a = (Math.atan2(y, x) * 180) / Math.PI; // -180..180
    a = (a - START + 720) % 360;                // 0 at the start of the ring
    if (a > SWEEP) a = a > SWEEP + (360 - SWEEP) / 2 ? 0 : SWEEP; // dead zone at the bottom snaps to the nearer end
    return Math.round((a / SWEEP) * max);
  };
  const commit = (n: number) => { setDrag(null); if (n !== value) onCommit(n); };

  // Scroll to step; send once scrolling pauses.
  useEffect(() => () => window.clearTimeout(wheelTimer.current), []);
  const onWheel = (e: React.WheelEvent) => {
    const n = Math.max(0, Math.min(max, (drag ?? value) + (e.deltaY < 0 ? 1 : -1)));
    setDrag(n);
    window.clearTimeout(wheelTimer.current);
    wheelTimer.current = window.setTimeout(() => commit(n), 250);
  };
  const onKey = (e: React.KeyboardEvent) => {
    const step = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[e.key];
    if (step === undefined) return;
    e.preventDefault(); e.stopPropagation();
    onCommit(Math.max(0, Math.min(max, value + step)));
  };

  return (
    <div className={`vring ${muted ? 'muted' : ''}`}>
      <svg ref={svg} viewBox="0 0 200 200" className="vring-svg" role="slider" tabIndex={0}
        aria-label="Volume" aria-valuemin={0} aria-valuemax={max} aria-valuenow={v}
        aria-valuetext={`${v}${db !== undefined ? `, ${db} decibels` : ''}${muted ? ', muted' : ''}`}
        onPointerDown={(e) => { (e.target as Element).setPointerCapture(e.pointerId); setDrag(fromPointer(e)); }}
        onPointerMove={(e) => { if (drag !== null && e.buttons) setDrag(fromPointer(e)); }}
        onPointerUp={(e) => commit(fromPointer(e))}
        onWheel={onWheel} onKeyDown={onKey}>
        <defs>
          <linearGradient id="vring-track" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--ring-track-top)" /><stop offset="1" stopColor="var(--ring-track-bottom)" />
          </linearGradient>
          <filter id="vring-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5" /></filter>
        </defs>
        <path d={arc(START, START + SWEEP)} stroke="url(#vring-track)" strokeWidth={12} fill="none" strokeLinecap="round" />
        {shown > 0 && <path d={arc(START, START + SWEEP * t)} className="vring-glow" strokeWidth={13} fill="none" strokeLinecap="round" filter="url(#vring-glow)" />}
        {SEG_PATHS.slice(0, shown).map((s, i) => <path key={i} d={s.d} style={{ stroke: s.c }} strokeWidth={12} fill="none" />)}
        {shown > 0 && <circle cx={pt(START)[0]} cy={pt(START)[1]} r={6} style={{ fill: SEG_PATHS[0].c }} />}
        <circle cx={hx} cy={hy} r={10} className="vring-handle" />
      </svg>
      <div className="vring-read" aria-hidden>
        <b>{v}</b>
        {db !== undefined && <small>{drag === null ? `${db} dB` : '\u00a0'}</small>}
      </div>
      <button className="btn-icon sm vring-mute" aria-pressed={!!muted} aria-label={muted ? 'Unmute' : 'Mute'} title={muted ? 'Unmute' : 'Mute'} onClick={onMute}>
        {muted ? <IconMute size={15} /> : <IconVolume size={15} />}
      </button>
    </div>
  );
}
