# Third-party logos and trademarks

_Last reviewed: 18 December 2026, against each owner's guidelines as published on that date._

StreamSorcerer is a free, open-source controller for Cambridge Audio streamers. It is not affiliated
with, endorsed by or supported by Cambridge Audio or any company named below. All trademarks and
logos belong to their owners.

This page lists every third-party name and logo the app shows. For each one it says where the
artwork came from, which published guidelines apply, and how we follow them. The asset files live
in [`apps/ui/src/brands/`](../apps/ui/src/brands/); [`BRANDS.md`](../apps/ui/src/brands/BRANDS.md)
in that folder is the short version of this page for contributors.

## Why the logos appear at all

The streamer reports its inputs ("Spotify Connect", "TIDAL Connect", "Qobuz Connect" and so on).
The app's source bar shows one button per input so you can switch to it. Where a service publishes
logo artwork for partners, we label its button with that official logo so it is recognisable. The
logos are never used as StreamSorcerer's own branding, in its app icon or in marketing.

## General rules we apply to every logo

- **Official files only.** Each logo comes from the owner's own download or kit, as supplied. We
  don't redraw, trace or recreate any logo, and we never retype a wordmark in a font.
- **Unaltered.** No change to shape, proportion, spacing or artwork. Files are only scaled
  uniformly, with their aspect ratio kept.
- **Monochrome.** White on dark backgrounds and black on light, as the owners' guidelines allow. A
  logo is never tinted with the app's accent colour and never gets a glow or gradient.
- **Same dimming as everything else in the tray.** Unselected tray items, our icons and labels
  included, are drawn in the theme's text colour at 50% opacity (85% on hover, full when selected),
  so a logo is shown exactly like its neighbours. The artwork itself is untouched. None of the
  guidelines we follow mentions opacity, and Spotify's asks only that the logo stays clear of busy
  or low-contrast areas; the dimmed logos keep the same contrast as the text labels next to them.
- **Labels, not endorsement.** Logos only name the input they switch to. Nothing in the app
  suggests a partnership.
- **Our own icons elsewhere.** Where an owner forbids or doesn't publish a logo for this use, we show
  our own generic line icon and, where allowed, the plain name.

## Service by service

### Spotify: official full logo

- **Files:** `spotify/full-white.svg`, `spotify/full-black.svg` (Full Logo, RGB), from
  `2024-spotify-full-logo.zip`.
- **Source:** Spotify for Developers, Design & Branding Guidelines:
  https://developer.spotify.com/documentation/design
- **What the guidelines say, and what we do:**

  | Guideline | How we comply |
  |---|---|
  | "In partner integrations, you should always use our full logo (icon + wordmark)." The icon alone is only for when there is no room. | The source button shows the full logo, which replaces both our icon and the text label. |
  | "The Spotify logo should never be smaller than 70px in digital." | Shown 22 px tall, about 80 px wide. |
  | Clear space equal to half the icon's height. | The logo sits centred in its button with padding on every side. |
  | Green only on black or white backgrounds; otherwise monochrome. Black on light, white on dark. | White on dark themes, black on light themes. Green isn't used. |
  | "The logo should not be misinterpreted, modified, or added to." | The files are used exactly as supplied. |
  | "The wordmark should never exist without the icon." | Only the combined artwork is used. The word "Spotify" is never set in a font as a logo. |
  | Text in the UI uses "the default sans-serif font for the platform". | Our labels use the system sans-serif font. Spotify's own typeface isn't needed or included. |
  | "Spotify content should never be seated next to content from similar services." | This rule covers content (tracks, albums, artwork). The source bar is a list of inputs, not Spotify content. We don't show Spotify content beside other services' content. |

### TIDAL: official horizontal logo

- **Files:** `tidal/full-white.png`, `tidal/full-black.png` (horizontal logo, RGB), from TIDAL's
  logo-and-fonts kit `TIDAL-LogoFonts-2021Q4.zip`, supplied by the project owner.
- **Guidelines:** TIDAL publishes no public usage guide for third parties.
- **How we use it:** The logo is used unmodified, in black or white only, at 15 px tall in the
  source bar. The kit's Nationale typefaces are **not** included in this repository and aren't used.

### Qobuz: official logo

