-- Crystal Ball Multi-Year D1 Schema
-- Stores season settings, question slate + live oracle state, player submissions
-- (with optional pre-lock secrecy & resume codes), oracle feed events, and cron runs.

CREATE TABLE IF NOT EXISTS season_settings (
  season INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT 'SEE THE FUTURE BEFORE IT HAPPENS',
  status TEXT NOT NULL DEFAULT 'open',          -- 'open' | 'in_progress' | 'finalized'
  entries_locked INTEGER NOT NULL DEFAULT 0,    -- 0 = accepting entries, 1 = locked & all picks public
  entry_deadline_iso TEXT NOT NULL,             -- e.g. '2027-01-07T23:59:59-05:00'
  locks_per_player INTEGER NOT NULL DEFAULT 3,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  season INTEGER NOT NULL,
  sort_order INTEGER NOT NULL,
  title TEXT NOT NULL,
  prompt TEXT NOT NULL,
  category TEXT NOT NULL,
  question_type TEXT NOT NULL,                  -- 'yes_no' | 'multiple_choice' | 'numeric' | 'date'
  options_json TEXT,                            -- JSON string array for yes_no / multiple_choice
  numeric_format TEXT,                          -- 'integer' | 'decimal' | 'currency_usd' | 'currency_billions' | 'percent'
  unit_label TEXT,                              -- e.g. '$', '$B', '%', 'launches', 'quakes'
  min_value REAL,
  max_value REAL,
  podium_points_json TEXT NOT NULL DEFAULT '[15,10,5]',
  bullseye_mode TEXT NOT NULL DEFAULT 'none',   -- 'percent' | 'abs' | 'none'
  bullseye_tolerance REAL NOT NULL DEFAULT 0,
  bullseye_points REAL NOT NULL DEFAULT 5,
  baseline_note TEXT,
  resolution_criteria TEXT,
  source_name TEXT,                             -- Display label e.g. 'CoinGecko', 'Polymarket', 'Kalshi'
  source_url TEXT,
  source_type TEXT NOT NULL DEFAULT 'manual',   -- 'manual' | 'coingecko_btc' | 'coingecko_gold' | 'usgs_m7' | 'spacex_launches' | 'artemis3_date' | 'polymarket_event' | 'kalshi_market' | 'kalshi_event'
  source_config_json TEXT,                      -- JSON config { slug?, ticker?, matchHint? }
  manual_override INTEGER NOT NULL DEFAULT 0,   -- 1 = skip auto oracle overwrite
  status TEXT NOT NULL DEFAULT 'open',          -- 'open' | 'resolved' | 'void'
  current_value TEXT,                           -- Current live number/date or leaning option for estimation
  live_probs_json TEXT,                         -- JSON map { option: 0..1 } for EV estimation
  resolved_value TEXT,                          -- Official settled outcome
  last_fetched_at TEXT,
  resolved_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (season) REFERENCES season_settings(season) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_questions_season_sort
  ON questions (season, sort_order);

CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY,
  season INTEGER NOT NULL,
  player_name TEXT NOT NULL,
  player_slug TEXT NOT NULL,
  answers_json TEXT NOT NULL DEFAULT '{}',      -- JSON map { [questionId]: { value, confidence?, locked? } }
  is_complete INTEGER NOT NULL DEFAULT 0,
  resume_code TEXT,
  is_secret INTEGER NOT NULL DEFAULT 0,
  password_hash TEXT,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(season, player_slug),
  FOREIGN KEY (season) REFERENCES season_settings(season) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_entries_season_resume
  ON entries (season, resume_code)
  WHERE resume_code IS NOT NULL;

CREATE TABLE IF NOT EXISTS oracle_events (
  id TEXT PRIMARY KEY,
  season INTEGER NOT NULL,
  question_id TEXT,
  event_type TEXT NOT NULL,                     -- 'update' | 'resolved' | 'alert' | 'system'
  headline TEXT NOT NULL,
  message TEXT NOT NULL,
  source_url TEXT,
  fingerprint TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (season) REFERENCES season_settings(season) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_oracle_events_season_created
  ON oracle_events (season, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_oracle_events_fingerprint
  ON oracle_events (season, fingerprint)
  WHERE fingerprint IS NOT NULL;

CREATE TABLE IF NOT EXISTS oracle_runs (
  id TEXT PRIMARY KEY,
  season INTEGER NOT NULL,
  trigger_source TEXT NOT NULL,                 -- 'cron' | 'admin'
  checked_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  error_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ok',            -- 'ok' | 'partial' | 'error'
  summary TEXT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT,
  FOREIGN KEY (season) REFERENCES season_settings(season) ON DELETE CASCADE
);
