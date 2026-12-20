import { slugify, type Catalog, type Game } from './catalog';
import { discoveredUniverseIds } from './roblox-index.generated';

const seedUniverseIds = [994732206,245662005,383310974,1000233041,1686885941,2440500124,2619619496,2316994223,111958650,650498636,88070565,6035872082,5361032378,3317771874,3462404408,1537690962,47545,321778215,658757714,212154879,926687383,115797356,2008546478,2239430935,4372279972,442738337,7018190066,4777817887,5293755937,110400634,1526814825,66654135];
const defaultSortIds = ['top-playing-now','top-trending','up-and-coming','top-revisited','fun-with-friends'];
const discoveryQueries = [
  'obby','roleplay','simulator','horror','tycoon','anime','rpg','racing',
  'hangout','survival','sports','adventure','pet simulator','story',
  'fashion','building','music','tower defense','mystery',
  'puzzle','parkour','life simulation','restaurant','farming','zombie',
  'superhero','car driving','escape room','strategy','open world',
];
let cache: Catalog | null = null;
let pending: Promise<Catalog> | null = null;

async function request(url: string): Promise<any> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(20000),
      });
      if (response.ok) return await response.json();
      const retryable = response.status === 429 || response.status >= 500;
      const error = new Error(`Roblox returned HTTP ${response.status}`);
      if (!retryable) throw error;
      lastError = error;
      const retryAfter = Number(response.headers.get('retry-after'));
      const wait = retryAfter > 0 ? Math.min(retryAfter * 1000, 15000) : Math.min(1000 * 2 ** attempt, 12000);
      await new Promise(resolve => setTimeout(resolve, wait));
    } catch (error) {
      lastError = error;
      if (attempt === 5) break;
      await new Promise(resolve => setTimeout(resolve, Math.min(750 * 2 ** attempt, 10000)));
    }
  }
  throw lastError ?? new Error('Roblox API request failed after retries');
}

async function mapLimit<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      try { results[index] = { status: 'fulfilled', value: await worker(items[index]!) }; }
      catch (reason) { results[index] = { status: 'rejected', reason }; }
    }
  }));
  return results;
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
  for (const child of Object.values(record)) if (child && typeof child === 'object') collectIds(child, ids);
}

function collectSortIds(value: unknown, ids: Set<string>) {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) collectSortIds(item, ids);
    return;
  }
  const record = value as Record<string, unknown>;
  if (typeof record['sortId'] === 'string' && record['sortId'].length < 100) ids.add(record['sortId']);
  for (const child of Object.values(record)) if (child && typeof child === 'object') collectSortIds(child, ids);
}

async function discoverUniverseIds(): Promise<number[]> {
  const sessionId = crypto.randomUUID();
  const ids = new Set<number>([...seedUniverseIds, ...discoveredUniverseIds]);

  // Roblox's Explore feed is useful, but it must never be able to starve search.
  try {
    const sorts = await request(`https://apis.roblox.com/explore-api/v1/get-sorts?sessionId=${sessionId}&device=computer&country=all`);
    const sortIds = new Set<string>(defaultSortIds);
    collectSortIds(sorts, sortIds);
    const selected = [...sortIds].slice(0, 8);
    const results = await mapLimit(selected, 2, sortId =>
      request(`https://apis.roblox.com/explore-api/v1/get-sort-content?sessionId=${sessionId}&sortId=${encodeURIComponent(sortId)}&device=computer&country=all`)
    );
    for (const result of results) if (result.status === 'fulfilled') collectIds(result.value, ids);
  } catch (error) {
    console.warn('Roblox Explore discovery unavailable; continuing with search', error);
  }

  // Search is deliberately rate-limited: 3 queries at a time, at most 2 pages
  // per topic. The scheduled crawler separately persists the next page tokens.
  const searchResults = await mapLimit(discoveryQueries, 3, async query => {
    let token = '';
    const seen = new Set<string>();
    for (let page = 0; page < 2; page++) {
      const url = new URL('https://apis.roblox.com/search-api/omni-search');
      url.searchParams.set('searchQuery', query);
      url.searchParams.set('pageToken', token);
      url.searchParams.set('sessionId', sessionId);
      url.searchParams.set('pageType', 'Game');
      const data = await request(url.toString());
      collectIds(data, ids);
      const next = typeof data?.nextPageToken === 'string' ? data.nextPageToken : '';
      if (!next || seen.has(next)) break;
      seen.add(next);
      token = next;
    }
    return true;
  });
  const failedSearches = searchResults.filter(result => result.status === 'rejected').length;
  if (failedSearches) console.warn(`Roblox search discovery: ${failedSearches}/${discoveryQueries.length} topics failed`);
  return [...ids];
}

