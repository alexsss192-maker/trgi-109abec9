/**
 * Bootstrap seeder for TRGI.
 * Discovers top active Roblox experiences via Explore sorts + omni-search,
 * enriches real metadata, filters low-quality placeholders, and POSTs to
 * /api/public/ingest.
 *
 * Required env:
 *   TRGI_SITE_URL   e.g. https://trgi.lovable.app
 *   INGEST_SECRET   must match Lovable Cloud secret
 *
 * Optional:
 *   TRGI_SEED_LIMIT   100–1500 (default 1000)
 *   TRGI_BATCH_SIZE   50–200 (default 100)
 *   TRGI_MIN_PLAYING  drop games below this concurrent count after enrich (default 0)
 *   TRGI_MIN_VISITS   drop games below this visit count if playing is 0 (default 500)
 */

const SITE = (process.env.TRGI_SITE_URL || process.env.SITE_URL || '').replace(/\/$/, '');
const SECRET = process.env.INGEST_SECRET;
if (!SITE || !SECRET) throw new Error('Set TRGI_SITE_URL and INGEST_SECRET.');

const TARGET = Math.max(100, Math.min(1500, Number(process.env.TRGI_SEED_LIMIT || 1000)));
const BATCH = Math.max(50, Math.min(200, Number(process.env.TRGI_BATCH_SIZE || 100)));
const MIN_PLAYING = Math.max(0, Number(process.env.TRGI_MIN_PLAYING || 0));
const MIN_VISITS = Math.max(0, Number(process.env.TRGI_MIN_VISITS || 500));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let rateLimitHits = 0;

async function get(url) {
  let last;
  for (let a = 0; a < 6; a++) {
    try {
      const r = await fetch(url, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(20000),
      });
      if (r.ok) return await r.json();
      if (r.status === 429) {
        rateLimitHits++;
        const retry = Number(r.headers.get('retry-after'));
        const wait = retry > 0 ? Math.min(retry * 1000, 20000) : Math.min(1200 * 2 ** a, 15000);
        await sleep(wait);
        last = new Error('Roblox HTTP 429');
        continue;
      }
      if (r.status < 500) throw new Error('Roblox HTTP ' + r.status);
      last = new Error('Roblox HTTP ' + r.status);
      await sleep(Math.min(800 * 2 ** a, 10000));
    } catch (e) {
      last = e;
      if (a < 5) await sleep(Math.min(500 * 2 ** a, 8000));
    }
  }
  throw last || new Error('Roblox request retries exhausted');
}

const ids = new Set();

function collect(v) {
  if (!v || typeof v !== 'object') return;
  if (Array.isArray(v)) {
    v.forEach(collect);
    return;
  }
  for (const k of ['universeId', 'universeID', 'universe_id']) {
    const n = Number(v[k]);
    if (Number.isSafeInteger(n) && n > 0) ids.add(n);
  }
  // Some payloads use id + rootPlaceId for universe-shaped objects
  if (v.rootPlaceId && Number.isSafeInteger(Number(v.id)) && Number(v.id) > 0) {
    ids.add(Number(v.id));
  }
  Object.values(v).forEach((x) => {
    if (x && typeof x === 'object') collect(x);
  });
}

function isPlaceholderName(name) {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return true;
  if (/^roblox experience\s*\d+$/i.test(n)) return true;
  if (/^untitled/i.test(n)) return true;
  if (/^experience\s*\d+$/i.test(n)) return true;
  if (/^game\s*\d+$/i.test(n)) return true;
  return false;
}

function slugify(name, id) {
  const base =
    String(name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 200) || 'experience';
  return base + '-' + id;
}

const sid = crypto.randomUUID();

// ── Explore sorts (broad + high-signal) ──────────────────────────────────────
const forcedSorts = [
  'top-playing-now',
  'top-trending',
  'up-and-coming',
  'top-revisited',
  'fun-with-friends',
  'top-rated',
  'popular',
];

