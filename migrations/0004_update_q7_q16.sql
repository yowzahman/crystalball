-- Replace Q7 (Star Wars: Starfighter -> The Thomas Crown Affair) and
-- Q16 (Open-Source AI Model #1 -> Will Cuba's Regime Fall in 2027?, live Polymarket feed).
-- Idempotent for existing local and remote D1 databases.

INSERT OR REPLACE INTO questions (
  id, season, sort_order, title, prompt, category, question_type, options_json,
  numeric_format, unit_label, min_value, max_value, podium_points_json,
  bullseye_mode, bullseye_tolerance, bullseye_points,
  baseline_note, resolution_criteria, source_name, source_url, source_type, source_config_json,
  manual_override, status, current_value, live_probs_json, resolved_value, last_fetched_at, resolved_at, updated_at
) VALUES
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
  0, 'open', NULL, NULL, NULL, NULL, NULL, datetime('now')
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
  0, 'open', NULL, '{"Yes":0.37,"No":0.63}', NULL, NULL, NULL, datetime('now')
);

DELETE FROM oracle_events
WHERE season = 2027
  AND event_type = 'update'
  AND question_id IN ('2027-q07', '2027-q16');
