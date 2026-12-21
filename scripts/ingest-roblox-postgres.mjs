/**
 * Scheduled TRGI Roblox catalog crawler.
 *
 * Goal: grow a large index of real, playable experiences that currently have
 * players — not empty starter places every account gets on signup.
 *
 * Discovery vectors:
 *  - Explore sorts (multi device/country sessions, deep pagination)
 *  - Omni-search across genre/topic/stem queries with rotating cursors
 *  - Multi-hop recommendations from high-player seeds
 *  - Creator graph expansion from active games
 *
 * Quality gate (hard):
 *  - playing > 0 required to ingest
 *  - reject starter/placeholder names
 *  - reject missing placeId
 *
 * Required env: TRGI_SITE_URL, INGEST_SECRET
 * Optional:
 *   TRGI_CONCURRENCY          1–8 (default 4)
 *   TRGI_MAX_IDS              max universe IDs to consider (default 80000)
 *   TRGI_PAGES_PER_QUERY      search pages per topic (default 10)
 *   TRGI_BATCH_SIZE           ingest batch 50–200 (default 100)
 *   TRGI_MAX_SEARCH_QUERIES   max search topics (default 2000)
 *   TRGI_RELATED_SAMPLE       recommendation seeds (default 800)
 *   TRGI_RELATED_HOPS         recommendation hops (default 2)
 *   TRGI_CREATOR_LIMIT        max creators to crawl per run (default 400)
 *   TRGI_MIN_PLAYING          min concurrent players to ingest (default 1)
 */

import { readFile, writeFile } from 'node:fs/promises';

const SITE = (process.env.TRGI_SITE_URL || process.env.SITE_URL || '').replace(/\/$/, '');
const SECRET = process.env.INGEST_SECRET;
if (!SITE || !SECRET) throw new Error('Set TRGI_SITE_URL and INGEST_SECRET.');

let CONCURRENCY = Math.max(1, Math.min(8, Number(process.env.TRGI_CONCURRENCY || 4)));
const MAX_IDS = Math.max(1000, Number(process.env.TRGI_MAX_IDS || 80000));
const MAX_PAGES = Math.max(1, Number(process.env.TRGI_PAGES_PER_QUERY || 10));
const BATCH = Math.max(50, Math.min(200, Number(process.env.TRGI_BATCH_SIZE || 100)));
const RELATED_SAMPLE = Math.max(50, Number(process.env.TRGI_RELATED_SAMPLE || 800));
const RELATED_HOPS = Math.max(1, Math.min(3, Number(process.env.TRGI_RELATED_HOPS || 2)));
const CREATOR_LIMIT = Math.max(20, Number(process.env.TRGI_CREATOR_LIMIT || 400));
const MIN_PLAYING = Math.max(1, Number(process.env.TRGI_MIN_PLAYING || 1));
const STATE = new URL('./roblox-ingest-state.json', import.meta.url);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let rateLimitHits = 0;
let failures = 0;

function adaptiveDelay(base) {
  if (rateLimitHits > 20) return base * 4;
  if (rateLimitHits > 12) return base * 3;
  if (rateLimitHits > 6) return base * 2;
  if (rateLimitHits > 2) return Math.round(base * 1.4);
  return base;
}

function maybeThrottleConcurrency() {
  if (rateLimitHits > 15 && CONCURRENCY > 1) {
    CONCURRENCY = Math.max(1, CONCURRENCY - 1);
    console.warn('Lowering concurrency to ' + CONCURRENCY + ' after repeated 429s');
  }
}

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
        maybeThrottleConcurrency();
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
  throw last || new Error('Roblox request failed');
}

