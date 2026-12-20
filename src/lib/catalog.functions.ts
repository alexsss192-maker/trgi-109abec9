import { createServerFn } from '@tanstack/react-start';
import { readCatalog, readCatalogFromStaticIndex } from './roblox.server';
import type { Catalog } from './catalog';

const emptyCatalog = (error: string): Catalog => ({
  games: [],
  totalCount: 0,
  fetchedAt: null,
  error,
  stale: true,
});

export const getCatalog = createServerFn({ method: 'GET' }).handler(async (): Promise<Catalog> => {
  // 1. Persisted Lovable Cloud database is the primary source.
  try {
    const { readCatalogFromDatabase } = await import('./database.server');
    const databaseCatalog = await readCatalogFromDatabase();
    if (databaseCatalog.games.length > 0) return databaseCatalog;
  } catch (error) {
    console.error('[TRGI] Database catalog read failed; trying live Roblox data.', error);
  }

  // 2. Try current Roblox discovery. readCatalog handles rate limits/timeouts internally.
  try {
    const liveCatalog = await readCatalog();
    if (liveCatalog.games.length > 0) return liveCatalog;
    console.warn('[TRGI] Live Roblox discovery returned no usable game metadata.');
  } catch (error) {
    console.error('[TRGI] Live Roblox discovery failed.', error);
  }

  // 3. Last resort: rehydrate the IDs in the generated static index.
  // The generated file contains IDs, not cached names/descriptions, so Roblox must
  // still return basic metadata. Failure here is handled as an empty catalog, not RouteError.
  try {
    const staticCatalog = await readCatalogFromStaticIndex();
    if (staticCatalog.games.length > 0) return staticCatalog;
  } catch (error) {
    console.error('[TRGI] Static Roblox index fallback failed.', error);
  }

  return emptyCatalog('Game data is temporarily unavailable. Please try again shortly.');
});
