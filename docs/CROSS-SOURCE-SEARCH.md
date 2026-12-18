# Cross-source search: research and design

_Status: research only, for a future release (not scheduled). Written 2026-12-18._
_Nothing here is built yet. Claims are marked **verified** (seen on our CXN100 SE or in
official docs), **documented** (third-party docs or reference clients) or **hypothesis**._

## Goal

Type "Bill Evans" once and get artists, albums, songs, playlists and radio stations from every
library the user has enabled (local media servers, Spotify, TIDAL, Qobuz, internet radio),
grouped and labelled by source, and press play on any result to hear it on the streamer.
This is what the StreamMagic phone app offers today.

## Decisions so far (Gabe, 2026-12-18)

* **Built first (v1): network media servers, the streamer's USB drive, and internet radio.**
  Gabe has no music server, and streaming-service search depends on keys and play commands
  we don't have, so Spotify, TIDAL and Qobuz are left for later. (An earlier plan put
  local media + Spotify first.) Implementation: `packages/search`, see "What v1 does" below.
* **One global search box at the top of the app.** Typing gives predictive,
  auto-completing suggestions across every source that is enabled for global search.
* **Every suggestion says what it is:** Artist, Album, Song, Playlist or Radio Station
  (plus its source).
* **Two toggles per source in Settings:**
  1. *On the streamer*: the source is enabled on the streamer, as today.
  2. *In global search*: the source is included in StreamSorcerer's search box.
  The second toggle can only be switched on when the first is on. Example: Qobuz stays
  enabled on the streamer but is left out of global search because it is slow.

## What v1 does (implemented)

* **`packages/search`** (TypeScript, shared by desktop and web): a provider per source, a fan-out
  engine with per-source progress, ranking, de-duplication, inline completion, and a player.
  * *Network media servers:* discovered with SSDP (multicast, or unicast to an address the user
    types, which crosses VLANs) or added by description URL. Search uses ContentDirectory
    `Search` when the server supports it; otherwise the library is walked once with `Browse`
    and searched locally (re-walked when `SystemUpdateID` changes).
  * *USB drive on the streamer:* the streamer's own ContentDirectory (port 8050, URL from
    `/smoip/system/upnp`). It reports no search support, so it is always indexed. **Confirmed
    2026-12-18 with a FLAC drive:** the drive appears as one folder (`USB DISK`) of plain files,
    with no album or artist folders and no bit depth or sample rate.
    So albums and artists are built from the track tags (an album plays its tracks as a queue).
    A replug gives new object ids and `file:///tmp/usm/<n>/` paths and bumps `SystemUpdateID`,
    so searches check it (at most every 3 s) and re-index when it changes.
  * *Internet radio:* radio-browser.info (mirrors tried in turn) plus radio presets on the unit.
  * *Playback:* stations via `/stream/radio` (or preset recall); songs, albums and playlists via
    the streamer's AVTransport (`SetAVTransportURI` + `Play`, next track queued with
    `SetNextAVTransportURI`, followed by polling `GetPositionInfo`). **Confirmed on the real
    streamer 2026-12-18** (amp off): a USB song played as 44.1 kHz/16-bit FLAC (source
    `MEDIA_PLAYER`) and a 21-track queue advanced on its own.
* **Desktop:** HTTP through `tauri-plugin-http` (scope: any `http://` host, and
  `https://*.api.radio-browser.info`), SSDP in Rust (`src-tauri/src/ssdp.rs`).
* **Web:** the relay adds `POST /api/fetch` (LAN `http://` hosts and the radio directory only)
  and `GET /api/media-servers[?host=]`.
* **UI:** search box in the top bar (⌘K / Ctrl+K), dropdown with a top result and a mix of
  types, every row labelled Artist / Album / Song / Playlist / Radio Station plus its source,
  ghost-text completion (Tab or →), Enter for the full results page with type and source
  filters. Settings → Search sources has "On the streamer" and "In global search" columns;
  media servers, USB and radio are built in, Spotify/TIDAL/Qobuz show the streamer's state with
  the search toggle disabled.
* **Dev:** `npm run mock` now also serves a fake streamer UPnP player with a USB library
  (`:8050`) and a fake NAS (`:9790`, add `http://127.0.0.1:9790/description.xml` in Settings).

