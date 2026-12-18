# StreamMagicDesktop

An unofficial desktop / browser controller for Cambridge Audio StreamMagic streamers
(built and tested against a **CXN100 SE**). Cambridge only ships StreamMagic for iOS and
Android; this project fills the gap for Mac, Windows and the web.

| Path | What it is |
|---|---|
| [`docs/API-RESEARCH.md`](docs/API-RESEARCH.md) | What we know about the local API and where it came from |
| [`openapi/streammagic.yaml`](openapi/streammagic.yaml) | OpenAPI 3.1 (Swagger) description of the local API |
| [`tools/probe.py`](tools/probe.py) | Read-only script that maps the API on your own device |
| [`docs/PLAN.md`](docs/PLAN.md) | Plan for verifying the API and building the app |

View the spec: paste `openapi/streammagic.yaml` into <https://editor.swagger.io>.

Not affiliated with or endorsed by Cambridge Audio.
