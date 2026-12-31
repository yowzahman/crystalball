# Crystal Ball 2027

A multi-year predictions pool hosted on Cloudflare Workers + D1 with a live projected leaderboard powered by automated daily prediction-market and public-data feeds.

## Game Mechanics

- **20 Predictions for 2027:**
  - **10 Ranked Questions** (8 Numeric Value + 2 Date): Fixed Podium (**1st = 15 pts, 2nd = 10 pts, 3rd = 5 pts**, ties share full rank points) + **Bullseye Bonus (+5 pts)** for hitting within tolerance (≤1% on large numerics, ±1 day on dates, or exact/±1 on counts).
  - **10 Categorical Questions** (3 Multiple Choice + 7 Yes/No): Unique **Confidence Points 1–10** assigned across the 10 questions.
  - **3 Double-Down Locks (2×):** Assign up to 3 locks on any questions for 2× base/podium points (pure upside; Bullseye +5 remains a flat bonus).
- **Live Estimated Leaderboard:** Toggle between **Live Projected** (Confirmed + Estimated from current prices/counts/dates and Polymarket/Kalshi Expected Value odds) and **Confirmed Only**.
- **Entry Portal & Deadline:** Entries lock **January 7, 2027 at 11:59:59 PM America/Bogota (UTC-5)**. Players can save partial drafts with a resume code and optionally password-protect / hide picks until the lock.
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
