/**
 * Scheduled TRGI Roblox catalog crawler.
 * Discovers universe IDs (Explore + omni-search + recommendations + creators),
 * enriches metadata, filters placeholders, and POSTs batches to Lovable Cloud.
 *
 * Required env: TRGI_SITE_URL, INGEST_SECRET
 * Optional:
 *   TRGI_CONCURRENCY       1–6 (default 3)
 *   TRGI_MAX_IDS           max universes per run (default 20000)
 *   TRGI_PAGES_PER_QUERY   search pages per topic (default 6)
 *   TRGI_BATCH_SIZE        ingest batch size 50–200 (default 100)
 *   TRGI_MAX_SEARCH_QUERIES max search topics (default 800)
 *   TRGI_GROUP_IDS / TRGI_USER_IDS  comma-separated seed creators
 *   TRGI_RELATED_SAMPLE    max games to expand via recommendations (default 400)
 */

import { readFile, writeFile } from 'node:fs/promises';

const SITE = (process.env.TRGI_SITE_URL || process.env.SITE_URL || '').replace(/\/$/, '');
const SECRET = process.env.INGEST_SECRET;
if (!SITE || !SECRET) throw new Error('Set TRGI_SITE_URL and INGEST_SECRET.');

let CONCURRENCY = Math.max(1, Math.min(6, Number(process.env.TRGI_CONCURRENCY || 3)));
const MAX_IDS = Math.max(500, Number(process.env.TRGI_MAX_IDS || 20000));
const MAX_PAGES = Math.max(1, Number(process.env.TRGI_PAGES_PER_QUERY || 6));
const BATCH = Math.max(50, Math.min(200, Number(process.env.TRGI_BATCH_SIZE || 100)));
const RELATED_SAMPLE = Math.max(50, Number(process.env.TRGI_RELATED_SAMPLE || 400));
const STATE = new URL('./roblox-ingest-state.json', import.meta.url);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let rateLimitHits = 0;
let failures = 0;

function adaptiveDelay(base) {
  if (rateLimitHits > 12) return base * 3;
  if (rateLimitHits > 6) return base * 2;
  if (rateLimitHits > 2) return Math.round(base * 1.4);
  return base;
}

function maybeThrottleConcurrency() {
  if (rateLimitHits > 10 && CONCURRENCY > 1) {
    CONCURRENCY = Math.max(1, CONCURRENCY - 1);
    console.warn('Lowering concurrency to ' + CONCURRENCY + ' after repeated 429s');
  }
}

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
        maybeThrottleConcurrency();
        const retry = Number(r.headers.get('retry-after'));
        await sleep(retry > 0 ? Math.min(retry * 1000, 20000) : Math.min(1000 * 2 ** a, 15000));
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
  throw last || new Error('Roblox request failed');
}

const phrases =
  'top games,popular games,trending games,new games,most played,obby,roleplay,simulator,simulation,horror,tycoon,anime,rpg,racing,hangout,survival,sports,adventure,pets,story,fashion,building,music,tower defense,mystery,puzzle,parkour,life,restaurant,farming,zombie,superhero,driving,escape,strategy,open world,school roleplay,family roleplay,clicker,fighting,battlegrounds,islands,combat,shooter,fps,pvp,pve,social,multiplayer,co op,casual,competitive,battle royale,platformer,survival crafting,mining,fishing,cooking,trains,flight,planes,boats,cars,motorcycles,football,soccer,basketball,baseball,hockey,volleyball,golf,tennis,wrestling,boxing,skating,dance,rhythm,drawing,painting,design,makeover,dress up,runway,city builder,space,galaxy,aliens,fantasy,magic,dragons,monsters,vampires,ghosts,backrooms,maze,detective,investigation,crime,heist,stealth,quest,dungeon,raid,boss,incremental,idle,merge,collection,animals,horses,cats,dogs,farming simulator,garden,aquarium,zoo,wildlife,theme park,rollercoaster,waterpark,sandbox,creative,house builder,interior design,medieval,kingdom,castle,war strategy,ww2,military,naval,aircraft,drift,street racing,formula racing,rally,kart,motocross,mechanic,dealership,gas station,delivery,retail,supermarket,business,hotel,resort,cafe,bakery,pizza,sushi,airport,airline,pilot,astronaut,planet exploration,school simulator,police roleplay,firefighter roleplay,hospital roleplay,prison roleplay,city roleplay,anime fighting,pet simulator,car driving,train simulator,flight simulator,restaurant tycoon,theme park tycoon,obby parkour,escape obby,voice chat hangout,underrated games,hidden gems'
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const topics = [...new Set([...phrases, ...phrases.filter((s) => s.length > 4).map((s) => s.slice(0, 3))])].slice(
  0,
  Number(process.env.TRGI_MAX_SEARCH_QUERIES || 800)
);

