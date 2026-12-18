#Cambridge Audio Stream Magic Desktop App

## What is it?
An unofficial browser and desktop controller for Cambridge Audio Music Streamers and Streaming Amplifiers. 

## Why?
as of 2026, Cambridge only ships StreamMagic for iOS and Android platforms, however many of us work at a computer for a majority of the day.  The goal is to allow control of music streaming to the system from the desktop or the web. While many of the network streaming applications (Spotify, QOBuz, Tidal etc..) allow control in their native apps via various connect systems, the target for this is system control across all supported platforms.

## Supported Systems
This app should support any system that utilizes he StreamMagic Application for control.  However all testing was performed on a CXN100 SE.

**Verified Support**
- CXN100 SE

| Path | What it is |
|---|---|
| [`docs/API-RESEARCH.md`](docs/API-RESEARCH.md) | What we know about the local API and where it came from |
| [`openapi/streammagic.yaml`](openapi/streammagic.yaml) | OpenAPI 3.1 (Swagger) description of the local API |
| [`tools/probe.py`](tools/probe.py) | Read-only script that maps the API on your own device |
| [`docs/PLAN.md`](docs/PLAN.md) | Plan for verifying the API and building the app |

View the spec: paste `openapi/streammagic.yaml` into <https://editor.swagger.io>.

**This is a personal project and is not in any way affiliated with or endorsed by Cambridge Audio.**
