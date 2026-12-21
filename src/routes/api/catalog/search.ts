import { createFileRoute } from '@tanstack/react-router';

/**
 * GET /api/catalog/search?q=&genre=&sort=playing&limit=48&cursor=
 * Server-side paginated catalog — do not download the full table to the browser.
 * cursor format: "{playing}_{universe_id}" keyset pagination.
 */
export const Route = createFileRoute('/api/catalog/search')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const q = (url.searchParams.get('q') || '').trim().slice(0, 120);
        const genre = (url.searchParams.get('genre') || '').trim().slice(0, 60);
        const sort = (url.searchParams.get('sort') || 'playing').toLowerCase();
        const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit') || 48)));
        const cursor = (url.searchParams.get('cursor') || '').trim();

        try {
          const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
          const admin = supabaseAdmin as any;

          let query = admin
            .from('games')
            .select(
              'universe_id,place_id,name,slug,description,playing,visits,genre,subgenre,image,rating,up_votes,down_votes,updated_at,max_players',
              { count: 'exact' },
            )
            .neq('quality_status', 'rejected');

          if (genre) query = query.eq('genre', genre);
          if (q) {
            // Prefer ilike; pg_trgm helps when available
            query = query.or(`name.ilike.%${q}%,description.ilike.%${q}%`);
          }

          if (sort === 'visits') query = query.order('visits', { ascending: false });
          else if (sort === 'rating') query = query.order('rating', { ascending: false, nullsFirst: false });
          else if (sort === 'updated') query = query.order('updated_at', { ascending: false, nullsFirst: false });
          else query = query.order('playing', { ascending: false });

          query = query.order('universe_id', { ascending: false });

          // Keyset cursor: playing_universeId (or visits_universeId)
          if (cursor) {
            const [scoreStr, idStr] = cursor.split('_');
            const score = Number(scoreStr);
            const id = Number(idStr);
            if (Number.isFinite(score) && Number.isSafeInteger(id)) {
              if (sort === 'visits') {
                query = query.or(`visits.lt.${score},and(visits.eq.${score},universe_id.lt.${id})`);
              } else {
                query = query.or(`playing.lt.${score},and(playing.eq.${score},universe_id.lt.${id})`);
              }
            }
          }

          const { data, error, count } = await query.limit(limit);
          if (error) {
            return Response.json({ error: error.message }, { status: 502 });
          }

          const games = (data ?? []).map((row: any) => ({
            id: Number(row.universe_id),
            placeId: Number(row.place_id ?? 0),
            name: row.name,
            slug: row.slug,
            description: row.description ?? '',
            playing: Number(row.playing ?? 0),
            visits: Number(row.visits ?? 0),
            genre: row.genre ?? 'Other',
            subgenre: row.subgenre ?? '',
            image: row.image,
            rating: row.rating == null ? null : Number(row.rating),
            upVotes: row.up_votes == null ? null : Number(row.up_votes),
            downVotes: row.down_votes == null ? null : Number(row.down_votes),
            updated: row.updated_at ?? '',
            maxPlayers: Number(row.max_players ?? 1),
          }));

          const last = games[games.length - 1];
          const nextCursor = last
            ? `${sort === 'visits' ? last.visits : last.playing}_${last.id}`
            : null;

          return Response.json({
            games,
            totalCount: count ?? games.length,
            nextCursor: games.length >= limit ? nextCursor : null,
            fetchedAt: new Date().toISOString(),
          });
        } catch (error) {
          console.error('[TRGI catalog search]', error);
          return Response.json({ error: 'Catalog unavailable' }, { status: 503 });
        }
      },
    },
  },
});
