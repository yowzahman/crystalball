-- Switch cumulative-total questions (Q4 SpaceX launches, Q5 M7.0+ earthquakes,
-- Q6 Atlantic named storms, Q9 U.S. measles cases) to live external full-year forecasts
-- instead of running year-to-date counts starting at 0.
-- Live-value questions (Q1 BTC, Q2 Gold, Q3 USD/COP TRM, Q8 Musk net worth, Q10 Artemis III)
-- are untouched.
-- Idempotent for existing local and remote D1 databases.

UPDATE questions
SET source_type = 'kalshi_numeric_forecast',
    source_name = 'Kalshi / Launch Library 2',
    source_url = 'https://kalshi.com/markets/kxspacexcount/spacex-launches/kxspacexcount-27',
    source_config_json = '{"ticker":"KXSPACEXCOUNT-27"}',
    current_value = '142',
    baseline_note = 'Kalshi 2027 full-year forecast: ~142 orbital launches (2026 pace: ~141 completed across Falcon 9, Falcon Heavy, and Starship).',
    updated_at = datetime('now')
WHERE id = '2027-q04';

UPDATE questions
SET source_type = 'polymarket_numeric_forecast',
    source_name = 'Polymarket / USGS',
    source_url = 'https://polymarket.com/event/how-many-7pt0-or-above-earthquakes-in-2027',
    source_config_json = '{"slug":"how-many-7pt0-or-above-earthquakes-in-2027"}',
    current_value = '13',
    baseline_note = 'Polymarket 2027 full-year forecast: ~13 M7.0+ quakes (historical global average: ~14–16 per year).',
    updated_at = datetime('now')
WHERE id = '2027-q05';

UPDATE questions
SET source_type = 'hurricane_forecast',
    source_name = 'TSR / CSU / NOAA Forecasts',
    source_url = 'https://en.wikipedia.org/wiki/2027_Atlantic_hurricane_season#Seasonal_forecasts',
    source_config_json = '{"wikiPage":"2027_Atlantic_hurricane_season"}',
    current_value = '16',
    baseline_note = 'Seasonal consensus forecast (TSR / CSU / NOAA): 16 named storms (first names: Ana, Bill, Claudette).',
    updated_at = datetime('now')
WHERE id = '2027-q06';

UPDATE questions
SET source_type = 'kalshi_numeric_forecast',
    source_name = 'Kalshi / CDC',
    source_url = 'https://kalshi.com/markets/kxmeasles/measles-cases/kxmeasles-27',
    source_config_json = '{"ticker":"KXMEASLES-27"}',
    current_value = '19250',
    baseline_note = 'U.S. lost elimination status in Nov 2026 (~10,000+ cases in 2026). Live tracker uses Kalshi 2027 full-year measles forecast market.',
    updated_at = datetime('now')
WHERE id = '2027-q09';
