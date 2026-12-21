/**
 * Bootstrap seeder for TRGI — only experiences with live players.
 *
 * Required: TRGI_SITE_URL, INGEST_SECRET
 * Optional:
 *   TRGI_SEED_LIMIT   100–5000 (default 3000)
 *   TRGI_BATCH_SIZE   50–200 (default 100)
 *   TRGI_MIN_PLAYING  minimum concurrent players (default 1)
 */

const SITE = (process.env.TRGI_SITE_URL || process.env.SITE_URL || '').replace(/\/$/, '');
const SECRET = process.env.INGEST_SECRET;
if (!SITE || !SECRET) throw new Error('Set TRGI_SITE_URL and INGEST_SECRET.');

const TARGET = Math.max(100, Math.min(5000, Number(process.env.TRGI_SEED_LIMIT || 3000)));
const BATCH = Math.max(50, Math.min(200, Number(process.env.TRGI_BATCH_SIZE || 100)));
const MIN_PLAYING = Math.max(1, Number(process.env.TRGI_MIN_PLAYING || 1));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let rateLimitHits = 0;

async function get(url) {
  let last;
  for (let a = 0; a < 7; a++) {
    try {
      const r = await fetch(url, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(25000),
      });
      if (r.ok) return await r.json();
      if (r.status === 429) {
        rateLimitHits++;
        const retry = Number(r.headers.get('retry-after'));
        await sleep(retry > 0 ? Math.min(retry * 1000, 25000) : Math.min(1200 * 2 ** a, 18000));
        last = new Error('Roblox HTTP 429');
        continue;
      }
      if (r.status < 500) throw new Error('Roblox HTTP ' + r.status);
      last = new Error('Roblox HTTP ' + r.status);
      await sleep(Math.min(900 * 2 ** a, 12000));
    } catch (e) {
      last = e;
      if (a < 6) await sleep(Math.min(600 * 2 ** a, 10000));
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
  if (v.rootPlaceId && Number.isSafeInteger(Number(v.id)) && Number(v.id) > 0) ids.add(Number(v.id));
  Object.values(v).forEach((x) => {
    if (x && typeof x === 'object') collect(x);
  });
}

function isStarterOrPlaceholder(name) {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return true;
  if (/^roblox experience\s*\d+$/i.test(n)) return true;
  if (/^untitled/i.test(n)) return true;
  if (/^experience\s*\d+$/i.test(n)) return true;
  if (/^game\s*\d+$/i.test(n)) return true;
  if (/^place\s*\d*$/i.test(n)) return true;
  if (/^baseplate$/i.test(n)) return true;
  if (/^my place$/i.test(n)) return true;
  if (/^starter place$/i.test(n)) return true;
  if (/^place1$/i.test(n)) return true;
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

const devices = ['computer', 'phone'];
const countries = ['all', 'US', 'GB', 'BR', 'ID', 'PH'];

for (const device of devices) {
  for (const country of countries) {
    if (ids.size >= TARGET * 4) break;
    const sid = crypto.randomUUID();
    let sortResponse;
    try {
      sortResponse = await get(
        'https://apis.roblox.com/explore-api/v1/get-sorts?sessionId=' +
          sid +
          '&device=' +
          device +
          '&country=' +
          country
      );
    } catch (e) {
      console.warn('get-sorts failed: ' + String(e).slice(0, 100));
      continue;
    }
    const sorts = new Set([
      'top-playing-now',
      'top-trending',
      'up-and-coming',
      'top-revisited',
      'fun-with-friends',
      'top-rated',
      'popular',
    ]);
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

    for (const sort of [...sorts]) {
      if (ids.size >= TARGET * 4) break;
      let token = '';
      const seen = new Set();
      for (let p = 0; p < 40 && ids.size < TARGET * 4; p++) {
        const u = new URL('https://apis.roblox.com/explore-api/v1/get-sort-content');
        u.searchParams.set('sessionId', sid);
        u.searchParams.set('sortId', sort);
        u.searchParams.set('device', device);
        u.searchParams.set('country', country);
        if (token) u.searchParams.set('pageToken', token);
        try {
          const d = await get(u);
          collect(d);
          const next = d.nextPageToken || d.nextPageCursor || '';
          if (typeof next !== 'string' || !next || seen.has(next)) break;
          seen.add(next);
          token = next;
          await sleep(rateLimitHits > 3 ? 300 : 140);
        } catch {
          break;
        }
      }
    }
  }
}

const topics = [
  'popular', 'trending', 'most played', 'top games', 'new games', 'best games',
  'obby', 'roleplay', 'simulator', 'horror', 'tycoon', 'anime', 'rpg', 'racing',
  'survival', 'adventure', 'pets', 'story', 'fashion', 'building', 'tower defense',
  'fighting', 'battlegrounds', 'shooter', 'football', 'soccer', 'basketball',
  'parkour', 'open world', 'multiplayer', 'friends', 'hangout', 'pet simulator',
  'anime fighting', 'city roleplay', 'school roleplay', 'restaurant tycoon',
  'car driving', 'escape room', 'zombie', 'superhero', 'farming', 'mining',
  'clicker', 'sandbox', 'voice chat', 'pvp', 'fps', 'obby parkour',
  'blox fruits', 'brookhaven', 'adopt me', 'doors', 'bedwars', 'arsenal',
  'jailbreak', 'murder mystery', 'dress to impress', 'strongest battlegrounds',
  'pet simulator 99', 'grow a garden', 'fish it', 'steal a brainrot',
];

const sid = crypto.randomUUID();
for (const q of topics) {
  if (ids.size >= TARGET * 4) break;
  let token = '';
  const seen = new Set();
  for (let p = 0; p < 15 && ids.size < TARGET * 4; p++) {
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
      await sleep(rateLimitHits > 3 ? 250 : 110);
    } catch {
      break;
    }
  }
}

// Expand via recommendations from first wave of IDs
const seedForRelated = [...ids].slice(0, 300);
for (const id of seedForRelated) {
  if (ids.size >= TARGET * 5) break;
  try {
    const d = await get('https://games.roblox.com/v1/games/recommendations/game/' + id + '?maxRows=50');
    collect(d);
    await sleep(rateLimitHits > 3 ? 200 : 100);
  } catch {
    /* ignore */
  }
}

const list = [...ids];
console.log('Discovered ' + list.length + ' universe IDs. Enriching; keeping playing >= ' + MIN_PLAYING);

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
      if (!id || isStarterOrPlaceholder(name)) continue;
      const placeId = Number(g.rootPlaceId || 0);
      if (!placeId) continue;
      const playing = Number(g.playing || 0);
      if (playing < MIN_PLAYING) continue;
      const vote = vm.get(id);
      const total = Number(vote?.upVotes || 0) + Number(vote?.downVotes || 0);
      const creator = g.creator || {};
      const cid = Number(creator.id || 0);
      games.push({
        universe_id: id,
        place_id: placeId,
        name: name.slice(0, 200),
        slug: slugify(name, id),
        description: String(g.description || '').slice(0, 10000),
        playing,
        visits: Number(g.visits || 0),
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
  await sleep(rateLimitHits > 3 ? 250 : 130);
}

games.sort((a, b) => b.playing - a.playing || b.visits - a.visits);
const ranked = games.slice(0, TARGET);

console.log('With players: ' + games.length + '; uploading top ' + ranked.length);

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
    signal: AbortSignal.timeout(60000),
  });
  if (!r.ok) throw new Error('Ingest HTTP ' + r.status + ': ' + (await r.text()).slice(0, 500));
  const data = await r.json();
  upserted += Number(data.upserted || data.received || 0);
  console.log('Uploaded ' + Math.min(i + BATCH, ranked.length) + '/' + ranked.length);
}

console.log(
  JSON.stringify({
    discovered: list.length,
    withPlayers: games.length,
    uploaded: ranked.length,
    upserted,
    rateLimitHits,
    minPlaying: MIN_PLAYING,
    topPlaying: ranked.slice(0, 15).map((g) => ({ name: g.name, playing: g.playing })),
  })
);
