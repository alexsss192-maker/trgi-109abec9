import { createFileRoute } from '@tanstack/react-router';
import { isJunkName, isPublicIndexEligible, nextRefreshAt, qualityStatus } from '@/lib/game-quality';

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
  const nullableNonNegative = (v: unknown) => v === null || nonNegative(v);
  const validImage =
    g['image'] === null ||
    (typeof g['image'] === 'string' &&
      g['image'].length <= 2048 &&
      /^https?:\/\//i.test(g['image']));
  return (
    positiveId(g['universe_id']) &&
    positiveId(g['place_id']) &&
    typeof g['name'] === 'string' &&
    g['name'].trim().length > 0 &&
    g['name'].length <= 200 &&
    typeof g['slug'] === 'string' &&
    g['slug'].length > 0 &&
    g['slug'].length <= 240 &&
    typeof g['description'] === 'string' &&
    g['description'].length <= 10000 &&
    nonNegative(g['playing']) &&
    nonNegative(g['visits']) &&
    typeof g['genre'] === 'string' &&
    g['genre'].length <= 100 &&
    typeof g['subgenre'] === 'string' &&
    g['subgenre'].length <= 100 &&
    validImage &&
    (g['rating'] === null ||
      (Number.isFinite(Number(g['rating'])) &&
        Number(g['rating']) >= 0 &&
        Number(g['rating']) <= 100)) &&
    nullableNonNegative(g['up_votes']) &&
    nullableNonNegative(g['down_votes']) &&
    (g['updated_at'] === null ||
      (typeof g['updated_at'] === 'string' && Number.isFinite(Date.parse(g['updated_at'])))) &&
    positiveId(g['max_players']) &&
    (g['creator_id'] === null || positiveId(g['creator_id'])) &&
    (g['creator_type'] === null || g['creator_type'] === 'User' || g['creator_type'] === 'Group') &&
    (g['creator_name'] === null ||
      (typeof g['creator_name'] === 'string' && g['creator_name'].length <= 200))
  );
}

function matchesSecret(expected: string, supplied: string): boolean {
  if (expected.length !== supplied.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++) {
    difference |= expected.charCodeAt(i) ^ supplied.charCodeAt(i);
  }
  return difference === 0;
}

export const Route = createFileRoute('/api/public/ingest')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const expected = process.env['INGEST_SECRET'];
        if (!expected) {
          return Response.json({ error: 'Ingestion endpoint is not configured' }, { status: 503 });
        }
        const supplied = request.headers.get('x-ingest-secret') ?? '';
        if (!matchesSecret(expected, supplied)) {
          return Response.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const contentLength = Number(request.headers.get('content-length') ?? 0);
        if (contentLength > 5_000_000) {
          return Response.json({ error: 'Batch payload is too large' }, { status: 413 });
        }

        let body: unknown;
        try {
          const raw = await request.text();
          if (new TextEncoder().encode(raw).byteLength > 5_000_000) {
            return Response.json({ error: 'Batch payload is too large' }, { status: 413 });
          }
          body = JSON.parse(raw);
        } catch {
          return Response.json({ error: 'Request body must be valid JSON' }, { status: 400 });
        }

        const games = Array.isArray(body)
          ? body
          : body && typeof body === 'object'
            ? (body as { games?: unknown }).games
            : null;
        if (!Array.isArray(games) || games.length < 1 || games.length > 200) {
          return Response.json({ error: 'Send between 1 and 200 games per batch' }, { status: 400 });
        }
        if (!games.every(validGame)) {
          return Response.json({ error: 'One or more game records are invalid' }, { status: 422 });
        }

        const now = new Date();
        const nowIso = now.toISOString();

        // Only persist public-index-eligible games (playing >= 1, not starter places).
        // Zero-player / junk rows are skipped entirely so they never appear in the catalog.
        const rows = (games as IncomingGame[])
          .filter((g) =>
            isPublicIndexEligible({
              name: g.name,
              place_id: Number(g.place_id),
              playing: Number(g.playing),
            }),
          )
          .map((g) => {
            const playing = Number(g.playing);
            const visits = Number(g.visits);
            const place_id = Number(g.place_id);
            const status = qualityStatus({
              name: g.name,
              place_id,
              playing,
              visits,
            });
            return {
              universe_id: Number(g.universe_id),
              place_id,
              name: g.name.trim().slice(0, 200),
              slug: g.slug.slice(0, 240),
              description: g.description.slice(0, 10000),
              playing,
              visits,
              genre: g.genre.slice(0, 100),
              subgenre: g.subgenre.slice(0, 100),
              image: g.image,
              rating: g.rating === null ? null : Number(g.rating),
              up_votes: g.up_votes === null ? null : Number(g.up_votes),
              down_votes: g.down_votes === null ? null : Number(g.down_votes),
              updated_at: g.updated_at,
              max_players: Number(g.max_players),
              creator_id: g.creator_id === null ? null : Number(g.creator_id),
              creator_type: g.creator_type,
              creator_name: g.creator_name,
              quality_status: status,
              last_seen_at: nowIso,
              refreshed_at: nowIso,
              next_refresh_at: nextRefreshAt(playing, now),
            };
          })
          .filter((r) => r.quality_status !== 'rejected' && r.playing >= 1);

        if (!rows.length) {
          return Response.json({
            ok: true,
            received: games.length,
            upserted: 0,
            rejected: games.length,
            reason: 'all rows filtered (need playing >= 1, non-starter name)',
          });
        }

        try {
          const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
          const { error } = await supabaseAdmin.from('games').upsert(rows, {
            onConflict: 'universe_id',
          });
          if (error) {
            console.error('[TRGI ingest] Supabase upsert failed:', error.message);
            return Response.json({ error: 'Database write failed' }, { status: 502 });
          }
          return Response.json({
            ok: true,
            received: games.length,
            upserted: rows.length,
            rejected: games.length - rows.length,
          });
        } catch (error) {
          console.error('[TRGI ingest] Endpoint failure:', error);
          return Response.json({ error: 'Ingestion service unavailable' }, { status: 503 });
        }
      },
    },
  },
});
