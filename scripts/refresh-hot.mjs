/**
 * T1/T2 hot refresh worker.
 * Pulls universe IDs from /api/public/refresh-queue, re-enriches via Roblox multi-get,
 * and POSTs batches to /api/public/ingest.
 *
 * Required: TRGI_SITE_URL, INGEST_SECRET
 * Optional: TRGI_REFRESH_LIMIT (default 1000), TRGI_BATCH_SIZE (default 100)
 */

const SITE = (process.env.TRGI_SITE_URL || process.env.SITE_URL || '').replace(/\/$/, '');
const SECRET = process.env.INGEST_SECRET;
if (!SITE || !SECRET) throw new Error('Set TRGI_SITE_URL and INGEST_SECRET.');

const LIMIT = Math.max(50, Math.min(2000, Number(process.env.TRGI_REFRESH_LIMIT || 1000)));
const BATCH = Math.max(50, Math.min(200, Number(process.env.TRGI_BATCH_SIZE || 100)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let rateLimitHits = 0;

async function get(url) {
  let last;
  for (let a = 0; a < 6; a++) {
    try {
      const r = await fetch(url, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(25000),
      });
      if (r.ok) return await r.json();
      if (r.status === 429) {
        rateLimitHits++;
        const ra = Number(r.headers.get('retry-after'));
        await sleep(ra > 0 ? Math.min(ra * 1000, 20000) : Math.min(1000 * 2 ** a, 15000));
        last = new Error('429');
        continue;
      }
      if (r.status < 500) throw new Error('HTTP ' + r.status);
      last = new Error('HTTP ' + r.status);
      await sleep(Math.min(800 * 2 ** a, 10000));
    } catch (e) {
      last = e;
      if (a < 5) await sleep(Math.min(500 * 2 ** a, 8000));
    }
  }
  throw last || new Error('request failed');
}

function isJunkName(name) {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return true;
  return /^(roblox experience\s*\d+|untitled|experience\s*\d+|game\s*\d+|place\s*\d*|baseplate|my place|starter place|place1)$/i.test(n) || /'s place$/i.test(n);
}

function slugify(name, id) {
  const base =
    String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 200) ||
    'experience';
  return base + '-' + id;
}

function pickThumb(entry) {
  if (!entry) return null;
  const completed = entry.thumbnails?.find((y) => y.state === 'Completed')?.imageUrl;
  const any = entry.thumbnails?.find((y) => y?.imageUrl)?.imageUrl;
  return completed || any || entry.imageUrl || null;
}

const queueRes = await fetch(SITE + '/api/public/refresh-queue?tier=hot&limit=' + LIMIT, {
  headers: { 'x-ingest-secret': SECRET, accept: 'application/json' },
  signal: AbortSignal.timeout(30000),
});
if (!queueRes.ok) {
  throw new Error('refresh-queue HTTP ' + queueRes.status + ': ' + (await queueRes.text()).slice(0, 300));
}
const queue = await queueRes.json();
const ids = (queue.universe_ids || []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0);
console.log('Hot refresh queue: ' + ids.length + ' ids (migrationPending=' + !!queue.migrationPending + ')');

if (!ids.length) {
  console.log(JSON.stringify({ refreshed: 0, reason: 'empty queue' }));
  process.exit(0);
}

const games = [];
for (let i = 0; i < ids.length; i += 50) {
  const chunk = ids.slice(i, i + 50);
  const csv = chunk.join(',');
  try {
    const [d, v, t, icons] = await Promise.all([
      get('https://games.roblox.com/v1/games?universeIds=' + csv),
      get('https://games.roblox.com/v1/games/votes?universeIds=' + csv).catch(() => ({ data: [] })),
      get(
        'https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=' +
          csv +
          '&countPerUniverse=1&defaults=true&size=768x432&format=Png&isCircular=false',
      ).catch(() => ({ data: [] })),
      get(
        'https://thumbnails.roblox.com/v1/games/icons?universeIds=' +
          csv +
          '&size=512x512&format=Png&isCircular=false',
      ).catch(() => ({ data: [] })),
    ]);
    const vm = new Map((v.data || []).map((x) => [Number(x.id), x]));
    const im = new Map();
    for (const x of t.data || []) {
      const id = Number(x.universeId);
      const url = pickThumb(x);
      if (id && url) im.set(id, url);
    }
    for (const x of icons.data || []) {
      const id = Number(x.targetId || x.universeId);
      const url = pickThumb(x) || x.imageUrl;
      if (id && url && !im.get(id)) im.set(id, url);
    }
    for (const g of d.data || []) {
      const id = Number(g.id);
      const name = String(g.name || '').trim();
      if (!id || isJunkName(name)) continue;
      const placeId = Number(g.rootPlaceId || 0);
      if (!placeId) continue;
      const playing = Number(g.playing || 0);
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
    console.warn('Enrich failed at ' + i + ': ' + String(e).slice(0, 120));
  }
  await sleep(rateLimitHits > 3 ? 250 : 120);
}

let upserted = 0;
for (let i = 0; i < games.length; i += BATCH) {
  const slice = games.slice(i, i + BATCH);
  const r = await fetch(SITE + '/api/public/ingest', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-ingest-secret': SECRET },
    body: JSON.stringify({ games: slice }),
    signal: AbortSignal.timeout(60000),
  });
  if (!r.ok) throw new Error('Ingest HTTP ' + r.status + ': ' + (await r.text()).slice(0, 400));
  const data = await r.json();
  upserted += Number(data.upserted || data.received || 0);
  console.log('Refreshed ' + Math.min(i + BATCH, games.length) + '/' + games.length);
}

console.log(
  JSON.stringify({
    queued: ids.length,
    enriched: games.length,
    upserted,
    rateLimitHits,
    top: games.slice(0, 10).map((g) => ({ name: g.name, playing: g.playing })),
  }),
);
