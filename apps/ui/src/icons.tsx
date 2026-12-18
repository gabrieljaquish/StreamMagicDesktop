/**
 * One consistent line-icon set (24×24, 1.75 px stroke), drawn in the style of
 * Lucide (ISC licence). Inline so the app needs no icon dependency.
 */
import React from 'react';

type P = React.SVGProps<SVGSVGElement> & { size?: number };

function make(paths: React.ReactNode, fill = false) {
  return function Icon({ size = 20, ...rest }: P) {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden focusable="false"
        fill={fill ? 'currentColor' : 'none'} stroke={fill ? 'none' : 'currentColor'}
        strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" {...rest}>{paths}</svg>
    );
  };
}

export const IconPlay = make(<path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5Z" />, true);
export const IconPause = make(<><rect x="6" y="4" width="4" height="16" rx="1" /><rect x="14" y="4" width="4" height="16" rx="1" /></>, true);
export const IconPrev = make(<><polygon points="19 20 9 12 19 4 19 20" /><line x1="5" y1="19" x2="5" y2="5" /></>);
export const IconNext = make(<><polygon points="5 4 15 12 5 20 5 4" /><line x1="19" y1="5" x2="19" y2="19" /></>);
export const IconShuffle = make(<><path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22" /><path d="m18 2 4 4-4 4" /><path d="M2 6h1.9c1.5 0 2.9.9 3.6 2.2" /><path d="M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8" /><path d="m18 14 4 4-4 4" /></>);
export const IconRepeat = make(<><path d="m17 2 4 4-4 4" /><path d="M3 11v-1a4 4 0 0 1 4-4h14" /><path d="m7 22-4-4 4-4" /><path d="M21 13v1a4 4 0 0 1-4 4H3" /></>);
export const IconVolume = make(<><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><path d="M15.54 8.46a5 5 0 0 1 0 7.07" /></>);
export const IconMute = make(<><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" /><line x1="22" y1="9" x2="16" y2="15" /><line x1="16" y1="9" x2="22" y2="15" /></>);
export const IconPower = make(<><path d="M12 2v10" /><path d="M18.4 6.6a9 9 0 1 1-12.77.04" /></>);
export const IconSearch = make(<><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></>);
export const IconChevronDown = make(<path d="m6 9 6 6 6-6" />);
export const IconMore = make(<><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>);
export const IconGrip = make(<><circle cx="9" cy="6" r="1" /><circle cx="15" cy="6" r="1" /><circle cx="9" cy="12" r="1" /><circle cx="15" cy="12" r="1" /><circle cx="9" cy="18" r="1" /><circle cx="15" cy="18" r="1" /></>);
export const IconMusic = make(<><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></>);
export const IconRadio = make(<><circle cx="12" cy="12" r="2" /><path d="M4.93 19.07a10 10 0 0 1 0-14.14" /><path d="M7.76 16.24a6 6 0 0 1 0-8.49" /><path d="M16.24 7.76a6 6 0 0 1 0 8.49" /><path d="M19.07 4.93a10 10 0 0 1 0 14.14" /></>);
export const IconCast = make(<><path d="M5 17H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-1" /><polygon points="12 15 17 21 7 21 12 15" /></>);
export const IconTv = make(<><rect x="2" y="7" width="20" height="15" rx="2" /><polyline points="17 2 12 7 7 2" /></>);
/** USB input: our own drawing of the generic connector symbol (arrow, circle and square tips, round base). Not the licensed USB-IF artwork. */
export const IconUsb = make(<><path d="M12 3v14.5" /><path d="m9.5 5.5 2.5-3 2.5 3" /><circle cx="12" cy="19.5" r="2" /><circle cx="6.5" cy="9" r="1.5" /><path d="M6.5 10.5v1.5l5.5 3.5" /><rect x="16" y="6.5" width="3" height="3" rx=".4" /><path d="M17.5 9.5v2l-5.5 3" /></>);
export const IconDisc = make(<><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="3" /></>);
export const IconBluetooth = make(<path d="m7 7 10 10-5 5V2l5 5L7 17" />);
export const IconServer = make(<><rect x="2" y="3" width="20" height="8" rx="2" /><rect x="2" y="13" width="20" height="8" rx="2" /><path d="M6 7h.01M6 17h.01" /></>);
export const IconUser = make(<><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>);
export const IconList = make(<><path d="M8 6h13M8 12h13M8 18h13" /><path d="M3 6h.01M3 12h.01M3 18h.01" /></>);
export const IconHistory = make(<><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l4 2" /></>);
export const IconChevronRight = make(<path d="m9 18 6-6-6-6" />);
export const IconWifiOff = make(<><path d="M12 20h.01" /><path d="M8.5 16.43a5 5 0 0 1 7 0" /><path d="M2 8.82a15 15 0 0 1 4.17-2.65" /><path d="M10.66 5c4.01-.36 8.14.9 11.34 3.76" /><path d="M16.85 11.25a10 10 0 0 1 2.22 1.68" /><path d="M5 13a10 10 0 0 1 5.24-2.76" /><path d="m2 2 20 20" /></>);

export const IconAirplay = IconCast;
/** Google Cast style: screen with signal arcs in the corner. */
export const IconChromecast = make(<><path d="M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6" /><path d="M2 12a9 9 0 0 1 8 8" /><path d="M2 16a5 5 0 0 1 4 4" /><path d="M2 20h.01" /></>);
/** Audio level bars (used for Spotify Connect). */
export const IconBars = make(<><path d="M4 10v4" /><path d="M8 6v12" /><path d="M12 3v18" /><path d="M16 7v10" /><path d="M20 10v4" /></>);
/** Sound waves (used for TIDAL Connect). */
export const IconWaves = make(<><path d="M2 7c.6.5 1.2 1 2.5 1C7 8 7 6 9.5 6c2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1" /><path d="M2 12c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1" /><path d="M2 17c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1" /></>);
/** Vinyl record (used for Qobuz). */
export const IconVinyl = make(<><circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="2" /><path d="M6 12a6 6 0 0 1 6-6" /><path d="M18 12a6 6 0 0 1-6 6" /></>);
/** Coaxial digital input: an RCA plug with its centre pin. */
export const IconCoax = make(<><path d="M12 22v-4" /><rect x="8" y="11" width="8" height="7" rx="1.5" /><path d="M10 14.5h4" /><path d="M9.5 11V6.5h5V11" /><path d="M12 6.5V2" /></>);
/** Optical (TOSLINK) input: an angled TOSLINK plug (pin, square ferrule, body, boot) with its cable. */
export const IconOptical = make(<><g transform="translate(2.2 20.6) rotate(-35)"><path d="M0 0h1.8" /><rect x="1.8" y="-2.6" width="4.4" height="5.2" rx=".6" /><rect x="6.8" y="-4.2" width="9.6" height="8.4" rx="2" /><path d="M9.2 -4.2v8.4" /><path d="M16.4 -2.2h2.2a.9.9 0 0 1 .9.9v2.6a.9.9 0 0 1-.9.9h-2.2" /></g><path d="M18.2 9.4c1.7-1.2 3-3.2 3.2-7" /></>);
/** Concentric rings (Roon Ready). */
export const IconRings = make(<><circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" /></>);
export const IconPhone = make(<><rect x="5" y="2" width="14" height="20" rx="2" /><path d="M12 18h.01" /></>);

/** Pick a generic glyph for a streamer source by its id or name (never a service logo). */
export function sourceIcon(id: string, name = ''): (p: P) => React.ReactElement {
  const byId: Record<string, (p: P) => React.ReactElement> = {
    IR: IconRadio, HDMI1: IconTv, USB_AUDIO: IconUsb, SPDIF_COAX: IconCoax, SPDIF_TOSLINK: IconOptical,
    MEDIA_PLAYER: IconServer, AIRPLAY: IconAirplay, CAST: IconChromecast, SPOTIFY: IconBars, TIDAL: IconWaves,
    QOBUZ: IconVinyl, ROON: IconRings, QPLAY: IconPhone, BLUETOOTH: IconBluetooth,
  };
  if (byId[id]) return byId[id];
  const s = `${id} ${name}`.toLowerCase();
  if (/radio|iradio|podcast/.test(s)) return IconRadio;
  if (/hdmi|tv|arc/.test(s)) return IconTv;
  if (/usb/.test(s)) return IconUsb;
  if (/optic|toslink/.test(s)) return IconOptical;
  if (/spdif|coax|digital/.test(s)) return IconCoax;
  if (/bluetooth|bt/.test(s)) return IconBluetooth;
  if (/spotify/.test(s)) return IconBars;
  if (/tidal/.test(s)) return IconWaves;
  if (/qobuz/.test(s)) return IconVinyl;
  if (/roon/.test(s)) return IconRings;
  if (/chromecast|cast/.test(s)) return IconChromecast;
  if (/airplay|connect/.test(s)) return IconAirplay;
  if (/media|upnp|library|server/.test(s)) return IconServer;
  return IconMusic;
}
