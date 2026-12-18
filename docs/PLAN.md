# Plan

## Phase 1: Desk research ✅
Done. See [API-RESEARCH.md](API-RESEARCH.md) and [`openapi/streammagic.yaml`](../openapi/streammagic.yaml).
`aiostreammagic` is used as a **reference only**; nothing here depends on it.

## Phase 2: Verify on our CXN100 SE ✅ (reads); writes next
1. Find the streamer's IP (StreamMagic app → Settings, or the router).
2. Quick sanity check: `curl http://<ip>/smoip/system/info`
3. Run the read-only probe: `python3 tools/probe.py <ip>`. It only sends GETs with no
   parameters, so nothing on the device changes. It also scrapes the built-in web admin
   page's JavaScript for any `/smoip/...` paths we don't know about yet.
4. Share the `captures/<timestamp>/` folder. I update the spec from real responses and
   flip `x-verification` to `verified` path by path.
5. Only if gaps remain (library browsing, queue, streaming-service browsing): capture the
   app's traffic. Because it's plain `ws://` on the LAN, Wireshark on a Mac that can see
   the phone's traffic (or the router's packet capture) shows every message in clear text.
   Decompiling the Android APK is a last resort.

## Phase 3: Build the controller (MVP built on `feat/controller-mvp`)
Recommended shape: **one TypeScript codebase, two shells.**

* `packages/client`: small typed SMOIP client (WebSocket, subscriptions, auto-reconnect),
  generated types from the OpenAPI spec. Our own code, no third-party SMOIP library.
* `apps/desktop`: **Tauri** app for macOS and Windows (small native binary, menu-bar mini
  player, media-key support). A native shell sidesteps the browser limits below.
* `apps/web` (optional): the same UI served by a tiny local server that relays to the
  streamer, so any browser on the LAN (or a home server / Docker) can use it.

Why not a pure web page talking to the streamer directly: the device sends no CORS
headers for HTTP, a page served over HTTPS can't open `ws://`, and the device may check
the WebSocket `Origin`. A native shell or a local relay avoids all three.

MVP features: connect by IP/hostname (mDNS discovery later), now playing with art,
transport controls, volume/mute, source select, presets, live updates via subscription.
Then: EQ and audio settings, display/standby settings, radio by URL, library browsing
once Phase 2 maps it.

## Platform priority
1. macOS (desktop app, menu bar, Now Playing / media keys)
2. Web app (relay + browser UI)
3. Windows (desktop app)
4. Basic Linux distro support (desktop app / relay)
5. Other systems (Chromebook etc., via the web app)

## Future: cross-source search
Research and design for one search box across local media, Spotify, TIDAL, Qobuz and radio:
[CROSS-SOURCE-SEARCH.md](CROSS-SOURCE-SEARCH.md). PoC scope: local media + Spotify.
