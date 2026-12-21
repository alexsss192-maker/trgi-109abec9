import { slugify, type Catalog, type Game } from './catalog';
import { discoveredUniverseIds } from './roblox-index.generated';

/** Known high-traffic experiences so edge fallback is never a blank wall of 30 untitled cards. */
const seedUniverseIds = [
  994732206, 245662005, 383310974, 1000233041, 1686885941, 2440500124, 2619619496, 2316994223,
  111958650, 650498636, 88070565, 6035872082, 5361032378, 3317771874, 3462404408, 1537690962,
  47545, 321778215, 658757714, 212154879, 926687383, 115797356, 2008546478, 2239430935,
  4372279972, 442738337, 7018190066, 4777817887, 5293755937, 110400634, 1526814825, 66654135,
  // Extra popular anchors
  2753915549, 920587237, 2788229376, 8737899170, 4924922122, 286090429, 189707, 606849621,
  13772394625, 116495829188952, 109983003079187, 7436755782, 3260590327, 8737602449,
  17625359962, 15532962292, 8736168841, 142823291, 292439477, 4623386862, 10545269563,
  6284583030, 3956818381, 3527629287, 263761432, 370731277, 2218133922, 13864661000,
];

const defaultSortIds = ['top-playing-now', 'top-trending', 'up-and-coming', 'top-revisited', 'fun-with-friends'];
const discoveryQueries = [
  'obby', 'roleplay', 'simulator', 'horror', 'tycoon', 'anime', 'rpg', 'racing',
  'hangout', 'survival', 'sports', 'adventure', 'pet simulator', 'story',
  'fashion', 'building', 'tower defense', 'fighting', 'parkour', 'open world',
  'blox fruits', 'brookhaven', 'adopt me', 'doors', 'bedwars', 'jailbreak',
];

let cache: Catalog | null = null;
let pending: Promise<Catalog> | null = null;

async function request(url: string): Promise<any> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(15000),
      });
      if (response.ok) return await response.json();
      const retryable = response.status === 429 || response.status >= 500;
      const error = new Error(`Roblox returned HTTP ${response.status}`);
      if (!retryable) throw error;
      lastError = error;
      const retryAfter = Number(response.headers.get('retry-after'));
      const wait = retryAfter > 0 ? Math.min(retryAfter * 1000, 12000) : Math.min(800 * 2 ** attempt, 10000);
      await new Promise((resolve) => setTimeout(resolve, wait));
    } catch (error) {
      lastError = error;
      if (attempt === 4) break;
      await new Promise((resolve) => setTimeout(resolve, Math.min(600 * 2 ** attempt, 8000)));
    }
  }
  throw lastError ?? new Error('Roblox API request failed after retries');
}

async function mapLimit<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (true) {
        const index = next++;
        if (index >= items.length) return;
        try {
          results[index] = { status: 'fulfilled', value: await worker(items[index]!) };
        } catch (reason) {
          results[index] = { status: 'rejected', reason };
        }
      }
    }),
  );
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

function pickImageUrl(entry: {
  thumbnails?: { state?: string; imageUrl?: string }[];
  imageUrl?: string;
} | null | undefined): string | null {
  if (!entry) return null;
  if (typeof entry.imageUrl === 'string' && entry.imageUrl.startsWith('http')) return entry.imageUrl;
  const thumbs = entry.thumbnails ?? [];
  const completed = thumbs.find((t) => t.state === 'Completed' && t.imageUrl);
  if (completed?.imageUrl) return completed.imageUrl;
  const any = thumbs.find((t) => typeof t.imageUrl === 'string' && t.imageUrl.startsWith('http'));
  return any?.imageUrl ?? null;
}

/** Fetch cover art + icons; never leave image null when Roblox has one. */
async function fetchImages(universeIds: number[]): Promise<Map<number, string | null>> {
  const map = new Map<number, string | null>();
  if (!universeIds.length) return map;
  const csv = universeIds.join(',');

  const [covers, icons] = await Promise.all([
    request(
      `https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=${csv}&countPerUniverse=1&defaults=true&size=768x432&format=Png&isCircular=false`,
    ).catch(() => ({ data: [] })),
    request(
      `https://thumbnails.roblox.com/v1/games/icons?universeIds=${csv}&size=512x512&format=Png&isCircular=false`,
    ).catch(() => ({ data: [] })),
  ]);

  for (const item of covers.data ?? []) {
    const id = Number(item.universeId ?? item.targetId);
    if (!id) continue;
    map.set(id, pickImageUrl(item));
  }
  for (const item of icons.data ?? []) {
    const id = Number(item.targetId ?? item.universeId);
    if (!id) continue;
    const url = pickImageUrl(item) ?? (typeof item.imageUrl === 'string' ? item.imageUrl : null);
    if (url && !map.get(id)) map.set(id, url);
  }
  return map;
}

