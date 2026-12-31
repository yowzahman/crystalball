-- Seed Crystal Ball 2027 season settings, 20 starter predictions, and initial Oracle feed event.
-- All statements are idempotent via INSERT OR IGNORE.

INSERT OR IGNORE INTO season_settings (
  season, title, subtitle, status, entries_locked, entry_deadline_iso, locks_per_player
) VALUES (
  2027,
  'CRYSTAL BALL 2027',
  '20 PREDICTIONS • LIVE ODDS • DAILY ORACLE',
  'open',
  0,
  '2027-01-07T23:59:59-05:00',
  3
);

-- ============================================================
-- PART 1: RANKED PODIUM POOL — NUMERIC (8) & DATE (2)
-- 1st = 15 pts • 2nd = 10 pts • 3rd = 5 pts • Bullseye = +5 pts
-- ============================================================

INSERT OR IGNORE INTO questions (
  id, season, sort_order, title, prompt, category, question_type, options_json,
  numeric_format, unit_label, min_value, max_value, podium_points_json,
  bullseye_mode, bullseye_tolerance, bullseye_points,
  baseline_note, resolution_criteria, source_name, source_url, source_type, source_config_json,
  status, current_value, live_probs_json
) VALUES
(
  '2027-q01', 2027, 1,
  'Bitcoin Year-End Price (USD)',
  'What will the closing price of Bitcoin (BTC/USD) be on December 31, 2027?',
  'Crypto', 'numeric', NULL,
  'currency_usd', '$', 0, NULL, '[15,10,5]',
  'percent', 1, 5,
  'Dec 30, 2026 baseline: ~$48,600 (Polymarket prices ~24–27% odds to revisit $100K in 2027).',
  'Resolved using CoinGecko BTC/USD daily spot close on December 31, 2027 UTC (or Coinbase spot fallback). Bullseye +5 pts within ±1% of final price.',
  'CoinGecko', 'https://www.coingecko.com/en/coins/bitcoin', 'coingecko_btc', NULL,
  'open', '48634', NULL
),
(
  '2027-q02', 2027, 2,
  'Spot Gold Year-End Price (USD/oz)',
  'What will the price of Gold (XAU/USD per troy ounce) be on December 31, 2027?',
  'Commodities', 'numeric', NULL,
  'currency_usd', '$', 0, NULL, '[15,10,5]',
  'percent', 1, 5,
  'Dec 30, 2026 baseline: ~$3,522/oz after pulling back from its 2026 highs.',
  'Resolved using PAX Gold (PAXG/USD, 1:1 backed by 1 fine troy oz gold) on CoinGecko / LBMA reference close on December 31, 2027. Bullseye +5 pts within ±1%.',
  'CoinGecko (PAXG)', 'https://www.coingecko.com/en/coins/pax-gold', 'coingecko_gold', NULL,
  'open', '3522', NULL
),
(
  '2027-q03', 2027, 3,
  'SpaceX Total Orbital Launches in 2027',
  'How many total orbital rocket launches will SpaceX complete during calendar year 2027?',
  'Space & Tech', 'numeric', NULL,
  'integer', 'launches', 0, NULL, '[15,10,5]',
  'abs', 1, 5,
  '2026 pace: ~141 launches across Falcon 9, Falcon Heavy, and Starship (Kalshi tracks annual count).',
  'Total completed orbital launch attempts (success, failure, or partial failure — excluding suborbital hops) by SpaceX in UTC calendar year 2027 per Launch Library 2 / SpaceX manifest. Bullseye +5 pts within ±1 launch.',
  'Launch Library 2', 'https://ll.thespacedevs.com/2.2.0/launch/', 'spacex_launches', NULL,
  'open', NULL, NULL
),
(
  '2027-q04', 2027, 4,
  'Worldwide Major Earthquakes (M7.0+) in 2027',
  'How many Magnitude 7.0 or greater earthquakes will occur worldwide in 2027?',
  'Earth & Wildcards', 'numeric', NULL,
  'integer', 'quakes', 0, NULL, '[15,10,5]',
  'abs', 0, 5,
  'Historical global average is ~14–16 M7.0+ earthquakes per year.',
  'Count returned by the official USGS Earthquake Catalog (minmagnitude=7.0, 2027-01-01 to 2027-12-31 UTC). Exact match earns Bullseye +5 pts.',
  'USGS', 'https://earthquake.usgs.gov/earthquakes/search/', 'usgs_m7', NULL,
  'open', NULL, NULL
),
(
  '2027-q05', 2027, 5,
  '2027 Atlantic Hurricane Season: Named Storms',
  'How many named tropical storms will form in the 2027 Atlantic hurricane season?',
  'Science & Climate', 'numeric', NULL,
  'integer', 'storms', 0, NULL, '[15,10,5]',
  'abs', 0, 5,
  'Tropical Storm Risk (TSR) extended forecast: 16 named storms (first names: Ana, Bill, Claudette).',
  'Official post-season NOAA/NHC count of named tropical storms (including any out-of-season named systems in calendar year 2027). Exact match earns Bullseye +5 pts.',
  'NOAA / NHC', 'https://www.nhc.noaa.gov/', 'manual', NULL,
  'open', NULL, NULL
),
(
  '2027-q06', 2027, 6,
  'U.S. Confirmed Measles Cases in 2027',
  'How many confirmed measles cases will the CDC report in the United States in 2027?',
  'Public Health', 'numeric', NULL,
  'integer', 'cases', 0, NULL, '[15,10,5]',
  'percent', 1, 5,
  'U.S. lost elimination status in Nov 2026 (~10,965 cases in 2026). Metaculus 2027 median forecast: ~8,800.',
  'Total confirmed 2027 U.S. measles cases published by the CDC (final reported figure as of early January 2028). Bullseye +5 pts within ±1%.',
  'CDC / Metaculus', 'https://www.metaculus.com/global-health-monitor/', 'manual', NULL,
  'open', NULL, NULL
),
(
  '2027-q07', 2027, 7,
  'Spider-Man: Beyond the Spider-Verse — Rotten Tomatoes Score',
  'What will the official Rotten Tomatoes Tomatometer critics score (%) be right after wide release?',
  'Pop Culture', 'numeric', NULL,
  'percent', '%', 0, 100, '[15,10,5]',
  'abs', 1, 5,
  'Scheduled U.S. wide release: June 18, 2027. Prior two films scored 97% and 95%.',
  'Following Kalshi''s Rotten Tomatoes convention: Tomatometer score read at 10:00 AM ET on the Monday after wide U.S. theatrical release (if delayed past 2027, question is voided). Bullseye +5 pts within ±1%.',
  'Rotten Tomatoes', 'https://www.rottentomatoes.com/', 'manual', NULL,
  'open', NULL, NULL
),
(
  '2027-q08', 2027, 8,
  'Elon Musk''s Peak Net Worth in 2027 ($ Billions)',
  'What will Elon Musk''s highest reported net worth (in USD billions) reach during 2027?',
  'Tech & Titans', 'numeric', NULL,
  'currency_billions', '$B', 0, NULL, '[15,10,5]',
  'percent', 1, 5,
  'Entering 2027 around $1,000B ($1 trillion) following the SpaceX+xAI valuation jump (Kalshi tracks Musk peak wealth annually).',
  'Highest daily closing net worth recorded for Elon Musk on the Bloomberg Billionaires Index (in USD billions) during calendar year 2027. Bullseye +5 pts within ±1%.',
  'Bloomberg / Kalshi', 'https://kalshi.com/tag/elon-musk', 'manual', NULL,
  'open', '1000', NULL
),
(
  '2027-q09', 2027, 9,
  'First Category 1+ Atlantic Hurricane of 2027',
  'On what date will the NHC upgrade the first 2027 Atlantic storm to Category 1 hurricane strength?',
  'Science & Climate', 'date', NULL,
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'abs', 1, 5,
  'Climatological average for the first Atlantic hurricane is ~August 11 (season runs June 1–Nov 30).',
  'UTC date of the first official NHC advisory designating a 2027 Atlantic system as a Hurricane (≥74 mph sustained winds). Resolves 2027-12-31 if none forms. Bullseye +5 pts within ±1 day.',
  'NOAA / NHC', 'https://www.nhc.noaa.gov/', 'manual', NULL,
  'open', NULL, NULL
),
(
  '2027-q10', 2027, 10,
  'NASA Crewed Artemis III Launch Date',
  'On what date will NASA launch the crewed Artemis III mission?',
  'Space & Tech', 'date', NULL,
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'abs', 1, 5,
  'Currently targeted for summer 2027; auto-tracks Launch Library 2''s live NET launch date.',
  'UTC calendar date of liftoff for NASA''s crewed Artemis III mission. If delayed past December 31, 2027, resolves 2027-12-31. Bullseye +5 pts within ±1 day.',
  'Launch Library 2 / NASA', 'https://ll.thespacedevs.com/2.2.0/launch/?search=Artemis%20III', 'artemis3_date', NULL,
  'open', '2027-07-15', NULL
),

