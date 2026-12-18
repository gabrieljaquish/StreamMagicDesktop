# StreamSorcerer

**An unofficial desktop and web remote for Cambridge Audio network streamers.**

> StreamSorcerer only works with Cambridge Audio streamers and streaming amplifiers that use
> the StreamMagic platform. It is an independent, free, open-source project and is not
> affiliated with, endorsed by or supported by Cambridge Audio. "Cambridge Audio" and
> "StreamMagic" are trademarks of their owner and are used here only to say which devices
> this app works with.

## What is it?
An unofficial browser and desktop controller for Cambridge Audio Music Streamers and Streaming Amplifiers. 

## Why?
as of 2026, Cambridge only ships StreamMagic for iOS and Android platforms, however many of us work at a computer for a majority of the day.  The goal is to allow control of music streaming to the system from the desktop or the web. While many of the network streaming applications (Spotify, QOBuz, Tidal etc..) allow control in their native apps via various connect systems, the target for this is system control across all supported platforms.

## Scope
StreamSorcerer is a **thin client**. It controls the streamer and talks to the services that
already hold your music: the streamer itself (Cambridge's API and its USB drive), network media
servers (UPnP / DLNA, such as a NAS, Plex or Jellyfin), internet radio directories and, later,
servers like Roon.

* **In scope:** playback control, settings, and searching and browsing those sources live
  through their own APIs.
* **Stored locally:** only your app settings and a cache of what the sources returned, so lists
  show quickly. Nothing is kept that can't be thrown away and fetched again.
* **Out of scope:** anything that needs its own music database or a process that runs all the
  time, such as scanning and tagging a music collection, metadata enrichment, play history or
  multi-room grouping. That is a media server's job (Roon, a UPnP server, or a separate project
  of our own), and StreamSorcerer would connect to it as one more source.

## Supported Systems
This app should support any system that utilizes he StreamMagic Application for control.  However all testing was performed on a CXN100 SE.

**Verified Support**
- CXN100 SE



| Path | What it is |
|---|---|
| [`docs/API-RESEARCH.md`](docs/API-RESEARCH.md) | What we know about the local device API |
| [`openapi/streammagic.yaml`](openapi/streammagic.yaml) | OpenAPI 3.1 (Swagger) description of the local API |
| [`tools/probe.py`](tools/probe.py) | Read-only script that maps the API on your own device |
| [`docs/PLAN.md`](docs/PLAN.md) | Plan for verifying the API and building the app |

## Quick start

```sh
npm install
npm run build
```

**Desktop app (macOS / Windows)** — needs [Rust](https://rustup.rs) once:

```sh
npm run desktop:dev      # run it
npm run desktop:build    # make a .dmg / .msi in apps/desktop/src-tauri/target/release/bundle
```

CI builds a universal macOS `.dmg` and a Windows installer on every push to `main` and on `v*` tags (Actions → artifacts). Pull requests run the fast checks only; add the `build-installers` label to a PR, or use Actions → CI → Run workflow, to build installers for it.
The app is unsigned, so on macOS right-click → Open the first time, and allow Local Network access.

**Browser version** — the relay serves the UI and forwards to the streamer:

```sh
npm run relay                                   # http://127.0.0.1:8787
HOST=0.0.0.0 SMD_DEVICE=10.0.20.12 npm run relay   # serve the whole LAN, pinned to one streamer
docker build -t streammagic-web . && docker run -d --network host -e SMD_DEVICE=10.0.20.12 streammagic-web
```

**No streamer handy?** `npm run mock` starts a fake device on `127.0.0.1:8080`; connect to that.

## Layout

| Path | What it is |
|---|---|
| `packages/smoip-client` | Typed SMOIP client: WebSocket, live subscriptions, reconnect, heartbeat |
| `packages/search` | Global search: network media servers, the streamer's USB drive, internet radio ([design](docs/CROSS-SOURCE-SEARCH.md)) |
| `apps/ui` | React UI shared by the desktop app and the browser version |
| `apps/desktop` | Tauri 2 shell; talks to the streamer from Rust (`tauri-plugin-websocket`) |
| `apps/relay` | Small Node server for the browser version (LAN-only allow-list) |
| `tools/mock-streamer` | Fake device used by tests and for development |

View the spec: paste `openapi/streammagic.yaml` into <https://editor.swagger.io>.

**This is a personal project and is not in any way affiliated with or endorsed by Cambridge Audio.**

## Trademarks and logos

StreamSorcerer shows the official Spotify, TIDAL and Qobuz logos, only to label those inputs on your
streamer, unaltered and in line with each owner's published guidelines. Other inputs use our own
icons. See [docs/BRAND-ASSETS.md](docs/BRAND-ASSETS.md) for where each logo comes from and how it's
used. All trademarks belong to their owners.

## License

StreamSorcerer is free and open source under the [MIT License](LICENSE).
It is provided as is, with no warranty.