const state = await readFile(STATE, 'utf8')
  .then(JSON.parse)
  .catch(() => ({ ids: [], cursors: {}, groups: [], users: [], enrichedAt: {} }));

const ids = new Set((state.ids || []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0));
const groups = new Set((state.groups || []).map(Number));
const users = new Set((state.users || []).map(Number));
const enrichedAt = state.enrichedAt && typeof state.enrichedAt === 'object' ? state.enrichedAt : {};

for (const n of (process.env.TRGI_GROUP_IDS || '').split(',').map(Number))
  if (Number.isSafeInteger(n) && n > 0) groups.add(n);
for (const n of (process.env.TRGI_USER_IDS || '').split(',').map(Number))
  if (Number.isSafeInteger(n) && n > 0) users.add(n);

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
  const c = v.creator;
  if (c && typeof c === 'object') {
    const n = Number(c.id);
    if (n > 0) (/group/i.test(String(c.type)) ? groups : users).add(n);
  }
  Object.values(v).forEach((x) => {
    if (x && typeof x === 'object') collect(x);
  });
}

function sortIds(v, out = new Set()) {
  if (!v || typeof v !== 'object') return out;
  if (Array.isArray(v)) {
    v.forEach((x) => sortIds(x, out));
    return out;
  }
  if (typeof v.sortId === 'string') out.add(v.sortId);
  Object.values(v).forEach((x) => {
    if (x && typeof x === 'object') sortIds(x, out);
  });
  return out;
}

async function parallel(list, limit, fn) {
  let i = 0;
  const workers = Math.min(limit, list.length);
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (i < list.length) {
        const x = list[i++];
        try {
          await fn(x);
        } catch (e) {
          failures++;
          console.warn(String(e).slice(0, 180));
        }
      }
    })
  );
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

async function explore() {
  const sid = crypto.randomUUID();
  const data = await get(
    'https://apis.roblox.com/explore-api/v1/get-sorts?sessionId=' + sid + '&device=computer&country=all'
  );
  const sorts = [...sortIds(data)];
  for (const s of ['top-playing-now', 'top-trending', 'up-and-coming', 'top-revisited', 'fun-with-friends', 'top-rated']) {
    if (!sorts.includes(s)) sorts.push(s);
  }
  await parallel(sorts, 2, async (sort) => {
    let token = '';
    const seen = new Set();
    for (let p = 0; p < 20 && ids.size < MAX_IDS; p++) {
      const u = new URL('https://apis.roblox.com/explore-api/v1/get-sort-content');
      u.searchParams.set('sessionId', sid);
      u.searchParams.set('sortId', sort);
      u.searchParams.set('device', 'computer');
      u.searchParams.set('country', 'all');
      if (token) u.searchParams.set('pageToken', token);
      const d = await get(u);
      collect(d);
      const next = d.nextPageToken || d.nextPageCursor || '';
      if (typeof next !== 'string' || !next || seen.has(next)) break;
      seen.add(next);
      token = next;
      await sleep(adaptiveDelay(150));
    }
  });
}

async function search() {
  // Rotate topics so each run advances different cursors under rate limits
  const offset = Number(state.searchOffset || 0) % Math.max(1, topics.length);
  const rotated = topics.slice(offset).concat(topics.slice(0, offset));
  state.searchOffset = (offset + Math.min(80, topics.length)) % Math.max(1, topics.length);

  await parallel(rotated, CONCURRENCY, async (q) => {
    if (ids.size >= MAX_IDS) return;
    state.cursors = state.cursors || {};
    const cursor = state.cursors[q] || {};
    const sid = cursor.sessionId || crypto.randomUUID();
    let token = cursor.token || '';
    const seen = new Set();
    for (let p = 0; p < MAX_PAGES && ids.size < MAX_IDS; p++) {
      const u = new URL('https://apis.roblox.com/search-api/omni-search');
      u.searchParams.set('searchQuery', q);
      u.searchParams.set('pageToken', token);
      u.searchParams.set('sessionId', sid);
      u.searchParams.set('pageType', 'Game');
      const d = await get(u);
      collect(d);
      const next = typeof d.nextPageToken === 'string' ? d.nextPageToken : '';
      state.cursors[q] = { sessionId: sid, token: next, updatedAt: new Date().toISOString() };
      if (!next || seen.has(next)) {
        state.cursors[q].token = '';
        break;
      }
      seen.add(next);
      token = next;
      await sleep(adaptiveDelay(100));
    }
  });
}

async function related() {
  // Sample frontier instead of expanding every known ID (avoids 429 storms)
  const frontier = [...ids].slice(-RELATED_SAMPLE);
  await parallel(frontier, Math.min(CONCURRENCY, 3), async (id) => {
    if (ids.size >= MAX_IDS) return;
    const d = await get('https://games.roblox.com/v1/games/recommendations/game/' + id + '?maxRows=40');
    collect(d);
    await sleep(adaptiveDelay(120));
  });
}

