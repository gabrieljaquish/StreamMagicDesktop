import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Source } from '@streamsorcerer/smoip-client';
import { IconMore, sourceIcon } from './icons';
import { moveSource } from './sourceOrder';
import { BRAND_LOGOS, type BrandLogo } from './brands';

const SEG_FIXED = 150; // width of each segment when there are only a few
const SEG_MIN = 96;    // narrowest a segment may get before the rest go under "More"
const MORE_W = 96;

/** Hi-fi style input selector: one strip, the rest under "More", drag to reorder. */
export function SourceRail({ host, sources, active, onSelect }: {
  host: string; sources: Source[]; active?: string; onSelect(id: string): void;
}) {
  const wrap = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  const [menu, setMenu] = useState(false);
  const [up, setUp] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<number | null>(null);

  // Measure the wrapper whenever it mounts (it may first render after sources arrive).
  const [wrapEl, setWrapEl] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!wrapEl) return;
    wrap.current = wrapEl;
    setWidth(wrapEl.getBoundingClientRect().width);
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(wrapEl);
    return () => ro.disconnect();
  }, [wrapEl]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (!(e.target as Element).closest('.rail-menu, .rail-more')) setMenu(false); };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    window.addEventListener('mousedown', close); window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc); };
  }, [menu]);

  const ids = sources.map((s) => s.id);
  const fitsAll = width === 0 || ids.length * SEG_MIN <= width - 12;
  let visible = ids;
  if (!fitsAll) {
    const cap = Math.max(1, Math.floor((width - 12 - MORE_W) / SEG_MIN));
    visible = ids.slice(0, cap);
    // The playing source always stays in the strip: it takes the last visible place.
    if (active && ids.includes(active) && !visible.includes(active)) visible = [...visible.slice(0, cap - 1), active];
  }
  const hidden = ids.filter((id) => !visible.includes(id));
  const few = fitsAll && ids.length * SEG_FIXED <= width - 12;
  const byId = new Map(sources.map((s) => [s.id, s]));

  const dropAt = (index: number) => {
    if (dragId) {
      // Index in the full order: dropping before visible[index].
      const target = visible[index];
      const to = target ? ids.filter((x) => x !== dragId).indexOf(target) : visible.length;
      moveSource(host, ids, dragId, to < 0 ? 0 : to);
    }
    setDragId(null); setOver(null);
  };
  const onKey = (e: React.KeyboardEvent, id: string) => {
    if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault(); e.stopPropagation();
    const i = ids.indexOf(id);
    moveSource(host, ids, id, i + (e.key === 'ArrowRight' ? 1 : -1));
    requestAnimationFrame(() => (wrap.current?.querySelector(`[data-id="${CSS.escape(id)}"]`) as HTMLElement | null)?.focus());
  };

  if (!sources.length) return <p className="muted">No sources reported.</p>;

  return (
    <div className="rail-wrap" ref={setWrapEl}>
      <div className={`rail ${few ? 'few' : ''}`} role="radiogroup" aria-label="Source"
        style={few ? undefined : { gridTemplateColumns: `repeat(${visible.length}, minmax(0, 1fr))${hidden.length ? ` ${MORE_W}px` : ''}` }}>
        {visible.map((id, i) => {
          const s = byId.get(id)!; const Icon = sourceIcon(s.id, s.name); const on = id === active;
          return (
            <button key={id} data-id={id} type="button" role="radio" aria-checked={on}
              className={`rail-in ${on ? 'on' : ''} ${dragId === id ? 'dragging' : ''} ${over === i && dragId !== id ? 'drop-before' : ''}`}
              title={`${s.name}${s.description && s.description !== s.name ? ` · ${s.description}` : ''}\nDrag to reorder (or ⌥← ⌥→)`}
              draggable onDragStart={(e) => { setDragId(id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); }}
              onDragEnd={() => { setDragId(null); setOver(null); }}
              onDragOver={(e) => { e.preventDefault(); setOver(i); }}
              onDrop={(e) => { e.preventDefault(); dropAt(i); }}
              onKeyDown={(e) => onKey(e, id)}
              onClick={() => !on && onSelect(id)}>
              {BRAND_LOGOS[s.id] ? <BrandMark logo={BRAND_LOGOS[s.id]} /> : <Icon size={22} />}
              {BRAND_LOGOS[s.id]?.kind !== 'full' && <span className="rail-label">{railLabel(s.name)}</span>}
            </button>
          );
        })}
        {hidden.length > 0 && (
          <button type="button" className={`rail-in rail-more ${hidden.includes(active ?? '') ? 'on' : ''}`} aria-haspopup="menu" aria-expanded={menu}
            onClick={() => { const r = wrap.current?.getBoundingClientRect(); setUp(!!r && window.innerHeight - r.bottom < 60 + 44 * (hidden.length + 1) && r.top > window.innerHeight - r.bottom); setMenu((m) => !m); }} onDragOver={(e) => e.preventDefault()}>
            <IconMore size={22} /><span className="rail-label">More</span>
          </button>
        )}
      </div>
      {menu && (
        <div className={`rail-menu ${up ? 'up' : ''}`} role="menu">
          {hidden.map((id) => {
            const s = byId.get(id)!; const Icon = sourceIcon(s.id, s.name);
            return (
              <button key={id} role="menuitem" type="button" className="menu-item" draggable
                onDragStart={(e) => { setDragId(id); e.dataTransfer.setData('text/plain', id); }}
                onDragEnd={() => { setDragId(null); setOver(null); setMenu(false); }}
                onClick={() => { setMenu(false); onSelect(id); }}>
                <Icon size={16} />{s.name}
              </button>
            );
          })}
          <div className="menu-sep" />
          <button type="button" role="menuitem" className="menu-item muted" onClick={() => { setMenu(false); window.dispatchEvent(new CustomEvent('streamsorcerer:open-settings', { detail: 'settings-sources' })); }}>
            Choose and reorder sources…
          </button>
        </div>
      )}
    </div>
  );
}

/** Short label for the strip: drop a trailing "Connect" ("TIDAL Connect" → "TIDAL"); the full name is in the tooltip. */
export function railLabel(name: string) {
  const short = name.replace(/\s+connect$/i, '').trim();
  return short || name;
}

/** An official logo, unaltered: the white file on dark themes, the black file on light ones. */
export function BrandMark({ logo }: { logo: BrandLogo }) {
  return (
    <span className={`brand-mark ${logo.kind}`} style={logo.kind === 'full' ? { ['--logo-h' as string]: `${logo.height}px` } : { height: logo.height }} aria-hidden>
      <img className="on-dark" src={logo.dark} alt="" draggable={false} />
      <img className="on-light" src={logo.light} alt="" draggable={false} />
    </span>
  );
}