async function load(): Promise<Catalog> {
  try {
    const universeIds = await discoverUniverseIds();
    const chunks: number[][] = [];
    for (let i = 0; i < universeIds.length; i += 50) chunks.push(universeIds.slice(i, i + 50));

    const settled = await mapLimit(chunks, 2, async ids => {
      const csv = ids.join(',');
      const [details, images, votes] = await Promise.all([
        request(`https://games.roblox.com/v1/games?universeIds=${csv}`),
        request(`https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=${csv}&countPerUniverse=1&defaults=false&size=768x432&format=Webp&isCircular=false`).catch(() => ({ data: [] })),
        request(`https://games.roblox.com/v1/games/votes?universeIds=${csv}`).catch(() => ({ data: [] })),
      ]);
      type Raw = { id: number; rootPlaceId: number; name: string; description: string; playing: number; visits: number; genre: string; genre_l1?: string; genre_l2?: string; updated: string; maxPlayers: number };
      type Image = { universeId: number; thumbnails?: { state: string; imageUrl: string }[] };
      type Votes = { id: number; upVotes: number; downVotes: number };
      return ((details.data ?? []) as Raw[]).map(g => {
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
    });
    const games = settled
      .filter((result): result is PromiseFulfilledResult<Game[]> => result.status === 'fulfilled')
      .flatMap(result => result.value)
      .filter((game, index, all) => all.findIndex(other => other.id === game.id) === index);

    if (!games.length) {
      const failure = settled.find((result): result is PromiseRejectedResult => result.status === 'rejected');
      throw failure?.reason ?? new Error('Roblox returned no experience details');
    }
    cache = { games, fetchedAt: new Date().toISOString(), error: null, stale: false };
    console.info(`TRGI catalog loaded ${games.length} experiences from ${universeIds.length} discovered IDs`);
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


/**
 * Rehydrates the IDs from roblox-index.generated.ts without running broad discovery.
 * The generated index is a static ID list; Roblox's public games endpoint supplies
 * the display metadata when the live discovery path is unavailable.
 */
export async function readCatalogFromStaticIndex(): Promise<Catalog> {
  const ids = [...new Set(discoveredUniverseIds)].filter(id => Number.isSafeInteger(id) && id > 0);
  if (!ids.length) {
    return { games: [], fetchedAt: null, error: 'The generated Roblox index is empty.', stale: true };
  }

  const games: Game[] = [];
  for (let offset = 0; offset < ids.length; offset += 50) {
    const chunk = ids.slice(offset, offset + 50);
    const response = await fetch(`https://games.roblox.com/v1/games?universeIds=${chunk.join(',')}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Static-index metadata request returned HTTP ${response.status}`);
    const payload = await response.json() as { data?: Array<{
      id: number; rootPlaceId: number; name: string; description?: string;
      playing?: number; visits?: number; genre?: string; genre_l1?: string;
      genre_l2?: string; updated?: string; maxPlayers?: number;
    }> };
    for (const item of payload.data ?? []) {
      games.push({
        id: item.id,
        placeId: item.rootPlaceId,
        name: item.name,
        slug: `${slugify(item.name)}-${item.id}`,
        description: item.description ?? '',
        playing: item.playing ?? 0,
        visits: item.visits ?? 0,
        genre: item.genre_l1 || item.genre || 'Other',
        subgenre: item.genre_l2 || '',
        updated: item.updated ?? '',
        maxPlayers: item.maxPlayers ?? 1,
        image: null,
        rating: null,
        upVotes: null,
        downVotes: null,
      });
    }
  }

  return {
    games,
    fetchedAt: new Date().toISOString(),
    error: games.length ? null : 'The generated Roblox index returned no game metadata.',
    stale: true,
  };
}
