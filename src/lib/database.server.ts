import { supabaseAdmin } from '@/integrations/supabase/client.server';
import type { Catalog, Game } from './catalog';

type DbGame = {
  universe_id: number | string;
  place_id: number | string | null;
  name: string;
  slug: string;
  description: string | null;
  playing: number | null;
  visits: number | string | null;
  genre: string | null;
  subgenre: string | null;
  image: string | null;
  rating: number | string | null;
  up_votes: number | string | null;
  down_votes: number | string | null;
  updated_at: string | null;
  max_players: number | null;
};

const PAGE_SIZE = 1000;
const MAX_CATALOG_ROWS = 50000;

function mapRow(row: DbGame): Game {
  return {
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
  };
}

/** Public catalog: non-rejected AND currently has players. */
function publicGamesQuery(admin: any) {
  return admin
    .from('games')
    .neq('quality_status', 'rejected')
    .gt('playing', 0);
}

export async function readCatalogFromDatabase(): Promise<Catalog> {
  const admin = supabaseAdmin as any;
  const countResult = await publicGamesQuery(admin).select('universe_id', {
    count: 'exact',
    head: true,
  });
  if (countResult.error) throw new Error(`Supabase catalog count failed: ${countResult.error.message}`);
  const totalCount = Number(countResult.count ?? 0);
  const rows: DbGame[] = [];
  for (let from = 0; from < Math.min(totalCount, MAX_CATALOG_ROWS); from += PAGE_SIZE) {
    const to = Math.min(from + PAGE_SIZE - 1, MAX_CATALOG_ROWS - 1);
    const result = await publicGamesQuery(admin)
      .select(
        'universe_id,place_id,name,slug,description,playing,visits,genre,subgenre,image,rating,up_votes,down_votes,updated_at,max_players',
      )
      .order('playing', { ascending: false })
      .order('visits', { ascending: false })
      .range(from, to);
    if (result.error) throw new Error(`Supabase catalog query failed: ${result.error.message}`);
    rows.push(...((result.data ?? []) as DbGame[]));
  }
  return {
    games: rows.map(mapRow).filter((g) => g.playing >= 1),
    totalCount,
    fetchedAt: new Date().toISOString(),
    error: null,
    stale: false,
  };
}

export async function searchCatalogPage(opts: {
  q?: string;
  genre?: string;
  sort?: string;
  limit?: number;
  offset?: number;
}): Promise<{ games: Game[]; totalCount: number }> {
  const admin = supabaseAdmin as any;
  const limit = Math.max(1, Math.min(100, opts.limit ?? 48));
  const offset = Math.max(0, opts.offset ?? 0);

  let query = publicGamesQuery(admin).select(
    'universe_id,place_id,name,slug,description,playing,visits,genre,subgenre,image,rating,up_votes,down_votes,updated_at,max_players',
    { count: 'exact' },
  );

  if (opts.genre) query = query.eq('genre', opts.genre);
  if (opts.q?.trim()) {
    const q = opts.q.trim().replace(/%/g, '');
    query = query.or(`name.ilike.%${q}%,description.ilike.%${q}%`);
  }

  const sort = opts.sort || 'playing';
  if (sort === 'visits') query = query.order('visits', { ascending: false });
  else if (sort === 'rating') query = query.order('rating', { ascending: false, nullsFirst: false });
  else if (sort === 'updated') query = query.order('updated_at', { ascending: false, nullsFirst: false });
  else query = query.order('playing', { ascending: false });

  const { data, error, count } = await query.range(offset, offset + limit - 1);
  if (error) throw new Error(error.message);
  return {
    games: ((data ?? []) as DbGame[]).map(mapRow).filter((g) => g.playing >= 1),
    totalCount: Number(count ?? 0),
  };
}
