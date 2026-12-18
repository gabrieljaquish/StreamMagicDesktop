# Media browser (Library tab)

Browse and play music on the streamer's USB drive and on network media servers (UPnP / DLNA:
a NAS, Plex, Jellyfin, MinimServer, Asset...). Status: first version, Dec 2026.

## What it does

* **All music (default):** every library in one pane. The same album on two libraries is shown
  once ("On Living Room NAS, also on USB on the streamer"); the copy with cover art is played.
  Folders in All starts with one row per library.
* **Libraries:** "USB on the streamer" (the streamer's own ContentDirectory on port 8050) plus
  every media server added in Settings > Media servers, whether or not it is in global search.
  Pick one to see only that library.
* **Views:** Albums (grid), Artists, Songs, and Folders (the server's own tree, with a
  breadcrumb). Albums, Artists and Songs have a filter box.
* **Album page:** tracks in order, total time, quality when every track shares it, Play.
* **Artist page:** their albums and songs, Play all.
* **Playing:** clicking a song plays it and queues the rest of the list it is in (album, folder,
  filtered songs), through the streamer's UPnP player, like global search does.

## How it works

Everything comes from the sources' own APIs (UPnP ContentDirectory on the server or the
streamer). StreamSorcerer keeps no library of its own: what it reads is held in memory as a
cache so lists are quick, is dropped when the app closes, and is re-read when the server says
its library changed. Only your settings (which servers, last view) are saved. See the
README's Scope section.

* The Albums, Artists and Songs views come from the same index global search uses
  (`UpnpSearchProvider.catalog()`): one Browse walk of the server, refreshed when its
  `SystemUpdateID` changes (a replugged USB drive is picked up within seconds).
* The CXN100 SE lists a USB drive as one folder of files, with no album or artist folders, so
  albums and artists are built from track tags. Servers that have album folders keep them.
* Folders browse live (`browseFolder(id)`), one level at a time.

## Not yet

* Album art for USB tracks: the streamer's ContentDirectory gave none in the Dec 2026 probe.
* Sorting options, a "recently added" view, genres, and a visible play queue.
* Very large libraries (over 20,000 objects) are only partly indexed; Folders still shows all.
