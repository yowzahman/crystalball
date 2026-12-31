-- Update existing 2027 Crystal Ball season for new Confidence Point Pool [1,2,3,4,5,7,10,12,15,20],
-- removal of Double-Down locks, auto-save flow, and expat-tailored 20-question slate.
-- Idempotent for existing local and remote D1 databases.

UPDATE season_settings
SET locks_per_player = 0,
    updated_at = datetime('now')
WHERE season = 2027;

INSERT OR REPLACE INTO questions (
  id, season, sort_order, title, prompt, category, question_type, options_json,
  numeric_format, unit_label, min_value, max_value, podium_points_json,
  bullseye_mode, bullseye_tolerance, bullseye_points,
  baseline_note, resolution_criteria, source_name, source_url, source_type, source_config_json,
  manual_override, status, current_value, live_probs_json, resolved_value, last_fetched_at, resolved_at, updated_at
) VALUES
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
  0, 'open', '3466.66', NULL, NULL, NULL, NULL, datetime('now')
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
  0, 'open', '0', NULL, NULL, NULL, NULL, datetime('now')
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
  0, 'open', '0', NULL, NULL, NULL, NULL, datetime('now')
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
  0, 'open', NULL, NULL, NULL, NULL, NULL, datetime('now')
),
(
  '2027-q07', 2027, 7,
  'Star Wars: Starfighter — Metacritic Metascore',
  'What will the official Metacritic Metascore (0–100) be for Star Wars: Starfighter right after its wide release?',
  'Pop Culture', 'numeric', NULL,
  'integer', 'Metascore (0–100)', 0, 100, '[15,10,5]',
  'abs', 1, 5,
  'Scheduled U.S. wide release: May 28, 2027. Standalone live-action Star Wars blockbuster starring Ryan Gosling and Amy Adams, directed by Shawn Levy.',
  'Official Metacritic Metascore (critic score, 0–100) recorded at 10:00 AM ET on the Monday following wide U.S. theatrical release (if delayed past 2027, question is voided). Bullseye +5 pts within ±1 point.',
  'Metacritic', 'https://www.metacritic.com/movie/star-wars-starfighter/', 'manual', NULL,
  0, 'open', NULL, NULL, NULL, NULL, NULL, datetime('now')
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
  0, 'open', NULL, NULL, NULL, NULL, NULL, datetime('now')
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
  0, 'open', NULL,
  '{"0":0.03,"1":0.24,"2":0.44,"3":0.20,"4+":0.09}', NULL, NULL, NULL, datetime('now')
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
  0, 'open', NULL, '{"Yes":0.62,"No":0.38}', NULL, NULL, NULL, datetime('now')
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
  0, 'open', NULL, '{"Yes":0.45,"No":0.55}', NULL, NULL, NULL, datetime('now')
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
  0, 'open', NULL, '{"Yes":0.41,"No":0.59}', NULL, NULL, NULL, datetime('now')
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
  0, 'open', NULL, '{"Yes":0.59,"No":0.41}', NULL, NULL, NULL, datetime('now')
);

DELETE FROM oracle_events
WHERE season = 2027
  AND event_type = 'update'
  AND question_id IN (
    '2027-q03','2027-q04','2027-q05','2027-q06','2027-q07',
    '2027-q09','2027-q12','2027-q14','2027-q15','2027-q17','2027-q18'
  );

UPDATE oracle_events
SET headline = 'Crystal Ball 2027 Updated',
    message = '20 predictions loaded with USD/COP TRM, Metacritic, Fed hikes, Trump impeachment, S&P 8,000, Canada tariff & Venezuela election. Entries auto-save continuously until January 7, 2027 at 11:59 PM America/Bogota. Daily Oracle runs at 2:00 AM COT.',
    created_at = datetime('now')
WHERE id = 'evt-2027-launch';
