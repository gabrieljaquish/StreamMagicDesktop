# Search probe of 10.0.20.12 (CXN100 SE), 2026-12-18

Read-only: device/SCPD fetches, ContentDirectory GetSearchCapabilities / GetSortCapabilities /
GetSystemUpdateID / Browse, ConnectionManager GetProtocolInfo, one SSDP M-SEARCH, and
parameterless SMOIP GETs. No AVTransport, RenderingControl or SMOIP write was sent.
Script: `tools/search_probe.py`. Probe host: 10.0.10.238 (a different VLAN from the streamer).

## Streamer UPnP (port 8050)
Description: `http://10.0.20.12:8050/be914bb8-5fb9-4949-afa1-e8c5d3aa77e7/description.xml`
(friendlyName `Hi-Fi`, modelNumber 4012, DLNA `DMR-1.50` and `M-DMP-1.50`).

| Service | Actions |
|---|---|
| ContentDirectory:1 | GetSearchCapabilities, GetSortCapabilities, GetSystemUpdateID, Browse (no Search) |
| AVTransport:1 | SetAVTransportURI, SetNextAVTransportURI, Get*Info, Play/Pause/Stop/Seek/Next/Previous, SetPlayMode, ... |
| RenderingControl:1 | Get/SetVolume, Get/SetVolumeDB, Get/SetMute, Get/SetLoudness, ListPresets, SelectPreset |
| ConnectionManager:1 | GetProtocolInfo, GetCurrentConnectionIDs, GetCurrentConnectionInfo |
| QPlay:2 (Tencent) | SetNetwork, QPlayAuth, Insert/RemoveTracks, Get/SetTracksInfo, ... |

**The streamer's ContentDirectory is an empty stub.** SearchCaps `""`, SortCaps `""`,
SystemUpdateID `0`, `Browse(ObjectID=0, BrowseDirectChildren)` returns 0 items
(`TotalMatches 0`). The streamer does not re-publish any library or service content over UPnP,
so nothing could be browsed one level deeper and no Search was possible.

`GetProtocolInfo` Sink lists 40 entries: flac, wav/wave, aiff, dsf/dff, mp3 (`audio/mpeg`),
aac/m4a/mp4, ogg/vorbis, wma, L16 44.1/48 kHz, plus `audio/*`. So the renderer accepts any
normal library format via `SetAVTransportURI` (not tested: AVTransport is out of scope).

## LAN media servers (SSDP)
M-SEARCH for `urn:schemas-upnp-org:device:MediaServer:1` (3 s) and a follow-up `ssdp:all` (3 s)
got **no replies at all**, not even from the streamer, which is a UPnP device. Multicast is not
crossing from 10.0.10.0/24 to 10.0.20.0/24 (and macOS may filter replies too). So: **LAN media
servers are unknown, not absent.** No server descriptions, search capabilities or sample results
could be captured. To fill this in, rerun `python3 tools/search_probe.py 10.0.20.12` from a
machine on the streamer's VLAN, or tell us the server's address.

Expected result shape from a real server (standard ContentDirectory, for the design only):
`<item id parentID><dc:title/><upnp:artist/><upnp:album/><upnp:class>object.item.audioItem.musicTrack</upnp:class><upnp:albumArtURI/><res protocolInfo="http-get:*:audio/flac:*" duration size bitsPerSample sampleFrequency nrAudioChannels>http://nas:port/...flac</res></item>`.

## SMOIP (parameterless GETs)
| Path | Result |
|---|---|
| `/system/sources` | 200; includes `MEDIA_PLAYER` "Media Library" (`stream.media`, `ui_selectable:false`), `TIDAL`, `QOBUZ`, `SPOTIFY`, `ROON`, `CAST`, `AIRPLAY`, ... |
| `/system/services` | 200; qobuz and tidal `supported, app_visible:true, version 2`; amazon and deezer `supported, app_visible:false` |
| `/system/upnp` | 200; one device, the streamer's own description URL above |
| `/presets/list` | 200; empty, `presettable:false` |
| `/queue/list`, `/queue/info` | 200; empty (`total 0`) |
| `/zone/play_state` | 200; source CAST, "Casting Qobuz 3.0.7", Bill Evans Trio, *Portrait In Jazz*, art from static.qobuz.com |

40 search/browse guesses all returned **404**: `search`, `browse`, `media/search`, `library/*`,
`upnp/*`, `system/upnp/servers`, `stream/browse`, `stream/search`, `services/search`,
`tidal[/search]`, `qobuz[/search]`, `airable`, `zone/browse`, `zone/search`, `favourites`,
`recents`, `history`, and `/spec` of `queue/add`, `queue/list`, `queue/play`, `system/services`.
The web admin JS only has a pass-through `queueAdd(obj)` and never calls it, so `queue/add`'s
parameters are still unknown.

## What this means
1. Local-library search cannot go through the streamer. The app must find UPnP servers itself
   and send ContentDirectory `Search` to each (falling back to `Browse` when SearchCaps is empty).
2. There is no SMOIP search or browse endpoint reachable by GET. If the StreamMagic app searches
   TIDAL/Qobuz through the streamer, it uses WebSocket-only paths we haven't seen; otherwise it
   calls the services directly. Only a capture of the app's WebSocket traffic settles this.
3. How to *play* a TIDAL/Qobuz result on the streamer is unknown (`queue/add` params). Same capture.
