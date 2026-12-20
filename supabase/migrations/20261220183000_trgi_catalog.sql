CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS games (
  universe_id BIGINT PRIMARY KEY,
  place_id BIGINT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  playing INTEGER NOT NULL DEFAULT 0,
  visits BIGINT NOT NULL DEFAULT 0,
  genre TEXT NOT NULL DEFAULT 'Other',
  subgenre TEXT NOT NULL DEFAULT '',
  image TEXT,
  rating NUMERIC(5,2),
  up_votes BIGINT,
  down_votes BIGINT,
  updated_at TIMESTAMPTZ,
  max_players INTEGER NOT NULL DEFAULT 1,
  creator_id BIGINT,
  creator_type TEXT,
  creator_name TEXT,
  quality_status TEXT NOT NULL DEFAULT 'unverified',
  discovered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  refreshed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS games_playing_idx ON games (playing DESC);
CREATE INDEX IF NOT EXISTS games_visits_idx ON games (visits DESC);
CREATE INDEX IF NOT EXISTS games_genre_idx ON games (genre);
CREATE INDEX IF NOT EXISTS games_updated_idx ON games (updated_at DESC);
CREATE INDEX IF NOT EXISTS games_name_trgm_idx ON games USING GIN (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS games_description_trgm_idx ON games USING GIN (description gin_trgm_ops);

CREATE TABLE IF NOT EXISTS creators (
  creator_id BIGINT NOT NULL,
  creator_type TEXT NOT NULL CHECK (creator_type IN ('User','Group')),
  name TEXT,
  next_page_cursor TEXT,
  exhausted_at TIMESTAMPTZ,
  last_crawled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (creator_id, creator_type)
);

CREATE TABLE IF NOT EXISTS creator_games (
  creator_id BIGINT NOT NULL,
  creator_type TEXT NOT NULL,
  universe_id BIGINT NOT NULL REFERENCES games(universe_id) ON DELETE CASCADE,
  discovered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (creator_id, creator_type, universe_id),
  FOREIGN KEY (creator_id, creator_type) REFERENCES creators(creator_id, creator_type) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS discovery_queue (
  queue_id BIGSERIAL PRIMARY KEY,
  target_type TEXT NOT NULL CHECK (target_type IN ('game','creator')),
  target_id BIGINT NOT NULL,
  creator_type TEXT,
  source TEXT NOT NULL DEFAULT 'unknown',
  priority INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  last_error TEXT,
  UNIQUE NULLS NOT DISTINCT (target_type, target_id, creator_type, source)
);
CREATE INDEX IF NOT EXISTS discovery_queue_ready_idx ON discovery_queue (priority DESC, available_at, queue_id) WHERE completed_at IS NULL;

CREATE TABLE IF NOT EXISTS discovery_cursors (
  source TEXT PRIMARY KEY,
  cursor TEXT,
  session_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_error TEXT
);

CREATE TABLE IF NOT EXISTS player_snapshots (
  universe_id BIGINT NOT NULL REFERENCES games(universe_id) ON DELETE CASCADE,
  sampled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  playing INTEGER NOT NULL,
  visits BIGINT NOT NULL,
  PRIMARY KEY (universe_id, sampled_at)
);
CREATE INDEX IF NOT EXISTS player_snapshots_time_idx ON player_snapshots (sampled_at DESC);

CREATE TABLE IF NOT EXISTS crawl_runs (
  run_id BIGSERIAL PRIMARY KEY,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  source TEXT NOT NULL,
  discovered_count INTEGER NOT NULL DEFAULT 0,
  enriched_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  details JSONB NOT NULL DEFAULT '{}'::jsonb
);