// High-yield discovery phrases (genres, modes, settings, popular stems)
const basePhrases = [
  'top games', 'popular games', 'trending games', 'new games', 'most played', 'best games',
  'obby', 'roleplay', 'simulator', 'simulation', 'horror', 'tycoon', 'anime', 'rpg', 'racing',
  'hangout', 'survival', 'sports', 'adventure', 'pets', 'story', 'fashion', 'building', 'music',
  'tower defense', 'mystery', 'puzzle', 'parkour', 'life', 'restaurant', 'farming', 'zombie',
  'superhero', 'driving', 'escape', 'strategy', 'open world', 'school roleplay', 'family roleplay',
  'clicker', 'fighting', 'battlegrounds', 'islands', 'combat', 'shooter', 'fps', 'pvp', 'pve',
  'social', 'multiplayer', 'co op', 'casual', 'competitive', 'battle royale', 'platformer',
  'mining', 'fishing', 'cooking', 'trains', 'flight', 'cars', 'football', 'soccer', 'basketball',
  'hockey', 'volleyball', 'golf', 'boxing', 'dance', 'rhythm', 'sandbox', 'creative',
  'medieval', 'fantasy', 'magic', 'dragons', 'vampires', 'ghosts', 'backrooms', 'maze',
  'heist', 'stealth', 'quest', 'dungeon', 'raid', 'idle', 'merge', 'incremental',
  'pet simulator', 'anime fighting', 'city roleplay', 'police roleplay', 'hospital roleplay',
  'prison roleplay', 'restaurant tycoon', 'theme park tycoon', 'car driving', 'escape room',
  'obby parkour', 'voice chat', 'underrated', 'hidden gems', 'with friends', 'for kids',
  'scary', 'spooky', 'cute', 'realistic', 'military', 'navy', 'pilot', 'astronaut',
  'whale', 'shark', 'dinosaur', 'robot', 'mecha', 'ninja', 'samurai', 'pirate',
  'wizard', 'witch', 'demon', 'angel', 'vampire hunters', 'zombie apocalypse',
  'bedwars', 'arsenal', 'adopt me', 'brookhaven', 'blox fruits', 'doors', 'pressure',
  'steal a brainrot', 'grow a garden', 'fish it', 'dead rails', 'forsaken',
  'tower of hell', 'jailbreak', 'murder mystery', 'natural disaster', 'work at a pizza place',
  'meepcity', 'royale high', 'dress to impress', 'the wild west', 'deepwoken',
  'shindo life', 'king legacy', 'yba', 'type soul', 'anime defenders', 'toilet tower defense',
  'pets go', 'bubble gum simulator', 'bee swarm', 'sols rng', 'strongest battlegrounds',
  'da hood', 'ability wars', 'combat warriors', 'blade ball', 'rivals', 'rec room style',
];

// Alphabet + digit stems expand long-tail search coverage across runs
const stems = [];
for (const ch of 'abcdefghijklmnopqrstuvwxyz') stems.push(ch, ch + ch, 'the ' + ch);
for (let i = 0; i <= 9; i++) stems.push(String(i));
const extraStems = [
  'pro', 'noob', 'alpha', 'beta', 'mega', 'ultra', 'super', 'hyper', 'epic', 'legend',
  'world', 'city', 'town', 'island', 'base', 'zone', 'realm', 'land', 'tycoon 2',
  'simulator 2', 'chapter', 'story mode', 'campaign', 'endless', 'infinite',
];

const phrases = [...basePhrases, ...stems, ...extraStems];
const topics = [...new Set(phrases.map((s) => s.trim()).filter(Boolean))].slice(
  0,
  Number(process.env.TRGI_MAX_SEARCH_QUERIES || 2000)
);

const state = await readFile(STATE, 'utf8')
  .then(JSON.parse)
  .catch(() => ({ ids: [], cursors: {}, groups: [], users: [], enrichedAt: {}, highPlayerIds: [] }));

const ids = new Set((state.ids || []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0));
const groups = new Set((state.groups || []).map(Number));
const users = new Set((state.users || []).map(Number));
const enrichedAt = state.enrichedAt && typeof state.enrichedAt === 'object' ? { ...state.enrichedAt } : {};
const highPlayerIds = new Set((state.highPlayerIds || []).map(Number).filter((n) => n > 0));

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
  if (typeof v.sortId === 'string' && v.sortId.length < 100) out.add(v.sortId);
  Object.values(v).forEach((x) => {
    if (x && typeof x === 'object') sortIds(x, out);
  });
  return out;
}