## The one fact that shapes everything

**The streamer cannot search.** SMOIP has no search or browse endpoint (`zone/browse`,
`media/browse` and similar all return 404; see `captures/` and
[API-RESEARCH.md](API-RESEARCH.md)). So StreamSorcerer has to search each service itself,
over that service's own API, and then tell the streamer what to play. Search and playback
are two separate problems per source:

| Source | How we search | How the streamer plays it | Confidence |
|---|---|---|---|
| Local media (UPnP/DLNA servers on the LAN) | UPnP ContentDirectory `Search` (or a cached `Browse` index when a server can't search) | Streamer's own UPnP renderer on port 8050 (`SetAVTransportURI` + `Play`), or SMOIP `queue/add` | Search: documented. Renderer and its formats verified; playback needs a write test |
| Spotify | Spotify Web API `GET /search` (user signs in with their own account) | Spotify Connect: Web API `PUT /me/player/play?device_id=<streamer>` | Documented. Needs Premium and the streamer showing in the user's device list |
| TIDAL | TIDAL Developer API v2 `GET /searchResults/{query}` | **Unknown.** TIDAL Connect has no third-party controller API. The StreamMagic app plays TIDAL through the streamer's built-in TIDAL client somehow | Search: documented. Play: unknown, needs a traffic capture |
| Qobuz | No public API (Qobuz no longer issues developer credentials) | **Unknown**, same as TIDAL. Qobuz Connect is controllable from Qobuz's own apps only | Blocked on both halves without the capture |
| Internet radio | A public station directory (radio-browser.info), optionally the streamer's airable IDs | SMOIP `/stream/radio` with `name` + `url` (or `airable_radio_id`) | Documented, used by Home Assistant |

## How the StreamMagic app most likely does it (hypothesis)

Built-in TIDAL, Qobuz, Deezer, Amazon Music and internet radio are signed into **inside the
StreamMagic app** and keep working from presets without the phone, so the streamer itself
holds a session for each service. `/smoip/system/services` on our unit lists exactly
`amazon, qobuz, tidal, deezer` (verified). That is the same list
[airable](https://www.airablenow.com/?p=340) sells to hardware makers: one API that fronts
internet radio, podcasts, TIDAL, Qobuz, Deezer and Amazon Music, offered as a built-in
part of StreamUnlimited's streaming platform. SMOIP already speaks airable for radio
(`/stream/radio?airable_radio_id=...`, presets carry `airable_radio_id`).

So the likely flow in the official app is: app (or streamer) queries airable's catalogue
with device credentials, user picks a result, app sends a SMOIP command carrying an
airable or service item ID, streamer fetches the stream. airable's API is under NDA and
needs certification, so **we can't call it ourselves**; what we can do is send the same
SMOIP play command the app sends, once we know it. That makes the traffic capture
(experiment E3 below) the single most valuable next step for TIDAL and Qobuz.

## Architecture

```
            ┌──────────────── StreamSorcerer UI (React) ────────────────┐
 query ───▶ │ SearchBox → SearchService.search("Bill Evans")             │
            │   results stream in per provider, grouped by type          │
            └──────────────┬─────────────────────────────────────────────┘
                           │ fan-out (parallel, per-provider timeout)
   ┌───────────────┬───────┴───────┬──────────────┬──────────────┐
   ▼               ▼               ▼              ▼              ▼
 UpnpProvider  SpotifyProvider  TidalProvider  QobuzProvider  RadioProvider
 (LAN SOAP)    (Web API)        (API v2)       (TBD)          (radio-browser)
   │               │               │              │              │
   └──── play(item) ───────────────┴──────────────┴──────────────┘
                           ▼
            PlaybackRouter → SMOIP client / UPnP AVTransport / Spotify Connect
```

* **New package `packages/search`** (TypeScript, shared by desktop and web). Each provider
  implements:

  ```ts
  interface SearchProvider {
    id: 'upnp' | 'spotify' | 'tidal' | 'qobuz' | 'radio';
    enabled(): boolean;                       // user toggle + signed in
    search(q: string, opts: { types: ItemType[]; limit: number; signal: AbortSignal })
      : Promise<SearchResult[]>;
    play(item: SearchResult, target: Streamer): Promise<void>;
    canPlayOn(target: Streamer): Capability;  // 'yes' | 'no' | 'needs-signin' | 'unknown'
  }
  ```

* **Result model:** `{ source, type: artist|album|song|playlist|station, title, subtitle,
  artUrl, durationS?, isrc?, upc?, quality?, providerRef }`. `providerRef` is opaque to the
  UI and only the provider understands it (a UPnP `res` URL + DIDL, a Spotify URI, ...).
* **Fan-out:** fire all enabled providers in parallel, debounce typing (300 ms), cancel the
  previous query with `AbortController`, render each provider's results as they land
  (2.5 s soft timeout, then show "TIDAL is slow" instead of blocking).
* **Grouping and ranking:** default view groups by type (Top result, Artists, Albums,
  Tracks, Playlists, Stations), each row carrying a source badge; a filter chip row
  switches to one source. Optional merge: collapse the same album or track from several
  sources by UPC/ISRC (Spotify and TIDAL return them) or normalised artist + title, and show
  the best quality first (local FLAC/hi-res > Qobuz/TIDAL hi-res > Spotify).
* **Where the network calls run.** Browsers block most of this (CORS, no SOAP to LAN, no
  multicast for SSDP). The Tauri app runs providers through Rust commands or the Tauri
  HTTP plugin; the web app runs them in `apps/relay`. Same TS code, a `fetch`/`udp`
  adapter per shell.
* **Credentials:** OAuth 2 with PKCE and a loopback redirect for Spotify and TIDAL; tokens in
  the OS keychain (Tauri) or the relay's data dir (web). No passwords stored by us.
* **Settings → Sources:** see the next section.

## UI: the global search box and settings

### Search box

* Lives in the top bar on every tab (and in the menu-bar mini player as a compact field);
  `⌘K` / `Ctrl+K` focuses it.
* **Predictive suggestions while typing** (from 2 characters, 200–250 ms debounce,
  previous request cancelled). The dropdown shows up to ~8 rows: one **Top result**, then
  a mix ordered by relevance. Every row has: art thumbnail, title, a **type label**
  (Artist, Album, Song, Playlist, Radio Station), a subtitle (artist / album / owner /
  station country) and a **source badge** (Local, Spotify, ...).
* Inline auto-complete: the best suggestion's title is ghosted after the caret; `Tab` or
  `→` accepts it.
* `Enter` on a row plays it (Song, Album, Playlist, Station) or opens it (Artist);
  `Enter` with no row selected opens the **full results page**: sections for Artists,
  Albums, Songs, Playlists, Radio Stations, with filter chips per type and per source.
* Recent searches show when the box is empty.
* A slow source never blocks the dropdown: rows appear as each source answers, and a
  source that misses the 2.5 s budget shows a small "Spotify still searching" line.

### Fast suggestions per source (PoC)

| Source | Typeahead | Full results |
|---|---|---|
| Local media | Prefix match against a local index of artists, albums, track titles and playlists, built by walking `Browse` once and refreshed when the server's `SystemUpdateID` changes. Instant, no network per keystroke. | UPnP `Search` where the server supports it, else the same index |
| Spotify | `GET /search?type=artist,album,track,playlist&limit=5&best_match=true`, cached per prefix, min 2 characters, to stay inside rate limits | Same call with `limit=10` per type plus paging |

Result types map like this: UPnP `object.container.person.musicArtist` → Artist,
`object.container.album.musicAlbum` → Album, `object.item.audioItem.musicTrack` → Song,
`object.container.playlistContainer` → Playlist; Spotify `artist`/`album`/`track`/`playlist`
the same way; radio stations (later) → Radio Station.

### Settings → Sources

One row per source:

| Source | On the streamer | In global search |
|---|---|---|
| Local media (one sub-row per discovered server) | n/a (always available) | toggle per server |
| Spotify | mirrors the streamer's `SPOTIFY` source | toggle, plus "Sign in to Spotify" / Client ID |
| TIDAL, Qobuz, Deezer, Amazon (later) | mirrors `system/services` / `system/sources` | toggle, greyed out until the streamer toggle is on |
| Internet radio (later) | always available | toggle |

* "On the streamer" reads the unit's own state (`/smoip/system/sources`,
  `/smoip/system/services`). Writing it (hiding/showing a source on the unit) uses
  `system/sources/<ID>`, whose parameters are not mapped yet, so in the PoC this column is
  read-only with a note "change this in the StreamMagic app".
* "In global search" is ours, stored in app settings. It is disabled (and forced off) while
  the source is off on the streamer, and a source that needs sign-in shows the sign-in
  button instead of the toggle until signed in.

## Per-source design

### Local media: UPnP / DLNA media servers

* **Discover** servers with SSDP `M-SEARCH` for `urn:schemas-upnp-org:device:MediaServer:1`
  (multicast; needs the native shell or relay, and an mDNS/SSDP-friendly VLAN: Gabe's
  streamer is on 10.0.20.0/24, so the server must be reachable from wherever
  StreamSorcerer runs). Also allow adding a server by URL.
* **Search:** call `GetSearchCapabilities`. If it lists `dc:title`, `upnp:artist`,
  `upnp:album` (MinimServer, Asset, Twonky, Plex, Jellyfin, Synology and Serviio
  generally do), send `Search(ContainerID="0", SearchCriteria=…)` per type:
  * artists: `upnp:class = "object.container.person.musicArtist" and dc:title contains "Bill Evans"`
  * albums: `upnp:class derivedfrom "object.container.album" and (dc:title contains "…" or upnp:artist contains "…")`
  * tracks: `upnp:class derivedfrom "object.item.audioItem" and (dc:title contains "…" or upnp:artist contains "…")`
  Parse the DIDL-Lite response for `dc:title`, `upnp:artist`, `upnp:album`,
  `upnp:albumArtURI`, and `res` (URL, `protocolInfo`, `bitsPerSample`, `sampleFrequency`).
* **No search support:** walk `Browse` once in the background, keep the result in
  memory as a cache (never written to disk, per the README's Scope), refresh on
  `SystemUpdateID` change. A real library database belongs in a media server, not here.
* **Play:** three candidate routes, in order of preference:
  1. SMOIP `queue/add` then `zone/play_control` (the app's own path; parameters unknown,
     the admin page references `queue/add`, `queue/list` exists and says it is for media
     library playback). Learn the parameters from the E3 capture.
  2. UPnP AVTransport on the streamer (`:8050`, verified present): `SetAVTransportURI`
     with the item's `res` URL and DIDL metadata, then `Play`. Standard, and works for
     single tracks; for albums use `SetNextAVTransportURI` or our own queue.
  The renderer's `GetProtocolInfo` sink lists FLAC, WAV, AIFF, DSF/DFF, MP3, AAC/M4A,
  OGG, WMA and L16 (verified by E1), so any normal library file can be sent this way.
* **The streamer's own ContentDirectory is an empty stub** (verified by E1): no search or
  sort capabilities, `SystemUpdateID` 0, root holds 0 items. It does not re-publish LAN
  libraries or services, so local search must talk to the media servers directly.
* **VLANs:** E1's SSDP scan from Gabe's Mac (10.0.10.x) got no replies at all, not even from
  the streamer (10.0.20.x): multicast does not cross the VLANs. Settings therefore needs an
  **"Add media server by address"** field next to discovery.

### Spotify

_What Spotify and Qobuz would really take, with a capture plan: [SPOTIFY-QOBUZ-ACCESS.md](SPOTIFY-QOBUZ-ACCESS.md)._

* **Search:** `GET https://api.spotify.com/v1/search?q=…&type=artist,album,track,playlist`.
  Since Feb 2026, apps in the free tier (now called the Personal tier) get at most
  **10 results per type** per call (paging with `offset` still works) and a new
  `best_match=true` option returns one top hit
  ([Feb 2026 guide](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide),
  [Dec 2026 changelog](https://developer.spotify.com/documentation/web-api/references/changes/december-2026)).
* **Play:** `GET /me/player/devices`, pick the device whose name matches the streamer's
  `system/info.name` (for us "Hi-Fi"), then
  `PUT /me/player/play?device_id=…` with `context_uri` (album, playlist, artist) or `uris`
  (tracks). The streamer switches itself to the SPOTIFY source and our existing now-playing
  view picks it up.
* **Limits:** playback control needs Spotify Premium. Personal-tier apps are capped to a
  handful of authorised users and the app owner must have Premium
  ([Feb 2026 announcement](https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security));
  the Business tier needs a registered business and approval. For a free open-source app
  the practical answer is **bring your own Client ID**: each user creates a Spotify app in
  the dashboard and pastes its ID into Settings (as spotifyd, ncspot and others do).
* **Edge case:** the streamer only appears in `/me/player/devices` after the account has
  used it as a Connect target at least once (or while it is active). If it is missing, show
  "Open Spotify and pick Hi-Fi once" rather than failing silently.

### TIDAL

* **Search:** TIDAL Developer Platform, `GET https://openapi.tidal.com/v2/searchResults/{query}`
  with relationships `topHits`, `artists`, `albums`, `tracks`, `playlists`
  ([API reference via apis.io](https://apis.io/apis/tidal/tidal-searchresults-api/),
  [developer docs](https://developer.tidal.com/documentation/api-sdk/api-sdk-overview)).
  Catalogue search works with app credentials plus `countryCode`; user login (OAuth PKCE)
  is only needed for the user's own collection. Free developer registration.
* **Play: unknown.** Options, best first:
  1. **The StreamMagic app's own SMOIP command** for built-in TIDAL (hypothesis: an
     airable or TIDAL item ID sent via `queue/add`, `/stream/...`, or a preset-like call).
     Needs E2/E3.
  2. **TIDAL Connect:** supported by the CXN100 (verified on Cambridge's product page), but
     TIDAL does not offer a public controller API, so a third-party app cannot cast to it.
  3. **Fallback that always works:** open the result in the TIDAL desktop app
     (`tidal://album/<id>` deep link) so the user casts it to the streamer with TIDAL Connect.
     Clumsy but honest; label it "Open in TIDAL".
* TIDAL item IDs from the public API are the same IDs the TIDAL apps use, so if E3 shows
  the streamer takes a TIDAL track/album ID, search and play line up with no mapping.

### Qobuz

* **Search: blocked.** Qobuz pulled its public API docs and tells individual developers it
  cannot issue credentials ([Roon community thread](https://community.roonlabs.com/t/is-there-a-qobuz-rest-api/183752)).
  Open-source tools use app IDs scraped from Qobuz's web player; we should **not** ship
  that.
* **Play: unknown,** same as TIDAL. Qobuz Connect (on Gen 4 units since 2025) can only be
  driven from Qobuz's own apps ([Qobuz help](https://help.qobuz.com/en/articles/313603-can-qobuz-connect-be-used-via-a-third-party-app)).
* Qobuz says it issues an `app_id` on request (api@qobuz.com), but has told individual
  developers it won't; worth one email as an open-source project.
* **Ways forward:** (a) if E3 shows the StreamMagic app searches *through the streamer*
  (rather than calling Qobuz directly), we can do the same; (b) apply to Qobuz for a
  partner key as an open-source project; (c) otherwise ship Qobuz as "Open in Qobuz"
  only, and leave it out of search.

### Roon (optional, later)

`ROON` is a source on the streamer (verified). Roon's extension API can search a Roon
library and play to the streamer as a Roon Ready zone. Only worth it for Roon users, and
the Roon Core has to approve the extension.

### Internet radio

* **Search:** [radio-browser.info](https://www.radio-browser.info) is free, open, CORS-friendly
  and needs no key: `GET https://<mirror>/json/stations/search?name=…&limit=20&hidebroken=true`
  (pick a mirror via the `all.api.radio-browser.info` DNS round-robin; send a descriptive
  `User-Agent`). Returns name, stream URL, codec, bitrate, favicon, tags.
* **Play:** SMOIP `GET /smoip/stream/radio?name=<name>&url=<stream url>` (documented by
  aiostreammagic and Home Assistant's `internet_radio` play type).
* **Bonus:** stations saved as presets on the streamer carry `airable_radio_id`; these
  can be listed (`presets/list`) and searched locally with no network call.

## Alternative: drive the service's own desktop app (Mac)

Asked by Gabe 2026-12-18: instead of calling each service's API, control the Spotify /
Qobuz / TIDAL app already running on the Mac, which is already connected to the streamer.

* **Search through the local apps: not possible.** None of them expose search results to
  other apps. Spotify's `spotify:search:<q>` link only opens its own search screen.
* **Playback hand-off: yes, and it avoids most of the hard parts.**
  * *Spotify:* the Mac app has an AppleScript dictionary:
    `tell application "Spotify" to play track "spotify:album:<id>"`. If the app's Connect
    target is already "Hi-Fi", the album plays on the streamer, with no Web API playback
    call (hypothesis: test with E5). Search still needs the Web API.
  * *TIDAL / Qobuz:* no AppleScript. We can open a result with a deep link
    (`tidal://album/<id>`, `https://open.qobuz.com/album/<id>`), and the user presses play
    in the app with TIDAL Connect / Qobuz Connect pointed at the streamer. Auto-pressing play
    would need macOS UI scripting (Accessibility permission, breaks on app updates); not
    recommended.
* **Limits:** Mac desktop app only. Windows apps have no scripting, and the web app can't
  reach local apps. Each service's app must be installed, signed in and pointed at the
  streamer.
* **Hybrid this suggests:** search with public APIs where they exist (Spotify, TIDAL
  catalogue), play by hand-off to the local app when no direct play route exists. This
  gives TIDAL a working "search, then play in TIDAL" path before the E3 capture. Qobuz
  search stays blocked without an API key.

## Per-streamer support

StreamSorcerer targets anything controlled by StreamMagic. Home Assistant's integration
lists these SMOIP models: Evo One, Evo 75, Evo 150, CXN, CXN (v2), CXN100, CXR120, CXR200,
851N, MXN10, AXN10, EXN100, Edge NQ. Cambridge groups them into StreamMagic generations,
which matters for what each can play:

| Capability | Gen 4 (CXN100 / SE, EXN100, AXN10, MXN10, Evo 75 / 150 / 150 SE / One) | Gen 2–3 (CXN, CXN v2, 851N, Edge NQ, CXR120/200) |
|---|---|---|
| UPnP renderer for local media | Yes (verified on CXN100 SE, port 8050) | Yes (UPnP is standard on all) |
| `/stream/radio` by URL | Yes (documented) | Expected; verify per model |
| Spotify Connect | Yes | Yes |
| Built-in TIDAL / Qobuz / Deezer (via StreamMagic app) | Yes | Yes |
| Amazon Music | Yes | No ([Cambridge FAQ](https://www.cambridgeaudio.com/gbr/en/faqs/built-streaming-services-edge-nq)) |
| Qobuz Connect | Yes, since 2025 ([What Hi-Fi](https://www.whathifi.com/hi-fi/music-streamers/qobuz-connect-is-now-available-on-the-latest-cambridge-audio-streaming-products)) | Announced for later |
| TIDAL Connect | Yes | Varies by model |
| Verified by us | **CXN100 SE only** | None |

Rules that fall out of this:

* Read `/smoip/system/services` and `/smoip/system/sources` at connect time and only offer
  play routes the unit reports (e.g. hide Amazon on a CXN v2, hide Spotify playback if
  `SPOTIFY` is not a source).
* Search results are never hidden just because a unit can't play them; they show a
  disabled play button with the reason ("This streamer can't play Amazon Music").
* Cambridge's Qobuz page names only the CXN V2, 851N and Edge for in-app Qobuz among older
  units, another reason to trust `system/services` over a model list.
* Older units are on older API versions (HA notes Gen 1 vs Gen 4 differences); expect SMOIP
  parameter differences and test before claiming support.

## Experiments to close the unknowns

All reads first. Anything that changes the streamer needs Gabe's OK first, with the amp
off (the streamer is normally loud on HDMI1 and shared with the house).

| # | What | Type | Answers |
|---|---|---|---|
| E1 | UPnP probe: streamer's 8050 description, its ContentDirectory, SSDP scan for LAN media servers, 40 guessed SMOIP search/browse paths ([results](search-probe-2026-12-18.md), script `tools/search_probe.py`) | Read-only, **done** | Streamer's ContentDirectory is empty; renderer formats listed; all search/browse guesses 404; SSDP blocked across VLANs, so LAN servers still unknown. Rerun from the streamer's VLAN or with a known server address |
| E2 | In the StreamMagic app, save one TIDAL album and one Qobuz album as presets, then `GET /smoip/presets/list` | Read-only on our side (Gabe saves presets) | The `type`/`class`/ID format the streamer uses for service items; strong hint for the play command |
| E3 | Capture the StreamMagic app's WebSocket while playing a TIDAL album, a Qobuz album, a local album and a search | Traffic capture, **needs Gabe's OK** | The exact SMOIP play/queue commands, and whether the app searches TIDAL/Qobuz itself or via the streamer |
| E4 | Play one local FLAC via the streamer's AVTransport `SetAVTransportURI` + `Play` | Write, **needs OK** | Whether route 2 for local media works and which SMOIP source it shows |
| E5 | Spotify: list devices with a personal-tier Client ID and start an album on "Hi-Fi" | Write to Spotify, **needs OK** | End-to-end Spotify path |

**How to do E3 without a phone sniffer:** the SMOIP WebSocket is plain `ws://` on port 80,
so any packet capture that sees the app's traffic shows every command in clear text (no
TLS interception needed; we only want app ↔ streamer messages). Easiest options:
(1) run the StreamMagic iOS app on Gabe's Apple Silicon Mac (if the developer allows it in
the Mac App Store) and capture with Wireshark on the Mac, filter `ip.addr==10.0.20.12 &&
websocket`; (2) mirror the phone's switch/AP port on the router; (3) Android emulator with
the APK. The capture would also show whether the app opens its own HTTPS connections to
TIDAL/Qobuz/airable (hostnames via DNS/SNI) during search.

## Suggested delivery order

1. **PoC: local media + Spotify** (Gabe's call). Search box, predictive dropdown with type
   labels, Settings → Sources with the two toggles, UPnP discovery/index/search, Spotify
   sign-in (bring-your-own Client ID, Premium required) and Connect playback. Needs E1, E4
   and E5.
2. **Internet radio** (no account; play route already documented).
3. **TIDAL** search after E3; playback through whatever E3 reveals, else "Open in TIDAL".
4. **Qobuz** only if E3 shows a usable path; otherwise "Open in Qobuz".

Rough size of the PoC: `packages/search` core and the search UI about a week; UPnP
discovery, index, search and playback about a week; Spotify a few days.

## Risks

* **Unofficial command surface.** Any play command learned from E3 is undocumented and could
  change with firmware; keep each behind the provider and fail soft.
* **Terms of service.** Use only official developer APIs (Spotify, TIDAL, radio-browser).
  No scraped Qobuz keys, no airable calls without a contract.
* **Spotify quota.** Personal tier caps users per Client ID, hence bring-your-own ID.
* **Network layout.** SSDP and UPnP need the desktop to reach the media server and the
  streamer; on Gabe's VLAN setup that means the same SSDP/mDNS reflection the official app
  already needs.

## Sources

* Our captures: `captures/20261218-101643/` and `captures/20261218-113538-search-probe/`
  (Gabe's Mac only; summary in [search-probe-2026-12-18.md](search-probe-2026-12-18.md)).
* [Cambridge Audio: built-in streaming services](https://www.cambridgeaudio.com/gbr/en/faqs/built-streaming-services-edge-nq)
* [Cambridge Audio CXN100 product page](https://cambridgeaudio.com/usa/en/products/hi-fi/cx-series/cxn100)
* [What Hi-Fi: Qobuz Connect on Cambridge Audio](https://www.whathifi.com/hi-fi/music-streamers/qobuz-connect-is-now-available-on-the-latest-cambridge-audio-streaming-products)
* [Qobuz: Connect from third-party apps](https://help.qobuz.com/en/articles/313603-can-qobuz-connect-be-used-via-a-third-party-app)
* [Roon community: is there a Qobuz REST API](https://community.roonlabs.com/t/is-there-a-qobuz-rest-api/183752)
* [Spotify: Feb 2026 migration guide](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide),
  [Dec 2026 changelog](https://developer.spotify.com/documentation/web-api/references/changes/december-2026),
  [developer access update](https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security)
* [TIDAL searchResults API](https://apis.io/apis/tidal/tidal-searchresults-api/)
* [airable: services and platform partners](https://www.airablenow.com/?p=340)
* [Home Assistant `cambridge_audio`](https://home-assistant.io/integrations/cambridge_audio): models, `play_media` types
* [`aiostreammagic`](https://pypi.org/project/aiostreammagic/) 2.13.2: `/stream/radio`, `airable_radio_id`