async function enrichUniverseIds(universeIds: number[]): Promise<Game[]> {
  const unique = [...new Set(universeIds.filter((id) => Number.isSafeInteger(id) && id > 0))];
  const chunks: number[][] = [];
  for (let i = 0; i < unique.length; i += 50) chunks.push(unique.slice(i, i + 50));

  const settled = await mapLimit(chunks, 3, async (ids) => {
    const csv = ids.join(',');
    const [details, imageMap, votes] = await Promise.all([
      request(`https://games.roblox.com/v1/games?universeIds=${csv}`),
      fetchImages(ids),
      request(`https://games.roblox.com/v1/games/votes?universeIds=${csv}`).catch(() => ({ data: [] })),
    ]);

    type Raw = {
      id: number;
      rootPlaceId: number;
      name: string;
      description: string;
      playing: number;
      visits: number;
      genre: string;
      genre_l1?: string;
      genre_l2?: string;
      updated: string;
      maxPlayers: number;
    };
    type Votes = { id: number; upVotes: number; downVotes: number };

    return ((details.data ?? []) as Raw[])
      .filter((g) => g?.id && g.rootPlaceId && String(g.name || '').trim())
      .map((g) => {
        const vote = (votes.data as Votes[] | undefined)?.find((item) => item.id === g.id);
        const total = vote ? vote.upVotes + vote.downVotes : 0;
        return {
          id: g.id,
          placeId: g.rootPlaceId,
          name: g.name,
          slug: `${slugify(g.name)}-${g.id}`,
          description: g.description ?? '',
          playing: g.playing ?? 0,
          visits: g.visits ?? 0,
          genre: g.genre_l1 || g.genre || 'Other',
          subgenre: g.genre_l2 || '',
          updated: g.updated ?? '',
          maxPlayers: g.maxPlayers ?? 1,
          image: imageMap.get(g.id) ?? null,
          rating: vote && total > 0 ? Math.round((vote.upVotes / total) * 100) : null,
          upVotes: vote?.upVotes ?? null,
          downVotes: vote?.downVotes ?? null,
        } satisfies Game;
      });
  });

  return settled
    .filter((result): result is PromiseFulfilledResult<Game[]> => result.status === 'fulfilled')
    .flatMap((result) => result.value)
    .filter((game, index, all) => all.findIndex((other) => other.id === game.id) === index)
    .sort((a, b) => b.playing - a.playing || b.visits - a.visits);
}

async function discoverUniverseIds(): Promise<number[]> {
  const sessionId = crypto.randomUUID();
  const ids = new Set<number>([...seedUniverseIds, ...discoveredUniverseIds]);

  try {
    const sorts = await request(
      `https://apis.roblox.com/explore-api/v1/get-sorts?sessionId=${sessionId}&device=computer&country=all`,
    );
    const sortIds = new Set<string>(defaultSortIds);
    collectSortIds(sorts, sortIds);
    const selected = [...sortIds].slice(0, 10);
    const results = await mapLimit(selected, 3, (sortId) =>
      request(
        `https://apis.roblox.com/explore-api/v1/get-sort-content?sessionId=${sessionId}&sortId=${encodeURIComponent(sortId)}&device=computer&country=all`,
      ),
    );
    for (const result of results) if (result.status === 'fulfilled') collectIds(result.value, ids);
  } catch (error) {
    console.warn('Roblox Explore discovery unavailable; continuing with search', error);
  }

  const searchResults = await mapLimit(discoveryQueries, 4, async (query) => {
    let token = '';
    const seen = new Set<string>();
    for (let page = 0; page < 3; page++) {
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
  const failedSearches = searchResults.filter((result) => result.status === 'rejected').length;
  if (failedSearches) console.warn(`Roblox search discovery: ${failedSearches}/${discoveryQueries.length} topics failed`);
  return [...ids];
}

async function load(): Promise<Catalog> {
  try {
    const universeIds = await discoverUniverseIds();
    const games = await enrichUniverseIds(universeIds);
    if (!games.length) throw new Error('Roblox returned no experience details');
    cache = { games, totalCount: games.length, fetchedAt: new Date().toISOString(), error: null, stale: false };
    console.info(`TRGI catalog loaded ${games.length} experiences from ${universeIds.length} discovered IDs`);
    return cache;
  } catch (error) {
    console.error('Roblox catalog refresh failed', error);
    return cache
      ? {
          ...cache,
          stale: true,
          error: 'Roblox is temporarily unavailable. Showing the last successful catalog refresh.',
        }
      : {
          games: [],
          totalCount: 0,
          fetchedAt: null,
          stale: false,
          error: 'Roblox is temporarily unavailable. Please try again shortly.',
        };
  }
}

export async function readCatalog(): Promise<Catalog> {
  if (cache?.fetchedAt && Date.now() - Date.parse(cache.fetchedAt) < 60000) return cache;
  if (pending) return pending;
  pending = load();
  try {
    return await pending;
  } finally {
    pending = null;
  }
}

/**
 * Rehydrates the static ID list with full metadata + thumbnails.
 * Used when the database is empty and broad live discovery fails.
 */
export async function readCatalogFromStaticIndex(): Promise<Catalog> {
  const ids = [...new Set([...seedUniverseIds, ...discoveredUniverseIds])].filter(
    (id) => Number.isSafeInteger(id) && id > 0,
  );
  if (!ids.length) {
    return { games: [], totalCount: 0, fetchedAt: null, error: 'The generated Roblox index is empty.', stale: true };
  }

  try {
    const games = await enrichUniverseIds(ids);
    return {
      games,
      totalCount: games.length,
      fetchedAt: new Date().toISOString(),
      error: games.length ? null : 'The generated Roblox index returned no game metadata.',
      stale: true,
    };
  } catch (error) {
    console.error('Static index enrichment failed', error);
    return {
      games: [],
      totalCount: 0,
      fetchedAt: null,
      error: 'Could not load fallback game metadata from Roblox.',
      stale: true,
    };
  }
}