async function parallel(list, limit, fn) {
  let i = 0;
  const workers = Math.min(limit, Math.max(1, list.length));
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

/** Starter places / empty templates every user gets — never index these. */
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
  if (/^default place$/i.test(n)) return true;
  if (/^new place$/i.test(n)) return true;
  if (/^place1$/i.test(n)) return true;
  if (/^spawn$/i.test(n)) return true;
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
  const devices = ['computer', 'phone', 'tablet'];
  const countries = ['all', 'US', 'GB', 'BR', 'ID', 'PH', 'KR', 'JP', 'DE', 'FR', 'CA', 'AU', 'MX', 'IN'];
  const sessions = [];
  for (const device of devices) {
    for (const country of countries.slice(0, 6)) {
      sessions.push({ device, country, sid: crypto.randomUUID() });
    }
  }

  await parallel(sessions, 3, async ({ device, country, sid }) => {
    if (ids.size >= MAX_IDS) return;
    let data;
    try {
      data = await get(
        'https://apis.roblox.com/explore-api/v1/get-sorts?sessionId=' +
          sid +
          '&device=' +
          device +
          '&country=' +
          country
      );
    } catch (e) {
      failures++;
      return;
    }
    const sorts = [...sortIds(data)];
    for (const s of [
      'top-playing-now',
      'top-trending',
      'up-and-coming',
      'top-revisited',
      'fun-with-friends',
      'top-rated',
      'popular',
    ]) {
      if (!sorts.includes(s)) sorts.push(s);
    }
    for (const sort of sorts.slice(0, 12)) {
      if (ids.size >= MAX_IDS) break;
      let token = '';
      const seen = new Set();
      for (let p = 0; p < 25 && ids.size < MAX_IDS; p++) {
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
          await sleep(adaptiveDelay(120));
        } catch {
          break;
        }
      }
    }
  });
}

async function search() {
  const offset = Number(state.searchOffset || 0) % Math.max(1, topics.length);
  // Process a large rotating window each run so long-tail stems advance
  const windowSize = Math.min(topics.length, Math.max(120, Number(process.env.TRGI_SEARCH_WINDOW || 400)));
  const rotated = topics.slice(offset).concat(topics.slice(0, offset)).slice(0, windowSize);
  state.searchOffset = (offset + windowSize) % Math.max(1, topics.length);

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
      await sleep(adaptiveDelay(90));
    }
  });
}

async function related() {
  // Prefer known high-player seeds, then recent discoveries
  const seeds = [
    ...highPlayerIds,
    ...[...ids].slice(-RELATED_SAMPLE),
  ];
  const frontier = [...new Set(seeds)].slice(0, RELATED_SAMPLE);

  for (let hop = 0; hop < RELATED_HOPS; hop++) {
    const before = ids.size;
    const batch = hop === 0 ? frontier : [...ids].slice(-(RELATED_SAMPLE / (hop + 1)));
    await parallel(batch, Math.min(CONCURRENCY, 4), async (id) => {
      if (ids.size >= MAX_IDS) return;
      const d = await get(
        'https://games.roblox.com/v1/games/recommendations/game/' + id + '?maxRows=50'
      );
      collect(d);
      await sleep(adaptiveDelay(100));
    });
    console.log('Recommendation hop ' + (hop + 1) + ': +' + (ids.size - before) + ' ids');
    if (ids.size === before) break;
  }
}

async function creatorCrawl() {
  const jobs = [
    ...[...groups].map((id) => ({ type: 'groups', id })),
    ...[...users].map((id) => ({ type: 'users', id })),
  ].slice(0, CREATOR_LIMIT);

  await parallel(jobs, 3, async (job) => {
    let cursor = '';
    const seen = new Set();
    for (let p = 0; p < 10 && ids.size < MAX_IDS; p++) {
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
      await sleep(adaptiveDelay(120));
    }
  });
}

