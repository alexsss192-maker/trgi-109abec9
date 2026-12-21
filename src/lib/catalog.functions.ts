import { createServerFn } from '@tanstack/react-start';
import { readCatalog, readCatalogFromStaticIndex } from './roblox.server';
import type { Catalog, Game } from './catalog';

const emptyCatalog = (error: string): Catalog => ({
  games: [],
  totalCount: 0,
  fetchedAt: null,
  error,
  stale: true,
});

/** Drop placeholder / unusable rows so the UI never shows "Roblox experience 12345". */
function isUsableGame(game: Game): boolean {
  const name = (game.name || '').trim();
  if (!name) return false;
  if (!Number.isSafeInteger(game.id) || game.id <= 0) return false;
  if (!Number.isSafeInteger(game.placeId) || game.placeId <= 0) return false;
  const lower = name.toLowerCase();
  if (/^roblox experience\s*\d+$/.test(lower)) return false;
  if (/^untitled(\s+experience)?$/.test(lower)) return false;
  if (/^experience\s*\d+$/.test(lower)) return false;
  if (/^game\s*\d+$/.test(lower)) return false;
  return true;
}

function sanitizeCatalog(catalog: Catalog): Catalog {
  const games = catalog.games.filter(isUsableGame);
  return {
    ...catalog,
    games,
    totalCount: catalog.totalCount != null ? catalog.totalCount : games.length,
    // If we still have real games, do not surface a blocking error banner.
    error: games.length > 0 ? (catalog.stale ? catalog.error : null) : catalog.error,
  };
}

export const getCatalog = createServerFn({ method: 'GET' }).handler(async (): Promise<Catalog> => {
  // 1. Persisted Lovable Cloud database is the primary source.
  try {
    const { readCatalogFromDatabase } = await import('./database.server');
    const databaseCatalog = await readCatalogFromDatabase();
    const cleaned = sanitizeCatalog(databaseCatalog);
    if (cleaned.games.length > 0) return cleaned;
  } catch (error) {
    console.error('[TRGI] Database catalog read failed; trying live Roblox data.', error);
  }

  // 2. Try current Roblox discovery. readCatalog handles rate limits/timeouts internally.
  try {
    const liveCatalog = await readCatalog();
    const cleaned = sanitizeCatalog(liveCatalog);
    if (cleaned.games.length > 0) return cleaned;
    console.warn('[TRGI] Live Roblox discovery returned no usable game metadata.');
  } catch (error) {
    console.error('[TRGI] Live Roblox discovery failed.', error);
  }

  // 3. Last resort: rehydrate the IDs in the generated static index.
  try {
    const staticCatalog = await readCatalogFromStaticIndex();
    const cleaned = sanitizeCatalog(staticCatalog);
    if (cleaned.games.length > 0) return cleaned;
  } catch (error) {
    console.error('[TRGI] Static Roblox index fallback failed.', error);
  }

  return emptyCatalog('Game data is temporarily unavailable. Please try again shortly.');
});
