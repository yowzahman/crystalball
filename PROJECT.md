# Crystal Ball 2027

Multi-year Predictions Pool, Entry Portal, Live Projected Leaderboard, and Automated Daily Oracle on Cloudflare Workers & D1.

## Architecture & File Map

- `src/index.ts` — Cloudflare Worker REST API (`/api/*`), entry privacy enforcement, PBKDF2/HMAC auth, and daily scheduled cron handler.
- `src/scoring.ts` — Pure scoring engine: 1–K Confidence Pool (resolved & Polymarket/Kalshi EV), Fixed 15/10/5 Podium for Numeric/Date, Bullseye bonus (+5), 3× Double-Down locks (2×), and per-question distribution analytics.
- `src/validation.ts` — Server-side validation for final submissions and partial drafts.
- `src/oracle.ts` — Automated live data oracle (CoinGecko BTC/Gold, USGS M7.0+ earthquakes, Launch Library 2 SpaceX & Artemis III, Polymarket Gamma API, Kalshi Trade API v2) with per-question fault isolation and event logging.
- `public/index.html` — Midnight Gold & Indigo app shell, live ticker marquee, accessible tabs, and native modal dialog.
- `public/styles.css` — Responsive design system, number-line distribution plot styles, stacked container-query leaderboard table, and accessible form controls.
- `public/app.js` — Client-side SPA views (Entry Portal, Leaderboard, Questions & Odds, Player Picks, Live Oracle Feed, Rules, and Commissioner Admin Panel).
- `migrations/0001_init.sql` — D1 schema (`season_settings`, `questions`, `entries`, `oracle_events`, `oracle_runs`).
- `migrations/0002_seed_2027.sql` — 2027 season settings (Jan 7, 2027 11:59:59 PM COT deadline) and 20 starter questions.
- `tests/scoring.test.ts` — Scoring engine unit tests.
- `tests/validation.test.ts` — Entry and draft validation tests.
- `tests/oracle.test.ts` — External market/feed parser unit tests.
- `wrangler.jsonc` — Worker configuration, `DB` (D1 `crystalball-db`), `ASSETS`, daily cron (`0 7 * * *` = 2:00 AM `America/Bogota`), and observability logs/traces.

## Commands

```bash
npm install
npm test
npx tsc --noEmit
npm run types
npm run db:migrate:local
npm run db:migrate:remote
npm run dev
npm run deploy
```
