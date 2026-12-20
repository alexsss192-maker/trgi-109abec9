const SITE_URL = (process.env.TRGI_SITE_URL || process.env.SITE_URL || '').replace(/\/$/, '');
const INGEST_SECRET = process.env.INGEST_SECRET;
if (!SITE_URL) throw new Error('TRGI_SITE_URL is required (for example, https://your-trgi-domain.com).');
if (!INGEST_SECRET) throw new Error('INGEST_SECRET is required as a GitHub Actions secret.');

const topics = [
  'obby','roleplay','simulator','horror','tycoon','anime','rpg','racing','hangout','survival',
  'sports','adventure','pet simulator','story','fashion','building','music','tower defense',
  'mystery','puzzle','parkour','life simulation','restaurant','farming','zombie','car driving',
  'escape room','strategy','open world','school roleplay','family roleplay','clicker simulator',
  'anime fighting','anime adventure','survival horror','business tycoon','theme park tycoon',
  'sandbox','football','basketball','soccer','train simulator','flight simulator','cooking',
  'multiplayer','quest','collecting simulator','mining simulator','social hangout','dress up'
];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const session = () => crypto.randomUUID();
let apiFailures = 0;

async function getJson(url) {
  let lastError;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      if (response.ok) return await response.json();
      if (response.status !== 429 && response.status < 500) throw new Error(`Roblox HTTP ${response.status}`);
      const retryAfter = Number(response.headers.get('retry-after'));
      await sleep(retryAfter > 0 ? Math.min(retryAfter * 1000, 20000) : Math.min(1000 * 2 ** attempt, 15000));
      lastError = new Error(`Roblox HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
      if (attempt < 4) await sleep(Math.min(700 * 2 ** attempt, 10000));
    }
  }
  throw lastError ?? new Error('Roblox API request failed');
}

function extract(value, ids = new Set()) {
  if (!value || typeof value !== 'object') return ids;
  if (Array.isArray(value)) { for (const item of value) extract(item, ids); return ids; }
  const obj = value;
  const id = Number(obj.universeId ?? obj.universeID ?? obj.universe_id);
  if (Number.isSafeInteger(id) && id > 0) ids.add(id);
  for (const child of Object.values(obj)) if (child && typeof child === 'object') extract(child, ids);
  return ids;
}

async function discover() {
  const ids = new Set([994732206,245662005,383310974,1000233041,1686885941,2440500124,2619619496,2316994223,111958650,650498636,88070565,6035872082,5361032378,3317771874,3462404408,1537690962,47545,321778215,658757714,212154879,926687383,115797356,2008546478,2239430935,4372279972,442738337,7018190066,4777817887,5293755937,110400634,1526814825,66654135]);
  const sid = session();
  try {
    const sorts = await getJson(`https://apis.roblox.com/explore-api/v1/get-sorts?sessionId=${sid}&device=computer&country=all`);
    const sortIds = new Set(['top-playing-now','top-trending','up-and-coming','top-revisited','fun-with-friends']);
    const walk = value => {
      if (!value || typeof value !== 'object') return;
      if (Array.isArray(value)) return value.forEach(walk);
      if (typeof value.sortId === 'string') sortIds.add(value.sortId);
      Object.values(value).forEach(walk);
    };
    walk(sorts);
    for (const sortId of [...sortIds].slice(0, 8)) {
      try {
        const data = await getJson(`https://apis.roblox.com/explore-api/v1/get-sort-content?sessionId=${sid}&sortId=${encodeURIComponent(sortId)}&device=computer&country=all`);
        extract(data, ids);
      } catch (error) { apiFailures++; console.warn('Explore sort failed', sortId, String(error)); }
      await sleep(250);
    }
  } catch (error) { apiFailures++; console.warn('Explore discovery unavailable', String(error)); }

  for (const topic of topics) {
    let token = '';
    const seen = new Set();
    for (let page = 0; page < 3; page++) {
      const url = new URL('https://apis.roblox.com/search-api/omni-search');
      url.searchParams.set('searchQuery', topic);
      url.searchParams.set('pageToken', token);
      url.searchParams.set('sessionId', sid);
      url.searchParams.set('pageType', 'Game');
      try {
        const data = await getJson(url.toString());
        extract(data, ids);
        const next = typeof data?.nextPageToken === 'string' ? data.nextPageToken : '';
        if (!next || seen.has(next)) break;
        seen.add(next);
        token = next;
      } catch (error) { apiFailures++; console.warn('Search failed', topic, String(error)); break; }
      await sleep(200);
    }
  }
  return [...ids];
}

