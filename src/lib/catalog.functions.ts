import { createServerFn } from '@tanstack/react-start';
import { readCatalog } from './roblox.server';
import { discoveredUniverseIds } from './roblox-index.generated';
import type { Catalog, Game } from './catalog';

function staticSeedCatalog(): Catalog {
  const games: Game[] = discoveredUniverseIds.map(id => ({
    id, placeId: 0, name: `Roblox experience ${id}`, slug: `experience-${id}`,
    description: 'Experience details are temporarily unavailable. Try again later.',
    playing: 0, visits: 0, genre: 'Other', subgenre: '', image: null,
    rating: null, upVotes: null, downVotes: null, updated: '', maxPlayers: 1,
  }));
  return {
    games, totalCount: games.length, fetchedAt: null,
    error: 'Live game data is temporarily unavailable. Showing the locally bundled seed index.',
    stale: true,
  };
}

export const getCatalog = createServerFn({ method: 'GET' }).handler(async (): Promise<Catalog> => {
  try {
    const { readCatalogFromDatabase } = await import('./database.server');
    const databaseCatalog = await readCatalogFromDatabase();
    if (databaseCatalog.games.length > 0) return databaseCatalog;
    console.warn('[TRGI] Supabase catalog is empty; trying live Roblox discovery.');
  } catch (error) {
    console.error('[TRGI] Supabase catalog read failed; trying live Roblox discovery.', error);
  }

  try {
    const liveCatalog = await readCatalog();
    if (liveCatalog.games.length > 0) return liveCatalog;
    console.warn('[TRGI] Live Roblox discovery returned no games; using static seed catalog.');
  } catch (error) {
    console.error('[TRGI] Live Roblox discovery failed; using static seed catalog.', error);
  }

  return staticSeedCatalog();
});