const sortResponse = await get(
  'https://apis.roblox.com/explore-api/v1/get-sorts?sessionId=' + sid + '&device=computer&country=all'
);
const sorts = new Set(forcedSorts);
(function walk(v) {
  if (!v || typeof v !== 'object') return;
  if (Array.isArray(v)) {
    v.forEach(walk);
    return;
  }
  if (typeof v.sortId === 'string' && v.sortId.length < 80) sorts.add(v.sortId);
  Object.values(v).forEach((x) => {
    if (x && typeof x === 'object') walk(x);
  });
})(sortResponse);

console.log('Explore sorts: ' + [...sorts].join(', '));

for (const sort of [...sorts]) {
  if (ids.size >= TARGET * 2) break; // oversample then rank/filter
  let token = '';
  const seen = new Set();
  for (let p = 0; p < 30 && ids.size < TARGET * 2; p++) {
    const u = new URL('https://apis.roblox.com/explore-api/v1/get-sort-content');
    u.searchParams.set('sessionId', sid);
    u.searchParams.set('sortId', sort);
    u.searchParams.set('device', 'computer');
    u.searchParams.set('country', 'all');
    if (token) u.searchParams.set('pageToken', token);
    try {
      const d = await get(u);
      collect(d);
      const next = d.nextPageToken || d.nextPageCursor || '';
      if (typeof next !== 'string' || !next || seen.has(next)) break;
      seen.add(next);
      token = next;
      await sleep(rateLimitHits > 3 ? 350 : 180);
    } catch (e) {
      console.warn('Explore sort failed (' + sort + '): ' + String(e).slice(0, 120));
      break;
    }
  }
}

// ── Omni-search topics (high-yield discovery queries) ────────────────────────
const topics = [
  'popular', 'trending', 'most played', 'top games', 'new games',
  'obby', 'roleplay', 'simulator', 'horror', 'tycoon', 'anime', 'rpg', 'racing',
  'survival', 'adventure', 'pets', 'story', 'fashion', 'building', 'tower defense',
  'fighting', 'battlegrounds', 'shooter', 'football', 'soccer', 'basketball',
  'parkour', 'open world', 'multiplayer', 'friends', 'underrated', 'hangout',
  'pet simulator', 'anime fighting', 'city roleplay', 'school roleplay',
  'restaurant tycoon', 'theme park tycoon', 'car driving', 'escape room',
  'zombie', 'superhero', 'farming', 'mining', 'clicker', 'idle', 'sandbox',
  'voice chat', 'social', 'co op', 'pvp', 'fps', 'obby parkour', 'horror story',
];

for (const q of topics) {
  if (ids.size >= TARGET * 2) break;
  let token = '';
  const seen = new Set();
  for (let p = 0; p < 12 && ids.size < TARGET * 2; p++) {
    const u = new URL('https://apis.roblox.com/search-api/omni-search');
    u.searchParams.set('searchQuery', q);
    u.searchParams.set('pageToken', token);
    u.searchParams.set('sessionId', sid);
    u.searchParams.set('pageType', 'Game');
    try {
      const d = await get(u);
      collect(d);
      const next = typeof d.nextPageToken === 'string' ? d.nextPageToken : '';
      if (!next || seen.has(next)) break;
      seen.add(next);
      token = next;
      await sleep(rateLimitHits > 3 ? 280 : 120);
    } catch (e) {
      console.warn('Search failed ("' + q + '"): ' + String(e).slice(0, 120));
      break;
    }
  }
}

const list = [...ids];
console.log('Discovered ' + list.length + ' unique universe IDs. Enriching metadata…');