async function enrich(list) {
  const out = [];
  const now = Date.now();
  // Re-check player counts often so active games stay fresh; still skip very-fresh IDs
  const STALE_MS = 2 * 60 * 60 * 1000;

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
        if (!id || isStarterOrPlaceholder(name)) continue;
        const placeId = Number(g.rootPlaceId || 0);
        if (!placeId) continue;

        const playing = Number(g.playing || 0);
        // Hard gate: only index experiences that currently have players
        if (playing < MIN_PLAYING) {
          enrichedAt[id] = now; // remember we checked; avoid hammering zero-player ids
          continue;
        }

        const vote = vm.get(id);
        const total = Number(vote?.upVotes || 0) + Number(vote?.downVotes || 0);
        const c = g.creator || {};
        const cid = Number(c.id || 0);

        if (playing >= 50) highPlayerIds.add(id);
        if (cid > 0) (/group/i.test(String(c.type)) ? groups : users).add(cid);

        out.push({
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
          creator_type: cid > 0 ? (/group/i.test(String(c.type)) ? 'Group' : 'User') : null,
          creator_name: c.name ? String(c.name).slice(0, 200) : null,
        });
        enrichedAt[id] = now;
      }
    } catch (e) {
      failures++;
      console.warn('Enrich batch failed: ' + String(e).slice(0, 160));
    }
    await sleep(adaptiveDelay(140));
  }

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
    signal: AbortSignal.timeout(60000),
  });
  if (!r.ok) throw new Error('Ingest HTTP ' + r.status + ': ' + (await r.text()).slice(0, 500));
  return r.json();
}

console.log(
  'TRGI crawl starting: topics=' +
    topics.length +
    ' concurrency=' +
    CONCURRENCY +
    ' minPlaying=' +
    MIN_PLAYING +
    ' maxIds=' +
    MAX_IDS
);

const beforeExplore = ids.size;
await explore();
console.log('After explore: ' + ids.size + ' ids (+' + (ids.size - beforeExplore) + ')');

const beforeSearch = ids.size;
await search();
console.log('After search: ' + ids.size + ' ids (+' + (ids.size - beforeSearch) + ')');

const beforeRelated = ids.size;
await related();
console.log('After related: ' + ids.size + ' ids (+' + (ids.size - beforeRelated) + ')');

const beforeCreators = ids.size;
await creatorCrawl();
console.log('After creators: ' + ids.size + ' ids (+' + (ids.size - beforeCreators) + ')');

const found = [...ids].slice(0, MAX_IDS);
console.log('Discovered ' + found.length + ' unique universes (rateLimitHits=' + rateLimitHits + ').');
const games = await enrich(found);
console.log('Enrich kept ' + games.length + ' games with playing >= ' + MIN_PLAYING);

let upserted = 0;
for (let i = 0; i < games.length; i += BATCH) {
  try {
    const r = await send(games.slice(i, i + BATCH));
    upserted += Number(r.upserted || r.received || 0);
    console.log('Ingested ' + Math.min(i + BATCH, games.length) + '/' + games.length);
  } catch (e) {
    failures++;
    console.warn('Ingest batch failed: ' + String(e).slice(0, 180));
    await sleep(2500);
  }
}

const enrichedEntries = Object.entries(enrichedAt)
  .sort((a, b) => Number(b[1]) - Number(a[1]))
  .slice(0, 100000);
state.ids = [...ids].sort((a, b) => a - b).slice(-120000);
state.groups = [...groups].slice(-8000);
state.users = [...users].slice(-8000);
state.highPlayerIds = [...highPlayerIds].slice(-5000);
state.enrichedAt = Object.fromEntries(enrichedEntries);
state.updatedAt = new Date().toISOString();
await writeFile(STATE, JSON.stringify(state, null, 2) + '\n');

console.log(
  JSON.stringify({
    discovered: found.length,
    withPlayers: games.length,
    upserted,
    searchTerms: topics.length,
    groupCreators: groups.size,
    userCreators: users.size,
    highPlayerSeeds: highPlayerIds.size,
    failures,
    rateLimitHits,
    concurrency: CONCURRENCY,
    topPlaying: games.slice(0, 15).map((g) => ({ name: g.name, playing: g.playing })),
  })
);
