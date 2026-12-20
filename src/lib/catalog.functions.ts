import { createServerFn } from '@tanstack/react-start';
import { readCatalog } from './roblox.server';
import type { Catalog } from './catalog';

const emptyCatalog = (error: string): Catalog => ({
  games: [],
  totalCount: 0,
  fetchedAt: null,
  error,
  stale: true,
});

export const getCatalog = createServerFn({ method: 'GET' }).handler(async (): Promise<Catalog> => {
  // Prefer persisted metadata: it remains available even when Roblox is rate-limiting.
  try {
    const { readCatalogFromDatabase } = await import('./database.server');
    const databaseCatalog = await readCatalogFromDatabase();
    if (databaseCatalog.games.length > 0) return databaseCatalog;
  } catch (error) {
    console.error('[TRGI] Database catalog read failed; trying Roblox discovery.', error);
  }

  try {
    const liveCatalog = await readCatalog();
    if (liveCatalog.games.length > 0) return liveCatalog;
    console.warn('[TRGI] Roblox discovery returned no usable game metadata.');
    return emptyCatalog(liveCatalog.error ?? 'Game data is temporarily unavailable. Please try again shortly.');
  } catch (error) {
    console.error('[TRGI] Roblox discovery failed.', error);
    return emptyCatalog('Game data is temporarily unavailable. Please try again shortly.');
  }
});
