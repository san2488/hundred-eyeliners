# hundred-eyeliners

A lightweight, zero-dependency, **read-only** live queue viewer for Costco Optical Waitwhile location pages (defaulting to Tukwila #6, Kirkland #8, Redmond #1225, and Lynnwood #1190).

It fetches Waitwhile's public location HTML via a plain `GET` request, parses the embedded Next.js App Router RSC payload (`self.__next_f.push`), and renders a clean dashboard. No API key, no headless browser, and no waitlist/form actions.

![hundred-eyeliners live queue view](docs/screenshot.jpg)

## Architecture

```mermaid
flowchart LR
    subgraph Client["User's Browser"]
        UI["Web UI\n(index.html, styles.css, app.js)"]
        LS[("localStorage\nSaved stores &\nauto-update toggle")]
        UI <--> LS
    end

    subgraph CF["Cloudflare Edge (Workers + Static Assets)"]
        Assets["Static Assets\n(public/*)"]
        Worker["Worker\n(worker.mjs)\nGET /api/queues, /api/health"]
        Cache[("Edge Cache\ncaches.default\n60s TTL per store")]
        Parser["Shared RSC Parser\n(parser.mjs)"]
    end

    subgraph Local["Local Dev (optional)"]
        NodeSrv["Node HTTP Server\n(server.mjs)"]
    end

    Waitwhile["Waitwhile Location Pages\nGET /locations/{shortName}\n(Next.js SSR HTML)"]

    UI -- "GET /" --> Assets
    UI -- "GET /api/queues?locations=...\n(3 min open / 20 min closed)" --> Worker
    Worker <--> Cache
    Worker --> Parser
    Parser -- "Plain read-only HTTP GET\n(no cookies / no forms)" --> Waitwhile
    Waitwhile -- "HTML + self.__next_f.push\nRSC payload (~145 KB)" --> Parser
    NodeSrv -. "reuses parser.mjs\n& public/" .-> Parser
```

1. **Static UI** (`public/*`) is served directly from Cloudflare's edge via the `ASSETS` binding.
2. **Browser polling** calls `GET /api/queues?locations=...` every **3 min** when any tracked store is open, and backs off to **20 min** when all tracked stores are closed.
3. **Edge caching** (`caches.default`) caches each store's parsed snapshot for **60 seconds** per Cloudflare edge location, avoiding CORS issues and keeping Waitwhile requests minimal across tabs/visitors.
4. **RSC parsing** (`parser.mjs`) decodes Waitwhile's embedded Next.js SSR payload (`self.__next_f.push`) and maps service IDs dynamically via `servicesById`.

## Run Locally

Requires Node.js 20+.

```bash
npm start
```

Then open [http://127.0.0.1:3456](http://127.0.0.1:3456).

Optional environment variables (see `.env.example`):

- `PORT` (default `3456`)
- `HOST` (default `127.0.0.1`)

## Test

```bash
npm test
```

## Deploy to Cloudflare Workers (Free)

Uses **Cloudflare Workers + Static Assets** (`worker.mjs` + `wrangler.jsonc`), with a 60-second edge cache per store so multiple tabs don't repeatedly hit Waitwhile.

1. Create a free Cloudflare account at [dash.cloudflare.com](https://dash.cloudflare.com) (no credit card required for the Workers free tier).
2. Log in from this folder (opens your browser once):
   ```bash
   npx wrangler login
   ```
3. Deploy:
   ```bash
   npm run cf:deploy
   ```
   Wrangler will print your live `https://costco-optical-wait.<your-subdomain>.workers.dev` URL.

*(Optional: run `npm run cf:dev` to test the Worker locally before deploying.)*

## Features

- **Multiple locations:** Quick-toggle presets for 10 verified Seattle / Puget Sound Costco Optical stores, plus **+ Other store** to paste any Waitwhile `shortName` or URL. Saved locally in `localStorage`.
- **Dynamic service mapping:** Maps `numWaitingByService` IDs dynamically using `servicesById` (with fallbacks for `costcoopt-00006`), highlighting **Buy Eyeglasses** and **Buy Contact Lenses** plus a compact **Other lines** pill strip.
- **Status & counts:** Prominent Open / Closed badge (including Force Closed / Waitlist Closed indicators), total waiting vs. being helped, and Pacific Time (`America/Los_Angeles`) timestamps.
- **Honest wait times:** Never fabricates wait minutes when Waitwhile hides `estWaitDuration` (`show: false`).
- **Adaptive auto-update:** Refreshes every 3 minutes when open and automatically backs off to 20 minutes when all selected stores are closed.
- **Resilient & read-only:** Only performs HTTP `GET` requests, handles missing/renamed fields with inline warnings, and surfaces fetch/parse errors clearly.

## Verified Seattle / Puget Sound Slugs

Waitwhile uses `costcoopt-{5-digit warehouse number}`:

| Warehouse | # | Waitwhile `shortName` |
| --- | ---: | --- |
| Seattle (SODO) | 1 | `costcoopt-00001` |
| Tukwila | 6 | `costcoopt-00006` |
| Kirkland | 8 | `costcoopt-00008` |
| Aurora Village / Shoreline | 106 | `costcoopt-00106` |
| Issaquah | 110 | `costcoopt-00110` |
| Everett | 114 | `costcoopt-00114` |
| Woodinville | 747 | `costcoopt-00747` |
| Covington | 1029 | `costcoopt-01029` |
| Lynnwood | 1190 | `costcoopt-01190` |
| Redmond | 1225 | `costcoopt-01225` |

Business Centers (`costcoopt-00115` Lynnwood, `costcoopt-00767` Fife) returned HTTP 404 (no Optical waitlist).
