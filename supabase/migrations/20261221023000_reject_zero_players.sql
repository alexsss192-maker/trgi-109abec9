-- Hide zero-player and starter-like rows from the public index
UPDATE games
SET quality_status = 'rejected',
    next_refresh_at = NOW() + INTERVAL '30 days'
WHERE playing < 1
   OR quality_status IS DISTINCT FROM 'rejected'
      AND (
        name ~* '^untitled'
        OR name ~* '^place\s*[0-9]*$'
        OR name ~* '^place1$'
        OR name ~* '^baseplate$'
        OR name ~* '^my place$'
        OR name ~* '^starter place$'
        OR name ~* '''s place$'
        OR name ~* '’s place$'
      );

-- Keep only active/verified visible; zero players are rejected above
UPDATE games
SET quality_status = 'rejected'
WHERE playing < 1;
