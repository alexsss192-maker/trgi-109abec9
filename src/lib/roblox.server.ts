import { slugify, type Catalog, type Game } from './catalog';

// Roblox's current Discover charts are the live discovery source. The seed IDs
// are only a resilience fallback; they are not the catalog.
const seedUniverseIds = [994732206,245662005,383310974,1000233041,1686885941,2440500124,2619619496,2316994223,111958650,650498636,88070565,6035872082,5361032378,3317771874,3462404408,1537690962,47545,321778215,658757714,212154879,926687383,115797356,2008546478,2239430935,4372279972,442738337,7018190066,4777817887,5293755937,110400634,1526814825,66654135];
const defaultSortIds = ['top-playing-now','top-trending','up-and-coming','top-revisited','fun-with-friends'];
// Keyword discovery broadens the catalog beyond Roblox's featured chart shelves.
// Roblox's public search is query-driven, so these sweeps are a sampled index,
// not a claim that every experience on the platform has been enumerated.
const discoveryQueries = [
  'obby','roleplay','simulator','horror','tycoon','anime','rpg','racing','hangout',
  'survival','sports','adventure','pet simulator','story','fashion','building','music',
  'tower defense','battle royale','mystery','puzzle','parkour','life simulation',
  'restaurant','farming','school roleplay','zombie','superhero','obby multiplayer',
  'car driving','escape room','strategy','boss fight','open world','shooter',
  'collecting','dress up','competition','social hangout','hide and seek',
  'building tycoon','survival horror','adventure story','vehicle simulator',
  'pet roleplay','fashion show','city roleplay','military roleplay','sports simulator',
  'racing simulator','anime fighting','anime adventure','escape obby',
];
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
  const ids = new Set<number>(seedUniverseIds);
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
  const searchTask = (async () => {
    // Roblox search returns a nextPageToken. Walk several pages per topic,
    // merging IDs as we go, with bounded concurrency to avoid rate limiting.
    for (let offset = 0; offset < discoveryQueries.length; offset += 4) {
      const batch = discoveryQueries.slice(offset, offset + 4);
      await Promise.allSettled(batch.map(async query => {
        let pageToken = '';
        const seenTokens = new Set<string>();
        for (let page = 0; page < 5; page++) {
          const url = `https://apis.roblox.com/search-api/omni-search?searchQuery=${encodeURIComponent(query)}&pageToken=${encodeURIComponent(pageToken)}&sessionId=${sessionId}&pageType=all`;
          const data = await request(url);
          collectIds(data, ids);
          const nextToken = data && typeof data === 'object' && typeof (data as { nextPageToken?: unknown }).nextPageToken === 'string'
            ? (data as { nextPageToken: string }).nextPageToken
            : '';
          if (!nextToken || seenTokens.has(nextToken)) break;
          seenTokens.add(nextToken);
          pageToken = nextToken;
        }
      }));
    }
  })();
  const [sortsResult, searchResult] = await Promise.allSettled([sortsTask, searchTask]);
  if (sortsResult.status === 'rejected') console.error('Roblox Discover feed unavailable', sortsResult.reason);
  if (searchResult.status === 'rejected') console.error('Roblox keyword discovery unavailable', searchResult.reason);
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
