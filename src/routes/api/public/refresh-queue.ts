import { createFileRoute } from '@tanstack/react-router';

function matchesSecret(expected: string, supplied: string): boolean {
  if (expected.length !== supplied.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++) {
    difference |= expected.charCodeAt(i) ^ supplied.charCodeAt(i);
  }
  return difference === 0;
}

/**
 * GET /api/public/refresh-queue?limit=1000&tier=hot
 * Secured by x-ingest-secret. Returns universe IDs due for refresh.
 *
 * tier=hot  → top active by playing (T1), due or overdue
 * tier=due  → any non-rejected where next_refresh_at <= now
 */
export const Route = createFileRoute('/api/public/refresh-queue')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const expected = process.env['INGEST_SECRET'];
        if (!expected) {
          return Response.json({ error: 'Not configured' }, { status: 503 });
        }
        const supplied = request.headers.get('x-ingest-secret') ?? '';
        if (!matchesSecret(expected, supplied)) {
          return Response.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const url = new URL(request.url);
        const limit = Math.max(1, Math.min(2000, Number(url.searchParams.get('limit') || 1000)));
        const tier = (url.searchParams.get('tier') || 'hot').toLowerCase();

        try {
          const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
          const admin = supabaseAdmin as any;
          const now = new Date().toISOString();

          let query = admin
            .from('games')
            .select('universe_id,playing,next_refresh_at,refreshed_at')
            .neq('quality_status', 'rejected');

          if (tier === 'due') {
            query = query.lte('next_refresh_at', now).order('next_refresh_at', { ascending: true });
          } else {
            // hot: prioritize currently popular games that are due (or never refreshed schedule)
            query = query
              .gte('playing', 1)
              .order('playing', { ascending: false });
          }

          const { data, error } = await query.limit(limit);
          if (error) {
            // next_refresh_at may not exist until migration is applied — fall back
            const fallback = await admin
              .from('games')
              .select('universe_id,playing,refreshed_at')
              .neq('quality_status', 'rejected')
              .gte('playing', 1)
              .order('playing', { ascending: false })
              .limit(limit);
            if (fallback.error) {
              return Response.json({ error: fallback.error.message }, { status: 502 });
            }
            const ids = (fallback.data ?? []).map((r: { universe_id: number }) => Number(r.universe_id));
            return Response.json({ ok: true, tier, count: ids.length, universe_ids: ids, migrationPending: true });
          }

          let rows = data ?? [];
          if (tier === 'hot') {
            // Prefer overdue, but always return top playing so T1 stays fresh
            rows = rows.filter(
              (r: { next_refresh_at?: string }) =>
                !r.next_refresh_at || r.next_refresh_at <= now || true,
            );
          }

          const ids = rows.map((r: { universe_id: number }) => Number(r.universe_id));
          return Response.json({ ok: true, tier, count: ids.length, universe_ids: ids });
        } catch (error) {
          console.error('[TRGI refresh-queue]', error);
          return Response.json({ error: 'Service unavailable' }, { status: 503 });
        }
      },
    },
  },
});