async function enrich(ids) {
  const all = [];
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
    try {
      const csv = batch.join(',');
      const [details, votes, thumbnails] = await Promise.all([
        getJson(`https://games.roblox.com/v1/games?universeIds=${csv}`),
        getJson(`https://games.roblox.com/v1/games/votes?universeIds=${csv}`).catch(() => ({ data: [] })),
        getJson(`https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=${csv}&countPerUniverse=1&defaults=false&size=768x432&format=Webp&isCircular=false`).catch(() => ({ data: [] }))
      ]);
      const voteMap = new Map((votes.data ?? []).map(v => [Number(v.id), v]));
      const imageMap = new Map((thumbnails.data ?? []).map(t => [Number(t.universeId), t.thumbnails?.find(x => x.state === 'Completed')?.imageUrl ?? null]));
      for (const game of details.data ?? []) {
        const vote = voteMap.get(Number(game.id));
        const total = Number(vote?.upVotes ?? 0) + Number(vote?.downVotes ?? 0);
        const creator = game.creator ?? {};
        const creatorId = Number(creator.id ?? game.creatorId ?? 0);
        all.push({
          universe_id: Number(game.id), place_id: Number(game.rootPlaceId ?? 0),
          name: String(game.name ?? 'Untitled experience').slice(0, 200),
          slug: `${String(game.name ?? 'experience').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,200) || 'experience'}-${game.id}`,
          description: String(game.description ?? '').slice(0, 10000),
          playing: Number(game.playing ?? 0), visits: Number(game.visits ?? 0),
          genre: String(game.genre_l1 ?? game.genre ?? 'Other').slice(0,100),
          subgenre: String(game.genre_l2 ?? '').slice(0,100),
          image: imageMap.get(Number(game.id)) ?? null,
          rating: total ? Number(vote.upVotes) / total * 100 : null,
          up_votes: vote?.upVotes ?? null, down_votes: vote?.downVotes ?? null,
          updated_at: game.updated ?? null, max_players: Math.max(1, Number(game.maxPlayers ?? 1)),
          creator_id: creatorId > 0 ? creatorId : null,
          creator_type: creatorId > 0 ? (/group/i.test(String(creator.type ?? game.creatorType)) ? 'Group' : 'User') : null,
          creator_name: creator.name ? String(creator.name).slice(0,200) : null
        });
      }
    } catch (error) { apiFailures++; console.warn('Details batch failed', String(error)); }
    await sleep(300);
  }
  return all;
}

async function sendBatch(games) {
  const response = await fetch(`${SITE_URL}/api/public/ingest`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-ingest-secret': INGEST_SECRET },
    body: JSON.stringify({ games }),
    signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) {
    const message = (await response.text()).slice(0, 1000);
    throw new Error(`TRGI ingest endpoint returned HTTP ${response.status}: ${message}`);
  }
  return response.json();
}

const startedAt = Date.now();
console.log('Starting TRGI Roblox discovery...');
const ids = await discover();
console.log(`Discovered ${ids.length} unique universe IDs.`);
const games = await enrich(ids);
console.log(`Enriched ${games.length} experiences; posting to Lovable Cloud.`);
let upserted = 0;
for (let i = 0; i < games.length; i += 100) {
  const result = await sendBatch(games.slice(i, i + 100));
  upserted += Number(result.upserted ?? 0);
  await sleep(150);
}
console.log(JSON.stringify({ discovered: ids.length, enriched: games.length, upserted, apiFailures, durationMs: Date.now() - startedAt }));