const games = [];
for (let i = 0; i < list.length; i += 50) {
  const chunk = list.slice(i, i + 50);
  const csv = chunk.join(',');
  try {
    const [d, v, t] = await Promise.all([
      get('https://games.roblox.com/v1/games?universeIds=' + csv),
      get('https://games.roblox.com/v1/games/votes?universeIds=' + csv).catch(() => ({ data: [] })),
      get(
        'https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=' +
          csv +
          '&countPerUniverse=1&defaults=false&size=768x432&format=Webp&isCircular=false'
      ).catch(() => ({ data: [] })),
    ]);
    const vm = new Map((v.data || []).map((x) => [Number(x.id), x]));
    const im = new Map(
      (t.data || []).map((x) => [
        Number(x.universeId),
        x.thumbnails?.find((y) => y.state === 'Completed')?.imageUrl || null,
      ])
    );
    for (const g of d.data || []) {
      const id = Number(g.id);
      const name = String(g.name || '').trim();
      if (!id || isPlaceholderName(name)) continue;
      const placeId = Number(g.rootPlaceId || 0);
      if (!placeId) continue;
      const vote = vm.get(id);
      const total = Number(vote?.upVotes || 0) + Number(vote?.downVotes || 0);
      const creator = g.creator || {};
      const cid = Number(creator.id || 0);
      const playing = Number(g.playing || 0);
      const visits = Number(g.visits || 0);
      games.push({
        universe_id: id,
        place_id: placeId,
        name: name.slice(0, 200),
        slug: slugify(name, id),
        description: String(g.description || '').slice(0, 10000),
        playing,
        visits,
        genre: String(g.genre_l1 || g.genre || 'Other').slice(0, 100),
        subgenre: String(g.genre_l2 || '').slice(0, 100),
        image: im.get(id) || null,
        rating: total ? (Number(vote.upVotes) / total) * 100 : null,
        up_votes: vote?.upVotes ?? null,
        down_votes: vote?.downVotes ?? null,
        updated_at: g.updated || null,
        max_players: Math.max(1, Number(g.maxPlayers || 1)),
        creator_id: cid > 0 ? cid : null,
        creator_type: cid > 0 ? (/group/i.test(String(creator.type)) ? 'Group' : 'User') : null,
        creator_name: creator.name ? String(creator.name).slice(0, 200) : null,
      });
    }
  } catch (e) {
    console.warn('Enrich batch failed at offset ' + i + ': ' + String(e).slice(0, 120));
  }
  await sleep(rateLimitHits > 3 ? 280 : 150);
}

// Quality + ranking: prefer concurrent players, then visits
games.sort((a, b) => b.playing - a.playing || b.visits - a.visits);

const filtered = games.filter((g) => {
  if (g.playing >= MIN_PLAYING && g.playing > 0) return true;
  if (g.visits >= MIN_VISITS) return true;
  // Always keep a small head of the ranked list even if quiet right now
  return false;
});

// Ensure we still seed at least something useful if filters are strict
const ranked = (filtered.length >= Math.min(100, TARGET) ? filtered : games).slice(0, TARGET);

console.log(
  'Enriched ' +
    games.length +
    ' games; after quality filter ' +
    filtered.length +
    '; uploading top ' +
    ranked.length
);

let upserted = 0;
for (let i = 0; i < ranked.length; i += BATCH) {
  const slice = ranked.slice(i, i + BATCH);
  const r = await fetch(SITE + '/api/public/ingest', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-ingest-secret': SECRET,
    },
    body: JSON.stringify({ games: slice }),
    signal: AbortSignal.timeout(45000),
  });
  if (!r.ok) {
    throw new Error('Ingest HTTP ' + r.status + ': ' + (await r.text()).slice(0, 500));
  }
  const data = await r.json();
  upserted += Number(data.upserted || data.received || 0);
  console.log('Uploaded ' + Math.min(i + BATCH, ranked.length) + '/' + ranked.length);
}

console.log(
  JSON.stringify({
    discovered: list.length,
    enriched: games.length,
    qualityPassed: filtered.length,
    uploaded: ranked.length,
    upserted,
    rateLimitHits,
    topPlaying: ranked.slice(0, 12).map((g) => ({ name: g.name, playing: g.playing, visits: g.visits })),
  })
);
