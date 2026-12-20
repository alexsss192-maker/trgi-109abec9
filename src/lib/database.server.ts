import { neon } from '@neondatabase/serverless';
import type { Catalog, Game } from './catalog';

type DbGame = {
  universe_id: string | number; place_id: string | number | null; name: string; slug: string;
  description: string; playing: number; visits: string | number; genre: string; subgenre: string;
  image: string | null; rating: string | number | null; up_votes: string | number | null;
  down_votes: string | number | null; updated_at: string | null; max_players: number;
};

export async function readCatalogFromDatabase(databaseUrl: string): Promise<Catalog> {
  const sql = neon(databaseUrl);
  const [rawRows, countRows] = await Promise.all([sql`
    SELECT universe_id, place_id, name, slug, description, playing, visits, genre, subgenre,
           image, rating, up_votes, down_votes, updated_at, max_players
    FROM games
    WHERE quality_status <> 'rejected'
    ORDER BY playing DESC, visits DESC
    LIMIT 50000
  `, sql`SELECT COUNT(*)::int AS total FROM games WHERE quality_status <> 'rejected'`]);
  const rows = rawRows as DbGame[];
  const totalCount = Number((countRows as {total:number}[])[0]?.total ?? rows.length);

  const games: Game[] = rows.map(row => ({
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
    rating: row.rating === null ? null : Number(row.rating),
    upVotes: row.up_votes === null ? null : Number(row.up_votes),
    downVotes: row.down_votes === null ? null : Number(row.down_votes),
    updated: row.updated_at ?? '',
    maxPlayers: Number(row.max_players ?? 1),
  }));

  return { games, totalCount, fetchedAt: new Date().toISOString(), error: null, stale: false };
}
