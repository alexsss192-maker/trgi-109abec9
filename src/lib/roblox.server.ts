import { slugify, type Catalog, type Game } from './catalog';
import { discoveredUniverseIds } from './roblox-index.generated';

// The generated ID set is persisted and expanded by the scheduled GitHub Actions crawler.
const defaultSortIds = ['top-playing-now','top-trending','up-and-coming','top-revisited','fun-with-friends'];
const sessionId = crypto.randomUUID();
let cache: Catalog | null = null;
let pending: Promise<Catalog> | null = null;

async function request(url: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(15000),
      });
      if (response.ok) return await response.json();
      if (response.status !== 429 && response.status < 500) throw new Error(`Roblox returned ${response.status}`);
    } catch (error) {
      if (attempt === 2) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 350 * (attempt + 1)));
  }
  throw new Error('Roblox discovery is temporarily unavailable');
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

function collectSortIds(value: unknown, ids: Set<string>) {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) collectSortIds(item, ids);
    return;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.sortId === 'string' && record.sortId.length < 100) ids.add(record.sortId);
  for (const child of Object.values(record)) {
    if (child && typeof child === 'object') collectSortIds(child, ids);
  }
}

async function discoverUniverseIds() {
  const ids = new Set<number>(discoveredUniverseIds);
  const sortsTask = (async () => {
    const sorts = await request(`https://apis.roblox.com/explore-api/v1/get-sorts?sessionId=${sessionId}&device=computer&country=all`);
    const sortIds = new Set<string>(defaultSortIds);
    collectSortIds(sorts, sortIds);
    const selectedSorts = [...sortIds].slice(0, 20);
    const contents = await Promise.allSettled(selectedSorts.map(sortId =>
      request(`https://apis.roblox.com/explore-api/v1/get-sort-content?sessionId=${sessionId}&sortId=${encodeURIComponent(sortId)}&device=computer&country=all`)
    ));
    for (const result of contents) {
      if (result.status === 'fulfilled') collectIds(result.value, ids);
    }
  })();
  const sortsResult = await Promise.allSettled([sortsTask]);
  if (sortsResult[0]?.status === 'rejected') console.error('Roblox Discover feed unavailable', sortsResult[0].reason);
  return [...ids];
}

async function load(): Promise<Catalog> {
  try {
    const universeIds = await discoverUniverseIds();
    const chunks: number[][] = [];
    for (let i = 0; i < universeIds.length; i += 50) chunks.push(universeIds.slice(i, i + 50));
    const settled = await Promise.allSettled(chunks.map(async ids => {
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
    }));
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
