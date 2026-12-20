import { createFileRoute } from '@tanstack/react-router';

type IncomingGame = {
  universe_id: number;
  place_id: number;
  name: string;
  slug: string;
  description: string;
  playing: number;
  visits: number;
  genre: string;
  subgenre: string;
  image: string | null;
  rating: number | null;
  up_votes: number | null;
  down_votes: number | null;
  updated_at: string | null;
  max_players: number;
  creator_id: number | null;
  creator_type: 'User' | 'Group' | null;
  creator_name: string | null;
};

function validGame(value: unknown): value is IncomingGame {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const g = value as Record<string, unknown>;
  const positiveId = (v: unknown) => Number.isSafeInteger(Number(v)) && Number(v) > 0;
  const nonNegative = (v: unknown) => Number.isFinite(Number(v)) && Number(v) >= 0;
  return positiveId(g['universe_id']) && positiveId(g['place_id']) &&
    typeof g['name'] === 'string' && g['name'].length > 0 && g['name'].length <= 200 &&
    typeof g['slug'] === 'string' && g['slug'].length > 0 && g['slug'].length <= 240 &&
    typeof g['description'] === 'string' && g['description'].length <= 10000 &&
    nonNegative(g['playing']) && nonNegative(g['visits']) &&
    typeof g['genre'] === 'string' && g['genre'].length <= 100 &&
    typeof g['subgenre'] === 'string' && g['subgenre'].length <= 100 &&
    (g['image'] === null || (typeof g['image'] === 'string' && g['image'].length <= 2048)) &&
    (g['rating'] === null || (Number.isFinite(Number(g['rating'])) && Number(g['rating']) >= 0 && Number(g['rating']) <= 100)) &&
    (g['up_votes'] === null || nonNegative(g['up_votes'])) &&
    (g['down_votes'] === null || nonNegative(g['down_votes'])) &&
    (g['updated_at'] === null || (typeof g['updated_at'] === 'string' && Number.isFinite(Date.parse(g['updated_at'])))) &&
    positiveId(g['max_players']) &&
    (g['creator_id'] === null || positiveId(g['creator_id'])) &&
    (g['creator_type'] === null || g['creator_type'] === 'User' || g['creator_type'] === 'Group') &&
    (g['creator_name'] === null || (typeof g['creator_name'] === 'string' && g['creator_name'].length <= 200));
}

export const Route = createFileRoute('/api/public/ingest')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const expected = process.env['INGEST_SECRET'];
        if (!expected) return Response.json({ error: 'Ingestion endpoint is not configured' }, { status: 503 });
        const supplied = request.headers.get('x-ingest-secret') ?? '';
        if (supplied.length !== expected.length ||
            ![...expected].reduce((ok, char, i) => ok & (char.charCodeAt(0) === (supplied.charCodeAt(i) || 0) ? 1 : 0), 1)) {
          return Response.json({ error: 'Unauthorized' }, { status: 401 });
        }

        let body: unknown;
        try { body = await request.json(); }
        catch { return Response.json({ error: 'Request body must be valid JSON' }, { status: 400 }); }

        const games = Array.isArray(body) ? body : (body && typeof body === 'object' ? (body as { games?: unknown }).games : null);
        if (!Array.isArray(games) || games.length < 1 || games.length > 200) {
          return Response.json({ error: 'Send between 1 and 200 games per batch' }, { status: 400 });
        }
        if (!games.every(validGame)) return Response.json({ error: 'One or more game records are invalid' }, { status: 422 });

        const now = new Date().toISOString();
        const rows = games.map((g: IncomingGame) => ({
          ...g,
          universe_id: Number(g.universe_id), place_id: Number(g.place_id),
          playing: Number(g.playing), visits: Number(g.visits), max_players: Number(g.max_players),
          rating: g.rating === null ? null : Number(g.rating),
          up_votes: g.up_votes === null ? null : Number(g.up_votes),
          down_votes: g.down_votes === null ? null : Number(g.down_votes),
          creator_id: g.creator_id === null ? null : Number(g.creator_id),
          quality_status: Number(g.playing) > 0 ? 'active' : Number(g.visits) > 1000 ? 'established' : 'unverified',
          last_seen_at: now,
          refreshed_at: now,
        }));

        try {
          const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
          // PostgREST upsert uses the unique universe_id constraint for one bulk conflict-aware write.
          const { error } = await supabaseAdmin.from('games').upsert(rows, { onConflict: 'universe_id' });
          if (error) {
            console.error('[TRGI ingest] Supabase upsert failed:', error.message);
            return Response.json({ error: 'Database write failed' }, { status: 502 });
          }
          return Response.json({ ok: true, received: rows.length, upserted: rows.length });
        } catch (error) {
          console.error('[TRGI ingest] Endpoint failure:', error);
          return Response.json({ error: 'Ingestion service unavailable' }, { status: 503 });
        }
      },
    },
  },
});
