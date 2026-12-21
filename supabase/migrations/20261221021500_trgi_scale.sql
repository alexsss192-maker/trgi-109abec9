-- Scale support: tiered refresh + quality indexes
CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE games
  ADD COLUMN IF NOT EXISTS next_refresh_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS games_next_refresh_idx
  ON games (next_refresh_at ASC)
  WHERE quality_status IS DISTINCT FROM 'rejected';

CREATE INDEX IF NOT EXISTS games_quality_playing_idx
  ON games (quality_status, playing DESC);

CREATE INDEX IF NOT EXISTS games_slug_idx
  ON games (slug);

-- Backfill: hot games refresh sooner
UPDATE games SET next_refresh_at = NOW() + INTERVAL '15 minutes'
WHERE playing >= 1000 AND quality_status IS DISTINCT FROM 'rejected';

UPDATE games SET next_refresh_at = NOW() + INTERVAL '4 hours'
WHERE playing >= 50 AND playing < 1000 AND quality_status IS DISTINCT FROM 'rejected';

UPDATE games SET next_refresh_at = NOW() + INTERVAL '24 hours'
WHERE playing >= 1 AND playing < 50 AND quality_status IS DISTINCT FROM 'rejected';

UPDATE games SET next_refresh_at = NOW() + INTERVAL '7 days'
WHERE playing < 1 AND quality_status IS DISTINCT FROM 'rejected';
