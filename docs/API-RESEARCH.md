# StreamMagic local API: research notes

_Status: desk research done 2026-12-18. Not yet verified against our CXN100 SE._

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

## Gaps (what the official app does that we haven't mapped yet)

Library / queue browsing (UPnP media servers, USB), streaming-service browsing (Tidal,
Qobuz), saving presets, source renaming, network settings, multi-room grouping. These are
what `tools/probe.py` and, if needed, a capture of the app's WebSocket traffic will fill in.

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
