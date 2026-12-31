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
  0
);

-- ============================================================
-- PART 1: RANKED PODIUM POOL — NUMERIC (9) & DATE (1)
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
  'Dec 31, 2026 baseline: ~$49,157 (Polymarket prices ~24–27% odds to revisit $100K in 2027).',
  'Resolved using CoinGecko BTC/USD daily spot close on December 31, 2027 UTC (or Coinbase spot fallback). Bullseye +5 pts within ±1% of final price.',
  'CoinGecko', 'https://www.coingecko.com/en/coins/bitcoin', 'coingecko_btc', NULL,
  'open', '49157', NULL
),
(
  '2027-q02', 2027, 2,
  'Spot Gold Year-End Price (USD/oz)',
  'What will the price of Gold (XAU/USD per troy ounce) be on December 31, 2027?',
  'Commodities', 'numeric', NULL,
  'currency_usd', '$', 0, NULL, '[15,10,5]',
  'percent', 1, 5,
  'Dec 31, 2026 baseline: ~$3,550/oz after pulling back from its 2026 highs.',
  'Resolved using PAX Gold (PAXG/USD, 1:1 backed by 1 fine troy oz gold) on CoinGecko / Coinbase fallback on December 31, 2027. Bullseye +5 pts within ±1%.',
  'CoinGecko (PAXG)', 'https://www.coingecko.com/en/coins/pax-gold', 'coingecko_gold', NULL,
  'open', '3550', NULL
),
(
  '2027-q03', 2027, 3,
  'USD/COP Year-End Exchange Rate (TRM)',
  'What will Colombia''s official USD/COP TRM exchange rate be on December 31, 2027?',
  'Economy & FX', 'numeric', NULL,
  'currency_cop', 'COP', 1000, NULL, '[15,10,5]',
  'percent', 1, 5,
  'Dec 31, 2026 official TRM: 3,466.66 COP per USD (2026 ranged roughly 3,040–3,800 COP).',
  'Official Colombian TRM (Tasa Representativa del Mercado) published by Banco de la República / Superintendencia Financiera for December 31, 2027 (datos.gov.co TRM feed). Bullseye +5 pts within ±1%.',
  'Banco de la República (TRM)', 'https://www.datos.gov.co/Econom-a-y-Finanzas/Tasa-de-Cambio-Representativa-del-Mercado-TRM/32sa-8pi3', 'usd_cop', NULL,
  'open', '3466.66', NULL
),
(
  '2027-q04', 2027, 4,
  'SpaceX Total Orbital Launches in 2027',
  'How many total orbital rocket launches will SpaceX complete during calendar year 2027?',
  'Space & Tech', 'numeric', NULL,
  'integer', 'launches', 0, NULL, '[15,10,5]',
  'abs', 1, 5,
  '2026 pace: ~141 completed orbital launches across Falcon 9, Falcon Heavy, and Starship.',
  'Total completed orbital launch attempts (success, failure, or partial failure — excluding suborbital hops) by SpaceX in UTC calendar year 2027 per Launch Library 2 / SpaceX manifest. Bullseye +5 pts within ±1 launch.',
  'Launch Library 2', 'https://lldev.thespacedevs.com/2.2.0/launch/', 'spacex_launches', NULL,
  'open', '0', NULL
),
(
  '2027-q05', 2027, 5,
  'Worldwide Major Earthquakes (M7.0+) in 2027',
  'How many Magnitude 7.0 or greater earthquakes will occur worldwide in 2027?',
  'Earth & Wildcards', 'numeric', NULL,
  'integer', 'quakes', 0, NULL, '[15,10,5]',
  'abs', 0, 5,
  'Historical global average is ~14–16 M7.0+ earthquakes per year.',
  'Count returned by the official USGS Earthquake Catalog (minmagnitude=7.0, 2027-01-01 to 2027-12-31 UTC). Exact match earns Bullseye +5 pts.',
  'USGS', 'https://earthquake.usgs.gov/earthquakes/search/', 'usgs_m7', NULL,
  'open', '0', NULL
),
(
  '2027-q06', 2027, 6,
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
  '2027-q07', 2027, 7,
  'The Thomas Crown Affair — Metacritic Metascore',
  'What will the official Metacritic Metascore (0–100) be for The Thomas Crown Affair right after its wide release?',
  'Pop Culture', 'numeric', NULL,
  'integer', 'Metascore (0–100)', 0, 100, '[15,10,5]',
  'abs', 1, 5,
  'Scheduled U.S. wide release: March 5, 2027 (Amazon MGM). Directed by and starring Michael B. Jordan alongside Kenneth Branagh, Adria Arjona, and Lily Gladstone.',
  'Official Metacritic Metascore (critic score, 0–100) recorded at 10:00 AM ET on the Monday following wide U.S. theatrical release (if delayed past 2027, question is voided). Bullseye +5 pts within ±1 point.',
  'Metacritic', 'https://www.metacritic.com/movie/the-thomas-crown-affair-2027/', 'manual', NULL,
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
  '2027-q10', 2027, 10,
  'NASA Crewed Artemis III Launch Date',
  'On what date will NASA launch the crewed Artemis III mission?',
  'Space & Tech', 'date', NULL,
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'abs', 1, 5,
  'Currently targeted for summer 2027; auto-tracks Launch Library 2''s live NET launch date.',
  'UTC calendar date of liftoff for NASA''s crewed Artemis III mission. If delayed past December 31, 2027, resolves 2027-12-31. Bullseye +5 pts within ±1 day.',
  'Launch Library 2 / NASA', 'https://lldev.thespacedevs.com/2.2.0/launch/?search=Artemis%20III', 'artemis3_date', NULL,
  'open', '2027-06-30', NULL
),

