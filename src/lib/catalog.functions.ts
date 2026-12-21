import { createServerFn } from '@tanstack/react-start';
import { readCatalog, readCatalogFromStaticIndex } from './roblox.server';
import { isJunkName } from './game-quality';
import type { Catalog, Game } from './catalog';

const emptyCatalog = (error: string): Catalog => ({
  games: [],
  totalCount: 0,
  fetchedAt: null,
  error,
  stale: true,
});

/** Only real experiences that currently have players. */
function isUsableGame(game: Game): boolean {
  if (!Number.isSafeInteger(game.id) || game.id <= 0) return false;
  if (!Number.isSafeInteger(game.placeId) || game.placeId <= 0) return false;
  if (Number(game.playing) < 1) return false;
  if (isJunkName(game.name || '')) return false;
  return true;
}

function sanitizeCatalog(catalog: Catalog): Catalog {
  const games = catalog.games.filter(isUsableGame);
  return {
    ...catalog,
    games,
    totalCount: catalog.totalCount != null ? Math.max(catalog.totalCount, games.length) : games.length,
    error: games.length > 0 ? (catalog.stale ? catalog.error : null) : catalog.error,
  };
}

export const getCatalog = createServerFn({ method: 'GET' }).handler(async (): Promise<Catalog> => {
  try {
    const { readCatalogFromDatabase } = await import('./database.server');
    const databaseCatalog = await readCatalogFromDatabase();
    const cleaned = sanitizeCatalog(databaseCatalog);
    if (cleaned.games.length >= 50) return cleaned;
    if (cleaned.games.length > 0) {
      try {
        const liveCatalog = await readCatalog();
        const live = sanitizeCatalog(liveCatalog);
        if (live.games.length > cleaned.games.length) {
          const byId = new Map<number, Game>();
          for (const g of cleaned.games) byId.set(g.id, g);
          for (const g of live.games) if (!byId.has(g.id)) byId.set(g.id, g);
          const merged = [...byId.values()]
            .filter(isUsableGame)
            .sort((a, b) => b.playing - a.playing || b.visits - a.visits);
          return {
            games: merged,
            totalCount: merged.length,
            fetchedAt: new Date().toISOString(),
            error: null,
            stale: false,
          };
        }
        return cleaned;
      } catch {
        return cleaned;
      }
    }
  } catch (error) {
    console.error('[TRGI] Database catalog read failed; trying live Roblox data.', error);
  }

  try {
    const liveCatalog = await readCatalog();
    const cleaned = sanitizeCatalog(liveCatalog);
    if (cleaned.games.length > 0) return cleaned;
    console.warn('[TRGI] Live Roblox discovery returned no usable game metadata.');
  } catch (error) {
    console.error('[TRGI] Live Roblox discovery failed.', error);
  }

  try {
    const staticCatalog = await readCatalogFromStaticIndex();
    const cleaned = sanitizeCatalog(staticCatalog);
    if (cleaned.games.length > 0) return cleaned;
  } catch (error) {
    console.error('[TRGI] Static Roblox index fallback failed.', error);
  }

  return emptyCatalog('Game data is temporarily unavailable. Please try again shortly.');
});
