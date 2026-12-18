/**
 * Official service logos, used unaltered to label the matching source on the streamer.
 * Each is shown in monochrome (white on dark, black on light) as its owner's guidelines ask.
 * Sources and terms: see BRANDS.md in this folder. Sources without an entry here use our own icons.
 */
import spotifyFullWhite from './spotify/full-white.svg';
import spotifyFullBlack from './spotify/full-black.svg';
import tidalFullWhite from './tidal/full-white.png';
import tidalFullBlack from './tidal/full-black.png';
import qobuzFullWhite from './qobuz/full-white.png';
import qobuzFullBlack from './qobuz/full-black.png';

export interface BrandLogo {
  /** Logo for dark backgrounds. */
  dark: string;
  /** Logo for light backgrounds. */
  light: string;
  /** "icon": shown above the text label. "full": icon + wordmark, replaces the label. */
  kind: 'icon' | 'full';
  /** Display height in px (Spotify: icon never below 21 px, full logo never below 70 px wide). */
  height: number;
}

export const BRAND_LOGOS: Record<string, BrandLogo> = {
  SPOTIFY: { dark: spotifyFullWhite, light: spotifyFullBlack, kind: 'full', height: 22 },
  TIDAL: { dark: tidalFullWhite, light: tidalFullBlack, kind: 'full', height: 15 },
  QOBUZ: { dark: qobuzFullWhite, light: qobuzFullBlack, kind: 'full', height: 32 },
};
