import { slugify, type Catalog, type Game } from './catalog';
import { discoveredUniverseIds } from './roblox-index.generated';

// The generated ID set is persisted and expanded by the scheduled GitHub Actions crawler.
let cache: Catalog | null = null;
let pending: Promise<Catalog> | null = null;

async function request(url: string) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(20000),
      });
      if (response.ok) return await response.json();
      const retryable = response.status === 429 || response.status >= 500;
      const error = new Error(`Roblox returned ${response.status}`);
      if (!retryable) throw error;
      lastError = error;
      const retryAfter = Number(response.headers.get('retry-after'));
      const delay = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(retryAfter * 1000, 15000)
        : Math.min(1000 * 2 ** attempt, 12000);
      await new Promise(resolve => setTimeout(resolve, delay));
    } catch (error) {
      lastError = error;
      if (attempt === 5) break;
      await new Promise(resolve => setTimeout(resolve, Math.min(750 * 2 ** attempt, 10000)));
    }
  }
  throw lastError ?? new Error('Roblox API request failed after retries');
}

function collectIds(value: unknown, ids: Set<number>) {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) collectIds(item, ids);
    return;
  }
  const record = value as Record<string, unknown>;
  for (const key of ['universeId', 'universeID', 'universe_id']) {
    const id = Number(record[key]);
    if (Number.isSafeInteger(id) && id > 0) ids.add(id);
  }
  for (const child of Object.values(record)) {
    if (child && typeof child === 'object') collectIds(child, ids);
  }
}

async function discoverUniverseIds() {
  // Use the persisted index as the reliable baseline. Live Discover feeds are
  // intentionally not required for page rendering because they can rate-limit.
  return [...new Set(discoveredUniverseIds)];
}

async function load(): Promise<Catalog> {
  try {
    const universeIds = await discoverUniverseIds();
    const chunks: number[][] = [];
    for (let i = 0; i < universeIds.length; i += 10) chunks.push(universeIds.slice(i, i + 10));
    const settled: PromiseSettledResult<Game[]>[] = [];
    for (const ids of chunks) {
      try {
        const games = await (async () => {
      const csv = ids.join(',');
      const [details, images, votes] = await Promise.all([
        request(`https://games.roblox.com/v1/games?universeIds=${csv}`),
        request(`https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=${csv}&countPerUniverse=1&defaults=false&size=768x432&format=Webp&isCircular=false`).catch(() => ({ data: [] })),
        request(`https://games.roblox.com/v1/games/votes?universeIds=${csv}`).catch(() => ({ data: [] })),
      ]);
      type Raw = { id: number; rootPlaceId: number; name: string; description: string; playing: number; visits: number; genre: string; genre_l1?: string; genre_l2?: string; updated: string; maxPlayers: number };
      type Image = { universeId: number; thumbnails?: { state: string; imageUrl: string }[] };
      type Votes = { id: number; upVotes: number; downVotes: number };
      return (details.data as Raw[]).map(g => {
        const image = (images.data as Image[]).find(item => item.universeId === g.id)?.thumbnails?.find(item => item.state === 'Completed')?.imageUrl ?? null;
        const vote = (votes.data as Votes[]).find(item => item.id === g.id);
        const total = vote ? vote.upVotes + vote.downVotes : 0;
        return {
          id: g.id, placeId: g.rootPlaceId, name: g.name,
          slug: `${slugify(g.name)}-${g.id}`, description: g.description ?? '',
          playing: g.playing ?? 0, visits: g.visits ?? 0,
          genre: g.genre_l1 || g.genre || 'Other', subgenre: g.genre_l2 || '',
          updated: g.updated ?? '', maxPlayers: g.maxPlayers ?? 1, image,
          rating: vote && total > 0 ? Math.round(vote.upVotes / total * 100) : null,
          upVotes: vote?.upVotes ?? null, downVotes: vote?.downVotes ?? null,
        } satisfies Game;
      });
        })();
        settled.push({ status: 'fulfilled', value: games });
      } catch (reason) {
        settled.push({ status: 'rejected', reason });
        console.error('Roblox game batch failed', reason);
      }
    }
    const results = settled.filter((result): result is PromiseFulfilledResult<Game[]> => result.status === 'fulfilled').map(result => result.value);
    if (!results.length) {
      const failed = settled.find((result): result is PromiseRejectedResult => result.status === 'rejected');
      throw failed?.reason ?? new Error('Roblox did not return any game batches');
    }
    const games = results.flat().filter((game, index, all) => all.findIndex(other => other.id === game.id) === index);
    if (!games.length) throw new Error('Roblox returned no experience details');
    cache = { games, fetchedAt: new Date().toISOString(), error: null, stale: false };
    return cache;
  } catch (error) {
    console.error('Roblox catalog refresh failed', error);
    return cache
      ? { ...cache, stale: true, error: 'Roblox is temporarily unavailable. Showing the last successful catalog refresh.' }
      : { games: [], fetchedAt: null, stale: false, error: 'Roblox is temporarily unavailable. Please try again shortly.' };
  }
}

export async function readCatalog(): Promise<Catalog> {
  if (cache?.fetchedAt && Date.now() - Date.parse(cache.fetchedAt) < 60000) return cache;
  if (pending) return pending;
  pending = load();
  try { return await pending; } finally { pending = null; }
}