-- ============================================================
-- PART 2: CONFIDENCE POOL (1–10) — MULTIPLE CHOICE (3) & YES/NO (7)
-- Assign each integer 1..10 exactly once across Q11–Q20
-- ============================================================

(
  '2027-q11', 2027, 11,
  '99th Oscars: Best Picture Winner',
  'Which film will win Best Picture at the 99th Academy Awards on March 14, 2027?',
  'Pop Culture', 'multiple_choice',
  '["The Odyssey","You Can See Everything","La Bola Negra","Dune: Part Three","Other"]',
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'none', 0, 0,
  'Dec 30, 2026 odds: The Odyssey ~54%, You Can See Everything ~38%, La Bola Negra ~4%, Dune: Part Three ~2%.',
  'Official Academy Awards Best Picture announcement on March 14, 2027 (nominations release January 21, 2027).',
  'Kalshi', 'https://kalshi.com/markets/kxoscarpic/oscar-for-best-picture/kxoscarpic-27',
  'kalshi_event', '{"ticker":"KXOSCARPIC-27"}',
  'open', NULL,
  '{"The Odyssey":0.54,"You Can See Everything":0.38,"La Bola Negra":0.04,"Dune: Part Three":0.02,"Other":0.02}'
),
(
  '2027-q12', 2027, 12,
  '2027 French Presidential Election Winner',
  'Who will win the 2027 French presidential election (including any second-round runoff)?',
  'World Politics', 'multiple_choice',
  '["Marine Le Pen","David Lisnard","Jean-Luc Mélenchon","Édouard Philippe","Jordan Bardella","Other"]',
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'none', 0, 0,
  'Late Dec 2026 Polymarket odds: Marine Le Pen ~49%, David Lisnard ~30%, Jean-Luc Mélenchon ~9%.',
  'Official winner certified by the French Constitutional Council following the expected April 2027 election.',
  'Polymarket', 'https://polymarket.com/event/next-french-presidential-election',
  'polymarket_event', '{"slug":"next-french-presidential-election"}',
  'open', NULL,
  '{"Marine Le Pen":0.49,"David Lisnard":0.30,"Jean-Luc Mélenchon":0.09,"Édouard Philippe":0.05,"Jordan Bardella":0.04,"Other":0.03}'
),
(
  '2027-q13', 2027, 13,
  'World''s Largest Public Company (End of 2027)',
  'Which company will have the highest public market capitalization at the close of 2027?',
  'Tech & Titans', 'multiple_choice',
  '["Apple","NVIDIA","Alphabet","Microsoft","SpaceX","Other"]',
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'none', 0, 0,
  'Dec 2026 Polymarket odds: Apple ~48%, NVIDIA ~22%, Alphabet ~16%, Microsoft ~3% (Apple enters ~$4.8T–$5T).',
  'Highest market cap among publicly traded companies at U.S. market close on December 31, 2027 per CompaniesMarketCap / Bloomberg.',
  'Polymarket', 'https://polymarket.com/event/largest-company-end-of-december-2027',
  'polymarket_event', '{"slug":"largest-company-end-of-december-2027"}',
  'open', NULL,
  '{"Apple":0.48,"NVIDIA":0.22,"Alphabet":0.16,"Microsoft":0.03,"SpaceX":0.05,"Other":0.06}'
),
(
  '2027-q14', 2027, 14,
  'Will the U.S. Confirm That Aliens Exist in 2027?',
  'Will the U.S. government officially confirm that extraterrestrial life or technology exists before the end of 2027?',
  'Wildcards', 'yes_no', '["Yes","No"]',
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'none', 0, 0,
  'A viral prediction-market favorite (~$43M+ traded across 2026 markets; ~10% baseline heading into 2027).',
  'Resolves Yes if the U.S. President, a Cabinet member, Joint Chiefs member, or federal agency definitively announces confirmed extraterrestrial life or technology by Dec 31, 2027 11:59 PM ET.',
  'Kalshi / Polymarket', 'https://kalshi.com/markets/kxaliens/aliens/kxaliens-27', 'manual', NULL,
  'open', NULL, '{"Yes":0.10,"No":0.90}'
),
(
  '2027-q15', 2027, 15,
  'Will Any Company Achieve / Declare AGI in 2027?',
  'Will any major AI lab or credible benchmark body confirm the achievement of Artificial General Intelligence in 2027?',
  'Tech & AI', 'yes_no', '["Yes","No"]',
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'none', 0, 0,
  'Kalshi AGI-before-Oct-2027 market trades near ~42–48% entering the year.',
  'Mirrors Kalshi''s KXAGICO-COMP settlement criteria (or consensus of major labs / independent evaluation panels before Dec 31, 2027).',
  'Kalshi', 'https://kalshi.com/markets/kxagico/will-any-company-achieve-agi-before-date/kxagico-comp',
  'kalshi_event', '{"ticker":"KXAGICO-COMP","matchHint":"Before Jan 1, 2028"}',
  'open', NULL, '{"Yes":0.42,"No":0.58}'
),
(
  '2027-q16', 2027, 16,
  'Open-Source AI Model #1 on Text Arena?',
  'Will an open-weights/open-source AI model hold the #1 spot on the Text Arena (LMSYS/Chatbot Arena) leaderboard at the end of 2027?',
  'Tech & AI', 'yes_no', '["Yes","No"]',
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'none', 0, 0,
  'Dec 30, 2026 Polymarket traders priced this at ~12% probability.',
  'Resolves Yes if the #1 ranked model on the official Text Arena / Chatbot Arena overall leaderboard on December 31, 2027 has publicly released downloadable model weights under an open license.',
  'Polymarket / LMArena', 'https://lmarena.ai/', 'manual', NULL,
  'open', NULL, '{"Yes":0.12,"No":0.88}'
),
(
  '2027-q17', 2027, 17,
  'Bitcoin Quantum-Resistant Upgrade in 2027?',
  'Will Bitcoin adopt/activate a quantum-resistant cryptography upgrade (soft fork or consensus BIP activation) by end of 2027?',
  'Crypto', 'yes_no', '["Yes","No"]',
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'none', 0, 0,
  'Dec 31, 2026 Polymarket odds surged to ~66% after three draft proposals and a developer compromise.',
  'Resolves Yes if Bitcoin Core activates or locks in a quantum-resistant signature scheme upgrade on mainnet by December 31, 2027 11:59 PM UTC.',
  'Polymarket', 'https://polymarket.com/', 'manual', NULL,
  'open', NULL, '{"Yes":0.66,"No":0.34}'
),
(
  '2027-q18', 2027, 18,
  'Will P vs. NP Be Proven in 2027?',
  'Will mathematicians formally prove either P = NP or P ≠ NP (accepted by consensus / Clay Institute) by December 31, 2027?',
  'Science & Wildcards', 'yes_no', '["Yes","No"]',
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'none', 0, 0,
  'Wild Polymarket math market: traders priced "Not solved by Dec 31, 2027" at ~49% (P≠NP 39%, P=NP 7% — combined ~46% solved!).',
  'Resolves Yes if a proof of either P = NP or P ≠ NP is published and widely accepted by the mathematical community / Clay Mathematics Institute by Dec 31, 2027.',
  'Polymarket', 'https://polymarket.com/', 'manual', NULL,
  'open', NULL, '{"Yes":0.46,"No":0.54}'
),
(
  '2027-q19', 2027, 19,
  'Will Ukraine Hold a Presidential Election in 2027?',
  'Will Ukraine hold a nationwide presidential election before January 1, 2028?',
  'World Politics', 'yes_no', '["Yes","No"]',
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'none', 0, 0,
  'Late Dec 2026 Kalshi odds: ~23% probability before 2028.',
  'Resolves Yes if voting takes place in an official Ukrainian presidential election between Jan 1 and Dec 31, 2027 per the Government of Ukraine.',
  'Kalshi', 'https://kalshi.com/markets/kxelectukraine/ukraine-elections/kxelectukraine-30jan01',
  'kalshi_event', '{"ticker":"KXELECTUKRAINE-30JAN01","matchHint":"Before 2028"}',
  'open', NULL, '{"Yes":0.23,"No":0.77}'
),
(
  '2027-q20', 2027, 20,
  'Will 2027 Be the Hottest Year on Record?',
  'Will NASA GISTEMP rank 2027 as the hottest global year on record?',
  'Science & Climate', 'yes_no', '["Yes","No"]',
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'none', 0, 0,
  'Late Dec 2026 Kalshi odds: ~87% Yes (following 2026''s record warmth).',
  'Resolves Yes if NASA''s annual Land-Ocean Temperature Index (GISTEMP) release for 2027 reports a higher global temperature anomaly than every prior year on record.',
  'Kalshi / NASA', 'https://kalshi.com/markets/kxgtemp/hottest-year-ever/kxgtemp-2027',
  'kalshi_event', '{"ticker":"KXGTEMP-2027"}',
  'open', NULL, '{"Yes":0.87,"No":0.13}'
);

INSERT OR IGNORE INTO oracle_events (
  id, season, question_id, event_type, headline, message, source_url, fingerprint
) VALUES (
  'evt-2027-launch',
  2027,
  NULL,
  'system',
  'Crystal Ball 2027 Open',
  '20 predictions loaded from Polymarket, Kalshi, Metaculus & public trackers. Entries close January 7, 2027 at 11:59 PM America/Bogota. Daily Oracle runs at 2:00 AM COT.',
  NULL,
  'system:launch:2027'
);