- **Files:** `qobuz/full-black.png` is `QBZ_logo_black.png` from the Qobuz press kit, supplied by
  the project owner. `qobuz/full-white.png` is the same artwork with its colour set to white on a
  transparent background, to match the white logo Qobuz publishes in the same kit.
- **Source:** Qobuz press kit, linked from https://community.qobuz.com/press
- **Guidelines:** Qobuz publishes no usage guide. The logo is used unmodified, in black or white
  only, at 32 px tall.

### AirPlay: name only, no Apple icon

- **Source:** Apple Human Interface Guidelines, AirPlay:
  https://developer.apple.com/design/human-interface-guidelines/airplay
- **What it says:** "Don't use the AirPlay icon or name in custom buttons or interactive elements.
  Use the icon and the name AirPlay only in noninteractive ways." The guidance also says to use
  "AirPlay" as a noun, with that capitalisation.
- **What we do:** The Apple AirPlay icon is not used anywhere. The input uses our own generic
  screen-and-triangle glyph.
- **Open point:** The streamer names this input "AirPlay", and the app shows that name on the
  input's button in the source bar, which is an interactive element. Apple's guidance asks for the
  name to be used only in non-interactive ways. Options are to show the name only in Settings (not
  on the button), or to leave the AirPlay input hidden in the bar by default (people start AirPlay
  from their Apple device anyway). This is not decided yet.

### Roon Ready: name only

- **Source:** Danny Dulai of Roon Labs, on the Roon community forum, 23 May 2017: "You can use the
  name to refer to the software, but you can't use the logo (icon or text logo)."
  https://community.roonlabs.com/t/using-the-roon-logo/26086
- **What we do:** We show the name "Roon Ready" and our own concentric-rings icon. No Roon logo.

### Google Cast: name only

- **Source:** Google Cast UX guidelines (last updated 24 October 2024):
  https://developers.google.com/cast/docs/ux_guidelines
- **What it says:** The guidance covers the Cast button inside sender apps built on the Cast SDK,
  and a "Google Cast" badge for marketing that must link to Google's app list. Neither covers
  labelling a streamer's input.
- **What we do:** We show the name "Google Cast" and our own generic cast-screen glyph. No Google
  badge or Cast SDK icon.

### QPlay: name only

- Tencent publishes no QPlay logo or brand kit. We show the name and our own phone icon.

### USB: our own generic icon

- **Source:** USB-IF Logo Trademark License Agreement and Usage Guidelines:
  https://www.usb.org/sites/default/files/usb-if_original_logo_usage_guidelines_final_2024.01.29.pdf
- **What it says:** The USB trident logo is a registered trademark of USB-IF. It is licensed only
  for hardware (hubs, peripherals, add-in cards, motherboards) that has passed USB-IF compliance
  testing, under a signed licence agreement. It is not open for general use.
- **What we do:** StreamSorcerer is software, not a tested USB product, so it doesn't use the
  licensed artwork. The USB input uses our own line drawing of the generic connector symbol (arrow,
  circle and square tips, round base), the same kind of glyph open icon sets such as Lucide and
  Material Symbols ship. It is not USB-IF's artwork, but the trident shape is the basis of USB-IF's
  mark. If USB-IF objects, we'll switch to a drawing of a plain USB plug.

### Coax, Optical, TV (HDMI eARC), Bluetooth, Internet Radio, Media Library

- These are generic inputs. They use our own line icons: an RCA plug for coax, an angled TOSLINK
  plug for optical, a TV, a Bluetooth rune, a radio and a server.
- "Bluetooth" is a trademark of Bluetooth SIG. We use the word only to name the input. The icon is
  our own line drawing of the Bluetooth rune, the generic glyph open icon sets ship. It is not
  Bluetooth SIG's logo artwork, but the rune is part of Bluetooth SIG's figure mark. If they object,
  we'll switch to a generic wireless icon.

## Cambridge Audio and StreamMagic

"Cambridge Audio" and "StreamMagic" are trademarks of their owner. They are used only in plain text
to say which devices this app works with. No Cambridge Audio logo is used. The app's About panel
and the README carry a "not affiliated or endorsed" notice.

## Keeping this page current

Brand guidelines change. Before each release, recheck the links above. If a guideline changes,
update the files, update this page and its review date, and note the change in the release notes.
If an owner asks us to change or stop using their mark, we'll do so promptly. Please open an issue.
