# Crystal Ball 2027

A multi-year predictions pool hosted on Cloudflare Workers + D1 (`https://crystalball.yowzahdesign.com`) with a live projected leaderboard powered by automated daily prediction-market and public-data feeds.

## Game Mechanics

- **20 Predictions for 2027:**
  - **10 Ranked Questions (Q1–Q10)** (9 Numeric Value including USD/COP TRM & Metacritic Metascore + 1 Date): Fixed Podium (**1st = 15 pts, 2nd = 10 pts, 3rd = 5 pts**, ties share full rank points) + **Bullseye Bonus (+5 pts)** for hitting within tolerance (±1% on large numerics, ±1 day on dates, or exact/±1 on counts & Metascore).
  - **10 Categorical Questions (Q11–Q20)** (3 Multiple Choice + 7 Yes/No): Assign each exact point value **`1, 2, 3, 4, 5, 7, 10, 12, 15, 20`** once across the 10 questions (79 pts total).
- **Live Estimated Leaderboard & Player Picks Graphs:** Toggle between **Live Projected** (Confirmed + Estimated from current prices/TRM/counts/dates and Polymarket/Kalshi Expected Value odds) and **Confirmed Only**. The **Player Picks** tab visualizes where picks fall on numerical number-line graphs alongside live official readings, pre-season forecasts, and categorical market-odds bars.
- **Entry Portal & Deadline:** Entries lock **January 7, 2027 at 11:59:59 PM America/Bogota (UTC-5)**. Every edit auto-saves directly to the database; players resume by choosing their name from a dropdown and entering their optional password (which also hides picks until the lock).
- **Automated Daily Oracle:** Runs daily at **2:00 AM America/Bogota (`0 7 * * *` UTC)** plus on-demand via the Commissioner Admin Panel.

## Local Development

```bash
npm install
npm run db:migrate:local
# Optional local admin password in .dev.vars:
# echo 'ADMIN_PASSWORD=your-local-password' > .dev.vars
npm run dev
```

## Testing & Type-Check

```bash
npm test
npx tsc --noEmit
```

## Deployment

Set `ADMIN_PASSWORD` as a Cloudflare Worker secret (`wrangler secret put ADMIN_PASSWORD`), apply remote D1 migrations (`npm run db:migrate:remote`), and deploy (`npm run deploy`).
