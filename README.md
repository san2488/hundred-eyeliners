# Costco Optical Live Queue

A lightweight, zero-dependency, **read-only** live queue viewer for Costco Optical Waitwhile location pages (defaulting to Tukwila #6, Kirkland #8, Redmond #1225, and Lynnwood #1190).

It fetches Waitwhile's public location HTML via a plain `GET` request, parses the embedded Next.js App Router RSC payload (`self.__next_f.push`), and renders a clean local dashboard. No API key, no headless browser, and no waitlist/form actions.

## Run

Requires Node.js 20+.

```bash
npm start
```

Then open [http://127.0.0.1:3456](http://127.0.0.1:3456).

Optional environment variables:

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

- **Multiple locations:** Paste one or more Waitwhile `shortName`s (e.g., `costcoopt-00006`) or full `https://waitwhile.com/locations/...` URLs. Saved locally in `localStorage`.
- **Dynamic service mapping:** Maps `numWaitingByService` IDs dynamically using `servicesById` (with fallbacks for `costcoopt-00006`), highlighting **Buy Eyeglasses** and **Buy Contact Lenses** plus a compact breakdown of all other services.
- **Status & counts:** Prominent Open / Closed badge (including Force Closed / Waitlist Closed indicators), total waiting vs. currently serving, and `lastActive` / `countersUpdated` timestamps in `America/Los_Angeles`.
- **Honest wait times:** Displays `"Not published"` when `estWaitDuration` is hidden (`show: false`) or no numeric wait minutes are exposed in SSR.
- **Adaptive polling:** Auto-refreshes every 2–5 minutes (default 3 min) when open, and backs off to 15–30 minutes (default 20 min) when all tracked locations are closed.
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