async function creatorCrawl() {
  const jobs = [
    ...[...groups].map((id) => ({ type: 'groups', id })),
    ...[...users].map((id) => ({ type: 'users', id })),
  ].slice(0, 200); // bound creator fan-out per run
  await parallel(jobs, 2, async (job) => {
    let cursor = '';
    const seen = new Set();
    for (let p = 0; p < 8 && ids.size < MAX_IDS; p++) {
      const u = new URL('https://games.roblox.com/v2/' + job.type + '/' + job.id + '/games');
      u.searchParams.set('accessFilter', 'Public');
      u.searchParams.set('limit', job.type === 'groups' ? '100' : '50');
      u.searchParams.set('sortOrder', 'Desc');
      if (cursor) u.searchParams.set('cursor', cursor);
      const d = await get(u);
      collect(d);
      const next = d.nextPageCursor || '';
      if (!next || seen.has(next)) break;
      seen.add(next);
      cursor = next;
      await sleep(adaptiveDelay(140));
    }
  });
}

async function enrich(list) {
  const out = [];
  const now = Date.now();
  const STALE_MS = 6 * 60 * 60 * 1000; // re-enrich at most every 6h per id in-state

  // Prefer never-enriched / stale IDs first
  const ordered = [...list].sort((a, b) => {
    const ta = Number(enrichedAt[a] || 0);
    const tb = Number(enrichedAt[b] || 0);
    return ta - tb;
  });

  for (let i = 0; i < ordered.length; i += 50) {
    const batch = ordered.slice(i, i + 50).filter((id) => {
      const t = Number(enrichedAt[id] || 0);
      return !t || now - t > STALE_MS;
    });
    if (!batch.length) continue;
    const csv = batch.join(',');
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
        const c = g.creator || {};
        const cid = Number(c.id || 0);
        out.push({
          universe_id: id,
          place_id: placeId,
          name: name.slice(0, 200),
          slug: slugify(name, id),
          description: String(g.description || '').slice(0, 10000),
          playing: Number(g.playing || 0),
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
          creator_type: cid > 0 ? (/group/i.test(String(c.type)) ? 'Group' : 'User') : null,
          creator_name: c.name ? String(c.name).slice(0, 200) : null,
        });
        enrichedAt[id] = now;
      }
    } catch (e) {
      failures++;
      console.warn('Enrich batch failed: ' + String(e).slice(0, 160));
    }
    await sleep(adaptiveDelay(160));
  }
  // Rank so high-activity games land in the catalog first within the run
  out.sort((a, b) => b.playing - a.playing || b.visits - a.visits);
  return out;
}

async function send(games) {
  const r = await fetch(SITE + '/api/public/ingest', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-ingest-secret': SECRET,
    },
    body: JSON.stringify({ games }),
    signal: AbortSignal.timeout(45000),
  });
  if (!r.ok) throw new Error('Ingest HTTP ' + r.status + ': ' + (await r.text()).slice(0, 500));
  return r.json();
}

console.log('TRGI crawl starting: ' + topics.length + ' search terms, concurrency=' + CONCURRENCY);
await explore();
await search();
await related();
await creatorCrawl();

const found = [...ids].slice(0, MAX_IDS);
console.log('Discovered ' + found.length + ' unique universes (rateLimitHits=' + rateLimitHits + ').');
const games = await enrich(found);

let upserted = 0;
for (let i = 0; i < games.length; i += BATCH) {
  try {
    const r = await send(games.slice(i, i + BATCH));
    upserted += Number(r.upserted || r.received || 0);
    console.log('Ingested ' + Math.min(i + BATCH, games.length) + '/' + games.length);
  } catch (e) {
    failures++;
    console.warn('Ingest batch failed: ' + String(e).slice(0, 180));
    await sleep(2000);
  }
}

// Cap enrichedAt map growth
const enrichedEntries = Object.entries(enrichedAt)
  .sort((a, b) => Number(b[1]) - Number(a[1]))
  .slice(0, 50000);
state.ids = [...ids].sort((a, b) => a - b).slice(-80000);
state.groups = [...groups].slice(-5000);
state.users = [...users].slice(-5000);
state.enrichedAt = Object.fromEntries(enrichedEntries);
state.updatedAt = new Date().toISOString();
await writeFile(STATE, JSON.stringify(state, null, 2) + '\n');

console.log(
  JSON.stringify({
    discovered: found.length,
    enriched: games.length,
    upserted,
    searchTerms: topics.length,
    groupCreators: groups.size,
    userCreators: users.size,
    failures,
    rateLimitHits,
    concurrency: CONCURRENCY,
  })
);
