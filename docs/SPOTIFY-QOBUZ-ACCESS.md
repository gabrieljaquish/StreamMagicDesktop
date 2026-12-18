# What Spotify and Qobuz in global search would take

_Research, 2026-12-18. Follows [CROSS-SOURCE-SEARCH.md](CROSS-SOURCE-SEARCH.md); nothing here is built._

## Summary

| | Spotify | Qobuz |
|---|---|---|
| Search | Public Web API, works today | No public API; keys only for approved partners |
| Play on the streamer | Spotify Connect through the Web API | Unknown: needs a capture of the StreamMagic app |
| Account needs | Spotify **Premium** for every user | A Qobuz subscription, signed in on the streamer (as today) |
| Developer access | Free; each user registers their own Spotify app | Email Qobuz and hope; individuals have been turned down |
| Effort once unblocked | ~3–4 days | ~1 week, if the capture shows a usable route |
| Recommendation | **Do it** (opt-in, behind "Bring your own Client ID") | **Capture first**, email Qobuz in parallel; else "Open in Qobuz" only |

## Spotify

**How it would work**

1. Settings → Search sources → Spotify: "Sign in to Spotify". The user pastes a **Client ID**
   from their own Spotify developer app (see below), then signs in through the browser
   (OAuth 2 Authorization Code with PKCE, no client secret, loopback redirect
   `http://127.0.0.1:<port>/callback`). Tokens go in the macOS Keychain / Windows Credential
   Manager; the web app keeps them in the relay's data folder.
2. Search: `GET /v1/search?type=artist,album,track,playlist&best_match=true`. Personal-tier
   apps get at most 10 results per type per call
   ([Feb 2026 guide](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide),
   [Dec 2026 changelog](https://developer.spotify.com/documentation/web-api/references/changes/december-2026)),
   which is plenty for suggestions. Debounce and cache per prefix to stay inside the quota.
3. Play: `GET /me/player/devices`, pick the device named like the streamer
   (`/smoip/system/info` name, "Hi-Fi"), `PUT /me/player/play?device_id=…` with
   `context_uri` (album, playlist, artist) or `uris` (song). The streamer switches to its
   Spotify source on its own. Player endpoints are still available in the Personal tier.
4. Search results show up with the source badge "Spotify" and Spotify artwork.

**What it requires from each user**

* **Spotify Premium.** Playback control needs it, and Personal-tier apps require the app
  owner to have Premium ([access tiers](https://developer.spotify.com/business/documentation/web-api/concepts/access-tiers),
  [Feb 2026 update](https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security)).
* **Their own Spotify developer app (Client ID).** A Personal-tier app serves the owner plus
  up to 5 added users, quota is per developer account (up to 25 Client IDs share it since
  July 2026, [quota update](https://developer.spotify.com/blog/2026-07-23-web-api-quota-updates)).
  One shared StreamSorcerer Client ID would stop working after 5 people. Setup is about two
  minutes: developer.spotify.com → Create app → add the redirect URI → copy the Client ID.
  StreamSorcerer shows these steps in Settings.
* The streamer must appear in their Spotify devices list. It does once it has been used as
  a Spotify Connect speaker from that account; if missing, we say "Play something on Hi-Fi
  from the Spotify app once".

**What it would take from us:** OAuth + token refresh (desktop: Rust loopback listener;
web: relay callback route), a `SpotifySearchProvider`, a play route, Settings UI and help
text. About 3–4 days. No cost.

**Business tier** (one shared Client ID for everyone) needs a registered business,
business verification and integration approval. Not realistic for a free personal project.

**Risks:** Spotify has tightened developer access twice in 2026; endpoints could shrink
again. Keep Spotify optional and fail soft.

## Qobuz

**Search access**

* Qobuz has no public developer program. Documentation and keys (`app_id` + secret) go only
  to approved partners, by email request, reviewed as a partnership application
  ([MusicAPI write-up](https://musicapi.com/blog/qobuz-app-id-and-secret)); individual
  developers have been told "We are not able to provide API credentials to individual
  users" ([Roon community](https://community.roonlabs.com/t/is-there-a-qobuz-rest-api/183752)).
  Audio/stream endpoints need a separate agreement.
* Open-source tools scrape the `app_id` from Qobuz's web player. That breaks Qobuz's terms
  and we should **not** ship it.
* Third-party aggregators (e.g. MusicAPI) hold Qobuz credentials and resell library access.
  Paid, aimed at library transfer, and adds a cloud dependency: not a fit.
* airable (which Cambridge's platform most likely uses for built-in TIDAL/Qobuz) is a B2B
  service for hardware makers under NDA and certification. Not available to us.

**Playback on the streamer**

* Qobuz Connect can only be driven from Qobuz's own apps
  ([Qobuz help](https://help.qobuz.com/en/articles/313603-can-qobuz-connect-be-used-via-a-third-party-app)).
* The StreamMagic app still plays Qobuz "directly" (built in, signed in on the streamer)
  ([Cambridge 4.2.0 notes](https://www.cambridgeaudio.com/usa/en/blog/streammagic-update-420-qobuz-connect)).
  It must send the streamer some SMOIP command naming a Qobuz album/track. We have never
  seen it: `queue/add` exists but its parameters are unknown.

**The capture that settles it.** StreamMagic for iPhone runs on Apple Silicon Macs
("Designed for iPad", [App Store](https://apps.apple.com/us/app/streammagic-by-cambridge-audio/id1466770276)),
so Gabe's Mac can record it without touching the phone:

1. Install StreamMagic on the Mac from the App Store, open it, pick Hi-Fi.
2. Start a capture limited to the streamer plus DNS:
   `sudo tcpdump -i en0 -w streammagic.pcap 'host 10.0.20.12 or port 53'`
3. In StreamMagic: search "Bill Evans", open a Qobuz album, play it, add a track to the
   queue, then do the same for TIDAL and the USB drive. Stop the capture.
4. Read the SMOIP WebSocket messages (plain `ws://`, readable in Wireshark) and the DNS
   names the app looked up.

This answers: (a) the play/queue command and its parameters for Qobuz and TIDAL items;
(b) whether search goes **through the streamer** (then we can call it too, with the
streamer's own Qobuz login and no key of ours) or straight from the app to a cloud service
(DNS shows which). It changes nothing on the streamer beyond what Gabe plays himself.

**Outcomes**

* Search goes through the streamer: Qobuz search and play both possible. ~1 week.
* Only the play command is visible: we could play Qobuz items if we had IDs, but still
  can't search without a key. Email Qobuz (api@qobuz.com) as an open-source project; until
  then, no Qobuz in global search.
* Neither: offer "Open in Qobuz" only (deep link to the Qobuz app, where Qobuz Connect
  can send it to Hi-Fi).

The same capture also answers TIDAL playback, whose search API is public.
