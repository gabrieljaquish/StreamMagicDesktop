import React, { useEffect, useState } from 'react';
import { isTauri } from './transport';

export const AUTHOR = 'Gabriel Jaquish';
export const AUTHOR_URL = 'https://github.com/gabrieljaquish';
export const REPO_URL = 'https://github.com/gabrieljaquish/StreamSorcerer';
const VERSION = import.meta.env.VITE_APP_VERSION ?? '0.1.0';

/** Open a link in the system browser (desktop) or a new tab (web). */
function openLink(e: React.MouseEvent<HTMLAnchorElement>) {
  if (!isTauri) return;
  e.preventDefault();
  const url = e.currentTarget.href;
  import('@tauri-apps/plugin-opener').then(({ openUrl }) => openUrl(url));
}

/** Listens for the macOS app menu's "About StreamSorcerer" and shows the panel. */
export function useAboutPanel() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onWeb = () => setOpen(true);
    window.addEventListener('streamsorcerer:about', onWeb);
    if (!isTauri) return () => window.removeEventListener('streamsorcerer:about', onWeb);
    let unlisten: (() => void) | undefined;
    import('@tauri-apps/api/event').then(({ listen }) => listen('show-about', () => setOpen(true)).then((u) => { unlisten = u; }));
    return () => { window.removeEventListener('streamsorcerer:about', onWeb); unlisten?.(); };
  }, []);
  return { open, show: () => setOpen(true), close: () => setOpen(false) };
}

export function AboutPanel({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="about-backdrop" onClick={onClose}>
      <div className="about-panel" role="dialog" aria-modal="true" aria-label="About StreamSorcerer" onClick={(e) => e.stopPropagation()}>
        <img src="/icon-192.png" alt="" width={72} height={72} />
        <h2>StreamSorcerer</h2>
        <div className="muted small">Version {VERSION}</div>
        <p>Unofficial remote for Cambridge Audio streamers.</p>
        <p>Created by <a href={AUTHOR_URL} target="_blank" rel="noreferrer" onClick={openLink}>{AUTHOR}</a></p>
        <p className="small">
          <a href={AUTHOR_URL} target="_blank" rel="noreferrer" onClick={openLink}>github.com/gabrieljaquish</a>
          {' · '}
          <a href={REPO_URL} target="_blank" rel="noreferrer" onClick={openLink}>Source code</a>
        </p>
        <p className="muted small">Free and open source under the MIT License.<br />
          Not affiliated with or endorsed by Cambridge Audio. StreamMagic is a trademark of Cambridge Audio.</p>
        <button className="btn primary" onClick={onClose} autoFocus>OK</button>
      </div>
    </div>
  );
}