-- ============================================================
-- PART 2: CONFIDENCE POINT POOL — MULTIPLE CHOICE (3) & YES/NO (7)
-- Assign each point value [1, 2, 3, 4, 5, 7, 10, 12, 15, 20] exactly once across Q11–Q20
-- ============================================================

(
  '2027-q11', 2027, 11,
  '99th Oscars: Best Picture Winner',
  'Which film will win Best Picture at the 99th Academy Awards on March 14, 2027?',
  'Pop Culture', 'multiple_choice',
  '["The Odyssey","You Can See Everything","La Bola Negra","Dune: Part Three","Other"]',
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'none', 0, 0,
  'Dec 31, 2026 Kalshi odds: The Odyssey ~43%, You Can See Everything ~32%, La Bola Negra ~5%.',
  'Official Academy Awards Best Picture announcement on March 14, 2027 (nominations release January 21, 2027).',
  'Kalshi', 'https://kalshi.com/markets/kxoscarpic/oscar-for-best-picture/kxoscarpic-27',
  'kalshi_event', '{"ticker":"KXOSCARPIC-27"}',
  'open', NULL,
  '{"The Odyssey":0.43,"You Can See Everything":0.32,"La Bola Negra":0.05,"Dune: Part Three":0.01,"Other":0.19}'
),
(
  '2027-q12', 2027, 12,
  'How Many U.S. Fed Rate Hikes in 2027?',
  'At how many scheduled FOMC meetings during 2027 will the U.S. Federal Reserve raise interest rates?',
  'Economy & FX', 'multiple_choice',
  '["0","1","2","3","4+"]',
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'none', 0, 0,
  'Dec 31, 2026 Polymarket odds: 2 hikes ~44%, 1 hike ~24%, 3 hikes ~20%, 4+ ~9%, 0 ~3% (Fed enters 2027 at 4.00–4.25%).',
  'Total number of 2027 FOMC meetings where the Federal Reserve announces an increase to the federal funds target range (per official Federal Reserve FOMC statements / Polymarket resolution). 4 or more meetings resolves as 4+.',
  'Polymarket / Federal Reserve', 'https://polymarket.com/event/how-many-fed-rate-hikes-in-2027',
  'polymarket_event', '{"slug":"how-many-fed-rate-hikes-in-2027"}',
  'open', NULL,
  '{"0":0.03,"1":0.24,"2":0.44,"3":0.20,"4+":0.09}'
),
(
  '2027-q13', 2027, 13,
  'World''s Largest Public Company (End of 2027)',
  'Which company will have the highest public market capitalization at the close of 2027?',
  'Tech & Titans', 'multiple_choice',
  '["Apple","NVIDIA","Alphabet","Microsoft","SpaceX","Other"]',
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'none', 0, 0,
  'Dec 31, 2026 Polymarket odds: Apple ~33%, NVIDIA ~11%, Alphabet & others contested (Apple enters ~$4.8T–$5T).',
  'Highest market cap among publicly traded companies at U.S. market close on December 31, 2027 per CompaniesMarketCap / Bloomberg.',
  'Polymarket', 'https://polymarket.com/event/largest-company-end-of-december-2027',
  'polymarket_event', '{"slug":"largest-company-end-of-december-2027"}',
  'open', NULL,
  '{"Apple":0.33,"NVIDIA":0.11,"Alphabet":0.12,"Microsoft":0.03,"SpaceX":0.05,"Other":0.36}'
),
(
  '2027-q14', 2027, 14,
  'Will President Trump Be Impeached by the U.S. House in 2027?',
  'Will the U.S. House of Representatives pass at least one article of impeachment against President Donald Trump before January 1, 2028?',
  'U.S. Politics', 'yes_no', '["Yes","No"]',
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'none', 0, 0,
  'Dec 31, 2026 Polymarket odds: ~62% Yes / ~38% No (House vote only; Senate conviction is not required).',
  'Resolves Yes if the U.S. House of Representatives approves one or more articles of impeachment against Donald Trump between Jan 1 and Dec 31, 2027 (official House Clerk vote / Polymarket resolution).',
  'Polymarket', 'https://polymarket.com/event/will-trump-be-impeached-by-december-31-2026',
  'polymarket_event', '{"slug":"will-trump-be-impeached-by-december-31-2026","matchHint":"December 31, 2027"}',
  'open', NULL, '{"Yes":0.62,"No":0.38}'
),
(
  '2027-q15', 2027, 15,
  'Will the S&P 500 Close 2027 at 8,000 or Above?',
  'Will the S&P 500 Index finish the final trading day of 2027 at 8,000.00 or higher?',
  'Markets & Economy', 'yes_no', '["Yes","No"]',
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'none', 0, 0,
  'S&P 500 enters 2027 near ~7,330 (+9.1% needed to reach 8,000). Dec 31, 2026 Kalshi odds: ~45% Yes / ~55% No.',
  'Resolves Yes if the official S&P 500 closing value on the final U.S. trading day of 2027 (Dec 31, 2027, 4:00 PM ET) is 8,000.00 or higher per S&P Dow Jones Indices.',
  'Kalshi / S&P', 'https://kalshi.com/markets/kxinxdiry/sp-2027-year-end-price/kxinxdiry-27dec31h1600',
  'kalshi_event', '{"ticker":"KXINXDIRY-27DEC31H1600","matchHint":"8,000 or above"}',
  'open', NULL, '{"Yes":0.45,"No":0.55}'
),
(
  '2027-q16', 2027, 16,
  'Will Cuba''s Regime Fall in 2027?',
  'Will the Communist Party of Cuba (PCC) lose governing control of Cuba before January 1, 2028?',
  'Latin America', 'yes_no', '["Yes","No"]',
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'none', 0, 0,
  'Dec 31, 2026 Polymarket odds: ~37% Yes / ~63% No ($6M volume).',
  'Resolves Yes if the Communist Party of Cuba (PCC) ceases to exercise de facto governing control over Cuba on or before December 31, 2027 (per Polymarket resolution criteria).',
  'Polymarket', 'https://polymarket.com/event/cuban-regime-falls-in-2026',
  'polymarket_event', '{"slug":"cuban-regime-falls-in-2026","matchHint":"December 31, 2027"}',
  'open', NULL, '{"Yes":0.37,"No":0.63}'
),
(
  '2027-q17', 2027, 17,
  'Will the U.S. Cut Its 50% Aluminum Tariff on Canada Before July 1, 2027?',
  'Will the United States reduce or lift its 50% Section 232 aluminum tariff on imports from Canada before July 1, 2027?',
  'North America', 'yes_no', '["Yes","No"]',
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'none', 0, 0,
  'Dec 31, 2026 Kalshi odds: ~41% Yes / ~59% No — a top flashpoint in U.S.–Canada trade talks.',
  'Mirrors Kalshi KX232ALUMCA-27-27JUL01: resolves Yes if official U.S. presidential proclamation or binding trade order lowers the Section 232 aluminum tariff on Canadian imports below 50% before July 1, 2027.',
  'Kalshi', 'https://kalshi.com/markets/kx232alumca/section-232-aluminum-tariff-on-canada/kx232alumca-27',
  'kalshi_event', '{"ticker":"KX232ALUMCA-27","matchHint":"Before Jul 1, 2027"}',
  'open', NULL, '{"Yes":0.41,"No":0.59}'
),
(
  '2027-q18', 2027, 18,
  'Will Venezuela Schedule a Presidential Election in 2027?',
  'Will Venezuela officially announce a date for its next presidential election on or before December 31, 2027?',
  'Latin America', 'yes_no', '["Yes","No"]',
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'none', 0, 0,
  'Dec 31, 2026 Polymarket odds: ~59% Yes / ~41% No — closely watched across Colombia and Medellín.',
  'Resolves Yes if Venezuela''s electoral authority (CNE) or governing authorities officially set and announce a presidential election date by December 31, 2027 (per Polymarket resolution criteria).',
  'Polymarket', 'https://polymarket.com/event/venezuela-presidential-election-scheduled-by',
  'polymarket_event', '{"slug":"venezuela-presidential-election-scheduled-by","matchHint":"December 31, 2027"}',
  'open', NULL, '{"Yes":0.59,"No":0.41}'
),
(
  '2027-q19', 2027, 19,
  'Will Ukraine Hold a Presidential Election in 2027?',
  'Will Ukraine hold a nationwide presidential election before January 1, 2028?',
  'World Politics', 'yes_no', '["Yes","No"]',
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'none', 0, 0,
  'Dec 31, 2026 Kalshi odds: ~19% probability before 2028.',
  'Resolves Yes if voting takes place in an official Ukrainian presidential election between Jan 1 and Dec 31, 2027 per the Government of Ukraine.',
  'Kalshi', 'https://kalshi.com/markets/kxelectukraine/ukraine-elections/kxelectukraine-30jan01',
  'kalshi_event', '{"ticker":"KXELECTUKRAINE-30JAN01","matchHint":"Before 2028"}',
  'open', NULL, '{"Yes":0.19,"No":0.81}'
),
(
  '2027-q20', 2027, 20,
  'Will 2027 Be the Hottest Year on Record?',
  'Will NASA GISTEMP rank 2027 as the hottest global year on record?',
  'Science & Climate', 'yes_no', '["Yes","No"]',
  NULL, NULL, NULL, NULL, '[15,10,5]',
  'none', 0, 0,
  'Dec 31, 2026 Kalshi odds: ~86% Yes (following 2026''s record warmth).',
  'Resolves Yes if NASA''s annual Land-Ocean Temperature Index (GISTEMP) release for 2027 reports a higher global temperature anomaly than every prior year on record.',
  'Kalshi / NASA', 'https://kalshi.com/markets/kxgtemp/hottest-year-ever/kxgtemp-2027',
  'kalshi_event', '{"ticker":"KXGTEMP-2027"}',
  'open', NULL, '{"Yes":0.86,"No":0.14}'
);

INSERT OR IGNORE INTO oracle_events (
  id, season, question_id, event_type, headline, message, source_url, fingerprint
) VALUES (
  'evt-2027-launch',
  2027,
  NULL,
  'system',
  'Crystal Ball 2027 Updated',
  '20 predictions loaded with USD/COP TRM, Metacritic, Fed hikes, Trump impeachment, S&P 8,000, Canada tariff & Venezuela election. Entries auto-save continuously until January 7, 2027 at 11:59 PM America/Bogota. Daily Oracle runs at 2:00 AM COT.',
  NULL,
  'system:launch:2027'
);
