import { supabaseAdmin } from '@/integrations/supabase/client.server';
import type { Catalog, Game } from './catalog';

type DbGame = {
  universe_id: number | string; place_id: number | string | null; name: string; slug: string;
  description: string | null; playing: number | null; visits: number | string | null;
  genre: string | null; subgenre: string | null; image: string | null;
  rating: number | string | null; up_votes: number | string | null; down_votes: number | string | null;
  updated_at: string | null; max_players: number | null;
};

const PAGE_SIZE = 1000;
const MAX_CATALOG_ROWS = 50000;

export async function readCatalogFromDatabase(): Promise<Catalog> {
  const admin = supabaseAdmin as any;
  const countResult = await admin.from('games').select('universe_id', { count: 'exact', head: true }).neq('quality_status', 'rejected');
  if (countResult.error) throw new Error(`Supabase catalog count failed: ${countResult.error.message}`);
  const totalCount = Number(countResult.count ?? 0);
  const rows: DbGame[] = [];
  for (let from = 0; from < Math.min(totalCount, MAX_CATALOG_ROWS); from += PAGE_SIZE) {
    const to = Math.min(from + PAGE_SIZE - 1, MAX_CATALOG_ROWS - 1);
    const result = await admin.from('games')
      .select('universe_id,place_id,name,slug,description,playing,visits,genre,subgenre,image,rating,up_votes,down_votes,updated_at,max_players')
      .neq('quality_status', 'rejected')
      .order('playing', { ascending: false }).order('visits', { ascending: false }).range(from, to);
    if (result.error) throw new Error(`Supabase catalog query failed: ${result.error.message}`);
    rows.push(...(result.data ?? []) as DbGame[]);
  }
  const games: Game[] = rows.map(row => ({
    id:Number(row.universe_id), placeId:Number(row.place_id ?? 0), name:row.name, slug:row.slug,
    description:row.description ?? '', playing:Number(row.playing ?? 0), visits:Number(row.visits ?? 0),
    genre:row.genre ?? 'Other', subgenre:row.subgenre ?? '', image:row.image,
    rating:row.rating == null ? null : Number(row.rating), upVotes:row.up_votes == null ? null : Number(row.up_votes),
    downVotes:row.down_votes == null ? null : Number(row.down_votes), updated:row.updated_at ?? '',
    maxPlayers:Number(row.max_players ?? 1),
  }));
  return { games, totalCount, fetchedAt:new Date().toISOString(), error:null, stale:false };
}
