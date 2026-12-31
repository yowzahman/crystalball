# Crystal Ball 2027

Multi-year Predictions Pool, Entry Portal, Live Projected Leaderboard, and Automated Daily Oracle on Cloudflare Workers & D1.

## Architecture & File Map

- `src/index.ts` — Cloudflare Worker REST API (`/api/*`), entry privacy enforcement, Deathpool-style auto-save & dropdown resume, PBKDF2/HMAC auth, and daily scheduled cron handler.
- `src/scoring.ts` — Pure scoring engine: Confidence Point Pool (`[1, 2, 3, 4, 5, 7, 10, 12, 15, 20]`, 79 pts max, resolved & Polymarket/Kalshi EV), Fixed 15/10/5 Podium for Numeric/Date, Bullseye bonus (+5), and per-question distribution analytics.
- `src/validation.ts` — Server-side validation for auto-saved drafts and complete submissions (computes `isComplete` automatically).
- `src/oracle.ts` — Automated live data oracle (CoinGecko/Coinbase BTC & Gold, Banco de la República TRM / open.er-api USD/COP, USGS M7.0+ earthquakes, Launch Library 2 SpaceX & Artemis III, Polymarket Gamma API, Kalshi Trade API v2) with per-question fault isolation and event logging.
- `public/index.html` — Sunlit Sky & Gold bright daylight app shell, live ticker marquee, accessible tabs, and native modal dialog.
- `public/styles.css` — Responsive design system, dropdown resume bar, auto-save banner, number-line distribution graph styles, stacked container-query leaderboard table, and accessible form controls.
- `public/app.js` — Client-side SPA views (Entry Portal with auto-save & dropdown resume, Leaderboard, Questions & Odds, Player Picks with numerical distribution graphs & odds bars, Live Oracle Feed, Rules, and Commissioner Admin Panel).
- `migrations/0001_init.sql` — D1 schema (`season_settings`, `questions`, `entries`, `oracle_events`, `oracle_runs`).
- `migrations/0002_seed_2027.sql` — 2027 season settings (Jan 7, 2027 11:59:59 PM COT deadline, `locks_per_player = 0`) and expat-tailored 20-question slate.
- `migrations/0003_update_2027_slate_and_scoring.sql` — Idempotent migration updating existing 2027 D1 databases to the new slate and scoring scheme.
- `migrations/0004_update_q7_q16.sql` — Idempotent migration updating Q7 (*The Thomas Crown Affair* Metacritic) and Q16 (*Will Cuba's Regime Fall in 2027?*, live Polymarket).
- `migrations/0005_update_q3_link.sql` — Idempotent migration pointing Q3's source link directly to Google Finance's live USD/COP quote page (Oracle still fetches official TRM).
- `tests/scoring.test.ts` — Scoring engine unit tests.
- `tests/validation.test.ts` — Entry and auto-save draft validation tests.
- `tests/oracle.test.ts` — External market/feed parser unit tests (including TRM, OpenER, Polymarket `matchHint`, and catch-all buckets).
- `wrangler.jsonc` — Worker configuration, custom domain `crystalball.yowzahdesign.com`, `DB` (D1 `crystalball-db`), `ASSETS`, daily cron (`0 7 * * *` = 2:00 AM `America/Bogota`), and observability logs/traces.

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
