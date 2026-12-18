# StreamMagic local API: research notes

_Status: desk research done 2026-12-18, then verified read-only against our CXN100 SE (API 1.12, service pack v142-b-017) the same day. Writes tested live the same day; see below._

## Summary

Cambridge Audio does not publish an API, but the local one is well understood thanks to
open-source clients. Your hunch is right: the StreamMagic app talks straight to the
streamer over the LAN. There is no cloud hop and no authentication.

* **Protocol:** "SMOIP", a JSON resource tree under `/smoip/...` on **port 80**.
* **Two transports, same paths:**
  * **HTTP GET** `http://<ip>/smoip/zone/state` reads; adding query params writes
    (`/smoip/zone/state?zone=ZONE1&volume_percent=30`). Easiest for testing with curl.
  * **WebSocket** `ws://<ip>/smoip` sends `{"path":"/zone/state","params":{...}}` and gets
    `{"path":..., "type":"response", "result":200, "message":"OK", "params":{"data":{...}}}`.
    Sending `params: {"update":100, "zone":"ZONE1"}` **subscribes**; the device then pushes
    `"type":"update"` messages on every change. This is how the app stays live, and what our
    app should use.
* **Self-describing:** `GET /smoip/<path>/spec` reportedly returns the parameters and
  allowed values that firmware accepts (a Home Assistant maintainer asks users for this
  output when debugging). That should let us map the device's full surface without guessing.
* **Why mDNS matters:** the app finds the streamer via mDNS/Zeroconf, which is why it
  works across VLANs only when an mDNS reflector is on. Control itself is plain unicast
  HTTP/WS to the device IP, so our app can skip discovery and take an IP or hostname.

## Known resources

| Resource | Read | Write params |
|---|---|---|
| `/system/info` | name, model, udn, unit_id, api version | `name` |
| `/system/sources` | list of inputs (id, name, ...) | — |
| `/system/power` | power | `power=ON\|NETWORK`, `standby_mode`, `auto_power_down` |
| `/system/display` | brightness | `brightness=bright\|dim\|off` |
| `/system/update` | update available / updating | `early_update`, `action=CHECK` |
| `/zone/state` | source, power, volume, mute, pre-amp, cbus | `source`, `volume_percent`, `volume_step_change`, `mute`, `pre_amp_mode`, `cbus` |
| `/zone/play_state` | play state + track metadata, codec, sample rate | — |
| `/zone/play_state/position` | position (s) | — |
| `/zone/now_playing` | which transport controls are allowed now | — |
| `/zone/play_control` | — | `action=play\|pause\|toggle\|stop`, `skip_track=±1`, `position`, `mode_shuffle`, `mode_repeat` |
| `/zone/audio` | user EQ (7 band), tilt EQ, balance, volume limit, filter | `user_eq`, `user_eq_bands`, `tilt_eq`, `tilt_intensity`, `balance`, `volume_limit_percent` |
| `/zone/audio/output` | output list | `id` |
| `/presets/list` | up to 99 presets | — |
| `/zone/recall_preset` | — | `preset` |
| `/stream/radio` | — | `name` + `url` or `airable_radio_id` |

Error codes seen: `112` invalid value, `114` control not available for this source.

Volume note: setting volume needs **Pre-Amp mode** on (or Control Bus to a Cambridge amp,
which only supports step up/down). Power-on over the network needs **Network standby**,
not Eco.

## What the CXN100 SE probe added (2026-12-18)

* All 12 known read resources answer over HTTP GET. The body is `{"zone":"ZONE1","data":{...}}`
  (`zone` only on zone resources); over WebSocket that object is the `params`.
* `/spec` exists for system/info, system/power, system/display, zone/state, zone/audio,
  zone/play_control and presets. Highlights: `power` accepts `ON, ECO_MODE, NETWORK, default,
  toggle`; `auto_power_down` 0 to 7200 s; `volume_db` is read-only, -95 to 0; 14 source ids
  (IR, USB_AUDIO, SPDIF_COAX, SPDIF_TOSLINK, MEDIA_PLAYER, AIRPLAY, SPOTIFY, HDMI1,
  BLUETOOTH, CAST, ROON, TIDAL, QPLAY, QOBUZ); user EQ has 7 bands and 8 filter types.
* In standby, `zone/state.source` is `IDLE`, `power` false, and `now_playing` carries a
  prompt (`"Standby"`) plus `listening_on`. `pre_amp_state` is the string `"on"`, not a bool.
* New read endpoints: `system/network` (IP config), `system/upnp` (UPnP description URL on
  port 8050), `system/services` (Qobuz, TIDAL, Amazon, Deezer), `queue/list`.
* The built-in admin page (`http://<ip>/`) uses only the WebSocket. It also references
  `presets/delete`, `presets/rename`, `queue/add`, `system/sources/<ID>`,
  `system/network/wireless` (scan), `system/restart` and `system/factory_reset`
  (both take `perform:true`; the probe deliberately never touches them).
* A subscribe is answered immediately with the current state, then `update` pushes follow.
* mDNS: there's no StreamMagic service type. The unit advertises `<name>._http._tcp` on
  port 80 plus AirPlay (7000), Spotify Connect and Google Cast (8009).
  Discovery = browse `_http._tcp`, then confirm with `GET /smoip/system/info`.

## Live control test and endpoint hunt (2026-12-18)

* Every app control worked against the real unit over WebSocket (display, mute, volume,
  power, source, EQ presets and bands, balance); replies in 15 to 50 ms carrying full state.
  All settings were restored afterwards and read back identical.
* The WebSocket **requires an `Origin` header**. Setting the volume **unmutes**.
* The position push can be a bogus counter (124609 s on a 128 s track); the client ignores it.
* ~4,000 parameterless GETs found these extra resources: `system/network/state`,
  `system/network/wireless`, `system/sleep_timer`, `system/zones`, `queue/info`,
  `zone/messages` (empty), and per-source settings for AIRPLAY, CAST, ROON, USB_AUDIO.
  Everything is in the spec (v0.3, 33 paths).
* WebSocket error codes: 2 parse error, 12 missing path, 13 unknown path, 112 invalid value,
  114 not available.
* Prompts come from `zone/now_playing` (`state: PROMPT` + `prompt`, or `NO_SIGNAL` + `display`).
  Seen: STANDBY, SPOTIFY_READY_TO_PLAY, QOBUZ_SELECT_DEVICE. No endpoint lists them all.
* Other services on the unit: UPnP MediaRenderer on 8050 (AVTransport, RenderingControl,
  ContentDirectory, ConnectionManager, QPlay), AirPlay 7000, Cast 8008/8009/8443, and a
  silent TCP 10001. No LED/IR/lights settings exist.
* Security: no auth anywhere, and QPlay exposes `SetNetwork`. Keep the unit on an IoT VLAN.

## Gaps (what the official app does that we haven't mapped yet)

Media-library browsing (UPnP servers), streaming-service browsing (TIDAL, Qobuz), saving
presets, sleep-timer writes, the per-source list writes (rename, hide, tv_optimised), and the
parameters of `queue/add` and `presets/rename`.
Next step for those: capture the StreamMagic app's WebSocket traffic while using each feature.

## Sources

* [`aiostreammagic`](https://pypi.org/project/aiostreammagic/) 2.13.2 (MIT): the reference
  client; endpoints, params and models in this repo come mainly from its source.
* [Home Assistant `cambridge_audio` integration](https://home-assistant.io/integrations/cambridge_audio):
  supported models (incl. CXN100), Pre-Amp and standby caveats.
* [HA issue #177658](https://github.com/home-assistant/core/issues/177658): error envelope,
  code 112, `/spec` introspection, Gen 1 vs Gen 4 differences.
* [HA community thread](https://community.home-assistant.io/t/cambridge-audio-cxn-and-cxa-media-player/175992):
  HTTP GET form with query params, code 114.
* [oppen/control](https://git.merveilles.town/oppen/control): `stream/radio`,
  `volume_percent_change` via HTTP GET.
