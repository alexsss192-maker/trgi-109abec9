import { readFile } from 'node:fs/promises';
import { neon } from '@neondatabase/serverless';

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) throw new Error('DATABASE_URL is required. Add it as a GitHub Actions secret.');
const sql = neon(DATABASE_URL);
const topics = [
  'obby','roleplay','simulator','horror','tycoon','anime','rpg','racing','hangout','survival',
  'sports','adventure','pet simulator','story','fashion','building','music','tower defense',
  'mystery','puzzle','parkour','life simulation','restaurant','farming','zombie','car driving',
  'escape room','strategy','open world','obby games','roleplay games','city roleplay',
  'school roleplay','family roleplay','pet games','clicker simulator','incremental games',
  'anime fighting','anime adventure','horror games','scary story','survival horror',
  'business tycoon','restaurant tycoon','theme park tycoon','car racing','driving simulator',
  'sandbox games','building simulator','farming simulator','tower defense games','football',
  'basketball','soccer','escape obby','story games','adventure games','puzzle games',
  'social hangout','fashion games','dress up','cooking games','multiplayer games',
  'survival games','mystery games','quest games','collecting simulator','mining simulator',
  'train simulator','flight simulator','boat simulator','parkour games','rpg games'
];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const session = () => crypto.randomUUID();
let discovered = 0;
let enriched = 0;
let failed = 0;
const started = Date.now();

function extract(value, games = [], creators = []) {
  if (!value || typeof value !== 'object') return { games, creators };
  if (Array.isArray(value)) { for (const item of value) extract(item, games, creators); return { games, creators }; }
  const obj = value;
  const id = Number(obj.universeId ?? obj.universeID ?? obj.universe_id);
  if (Number.isSafeInteger(id) && id > 0) {
    const creator = obj.creator && typeof obj.creator === 'object' ? obj.creator : {};
    const creatorId = Number(creator.id ?? obj.creatorId);
    const rawType = String(creator.type ?? obj.creatorType ?? '');
    const creatorType = /group/i.test(rawType) ? 'Group' : /user/i.test(rawType) ? 'User' : '';
    games.push(id);
    if (Number.isSafeInteger(creatorId) && creatorId > 0 && creatorType) {
      creators.push({ id: creatorId, type: creatorType, name: String(creator.name ?? '') });
    }
  }
  for (const child of Object.values(obj)) if (child && typeof child === 'object') extract(child, games, creators);
  return { games, creators };
}

async function roblox(url) {
  let last;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      if (response.ok) return await response.json();
      if (response.status !== 429 && response.status < 500) throw new Error(`Roblox HTTP ${response.status}: ${url}`);
      const retry = Number(response.headers.get('retry-after'));
      await sleep(retry > 0 ? Math.min(retry * 1000, 15000) : Math.min(1000 * 2 ** attempt, 12000));
      last = new Error(`Roblox HTTP ${response.status}`);
    } catch (error) { last = error; if (attempt < 4) await sleep(500 * 2 ** attempt); }
  }
  throw last ?? new Error('Roblox request failed');
}

async function enqueueGames(ids, source) {
  const unique = [...new Set(ids)].filter(id => Number.isSafeInteger(id) && id > 0);
  if (!unique.length) return;
  const rows = unique.map(target_id => ({ target_type: 'game', target_id, creator_type: null, source }));
  await sql`
    INSERT INTO discovery_queue (target_type,target_id,creator_type,source)
    SELECT 'game', x.target_id, NULL, x.source
    FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS x(target_id bigint, source text)
    ON CONFLICT DO NOTHING
  `;
  discovered += unique.length;
}

async function enqueueCreators(creators) {
  const unique = [...new Map(creators.map(c => [`${c.type}:${c.id}`, c])).values()];
  if (!unique.length) return;
  for (const c of unique) {
    await sql`
      INSERT INTO creators (creator_id,creator_type,name)
      VALUES (${c.id},${c.type},${c.name || null})
      ON CONFLICT (creator_id,creator_type) DO UPDATE SET name=COALESCE(EXCLUDED.name,creators.name)
    `;
    await sql`
      INSERT INTO discovery_queue (target_type,target_id,creator_type,source)
      VALUES ('creator',${c.id},${c.type},'creator-graph')
      ON CONFLICT DO NOTHING
    `;
  }
}

async function discoverSearchTopics() {
  const [state] = await sql`SELECT cursor FROM discovery_cursors WHERE source='omni-search-topic-offset'`;
  const offset = Number(state?.cursor ?? 0) % topics.length;
  const selected = Array.from({ length: 18 }, (_, i) => topics[(offset + i) % topics.length]).filter(Boolean);
  await sql`
    INSERT INTO discovery_cursors (source,cursor)
    VALUES ('omni-search-topic-offset',${String((offset + selected.length) % topics.length)})
    ON CONFLICT (source) DO UPDATE SET cursor=EXCLUDED.cursor,updated_at=NOW()
  `;
  for (const topic of selected) {
    const key = `omni:${topic}`;
    const [saved] = await sql`SELECT cursor,session_id FROM discovery_cursors WHERE source=${key}`;
    const sessionId = saved?.session_id || session();
    const url = new URL('https://apis.roblox.com/search-api/omni-search');
    url.searchParams.set('searchQuery', topic);
    url.searchParams.set('pageToken', saved?.cursor ?? '');
    url.searchParams.set('sessionId', sessionId);
    url.searchParams.set('pageType', 'Game');
    try {
      const data = await roblox(url);
      const found = extract(data);
      await enqueueGames(found.games, key);
      await enqueueCreators(found.creators);
      const next = typeof data?.nextPageToken === 'string' ? data.nextPageToken : '';
      await sql`
        INSERT INTO discovery_cursors (source,cursor,session_id,last_error)
        VALUES (${key},${next || null},${next ? sessionId : session()},NULL)
        ON CONFLICT (source) DO UPDATE SET cursor=EXCLUDED.cursor,session_id=EXCLUDED.session_id,updated_at=NOW(),last_error=NULL
      `;
    } catch (error) {
      failed++;
      await sql`INSERT INTO discovery_cursors (source,last_error) VALUES (${key},${String(error).slice(0,1000)}) ON CONFLICT (source) DO UPDATE SET last_error=EXCLUDED.last_error,updated_at=NOW()`;
      console.error('Search topic failed:', topic, String(error));
    }
    await sleep(300);
  }
}

async function discoverExplore() {
  const sid = session();
  try {
    const sorts = await roblox(`https://apis.roblox.com/explore-api/v1/get-sorts?sessionId=${sid}&device=computer&country=all`);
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
        const data = await roblox(`https://apis.roblox.com/explore-api/v1/get-sort-content?sessionId=${sid}&sortId=${encodeURIComponent(sortId)}&device=computer&country=all`);
        const found = extract(data);
        await enqueueGames(found.games, `explore:${sortId}`);
        await enqueueCreators(found.creators);
      } catch (error) { failed++; console.warn('Explore sort failed', sortId, String(error)); }
      await sleep(250);
    }
  } catch (error) { failed++; console.warn('Explore feed unavailable', String(error)); }
}

async function enrichGames() {
  // Requeue existing games by activity tier; preserve every record, including zero-player gems.
  await sql`
    INSERT INTO discovery_queue (target_type,target_id,creator_type,source,priority)
    SELECT 'game',universe_id,NULL,'scheduled-refresh',
      CASE WHEN playing>=1000 THEN 100 WHEN playing>=100 THEN 50 ELSE 0 END
    FROM games
    WHERE refreshed_at < CASE
      WHEN playing>=1000 THEN NOW()-INTERVAL '15 minutes'
      WHEN playing>=100 THEN NOW()-INTERVAL '1 hour'
      ELSE NOW()-INTERVAL '7 days' END
    ON CONFLICT (target_type,target_id,creator_type,source)
    DO UPDATE SET completed_at=NULL,available_at=NOW(),attempts=0,last_error=NULL,
      priority=EXCLUDED.priority
    WHERE discovery_queue.completed_at IS NOT NULL
  `;
  const queued = await sql`
    SELECT queue_id,target_id FROM discovery_queue
    WHERE target_type='game' AND completed_at IS NULL AND available_at<=NOW()
    ORDER BY priority DESC,queue_id LIMIT 500
  `;
  const ids = queued.map(row => Number(row.target_id));
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
    try {
      const csv = batch.join(',');
      const [details, votes, thumbs] = await Promise.all([
        roblox(`https://games.roblox.com/v1/games?universeIds=${csv}`),
        roblox(`https://games.roblox.com/v1/games/votes?universeIds=${csv}`).catch(() => ({ data: [] })),
        roblox(`https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=${csv}&countPerUniverse=1&defaults=false&size=768x432&format=Webp&isCircular=false`).catch(() => ({ data: [] }))
      ]);
      const voteMap = new Map((votes.data ?? []).map(v => [Number(v.id), v]));
      const imageMap = new Map((thumbs.data ?? []).map(t => [Number(t.universeId), t.thumbnails?.find(x => x.state === 'Completed')?.imageUrl ?? null]));
      const records = (details.data ?? []).map(g => {
        const vote = voteMap.get(Number(g.id));
        const total = Number(vote?.upVotes ?? 0) + Number(vote?.downVotes ?? 0);
        const creator = g.creator ?? {};
        const type = /group/i.test(String(creator.type ?? g.creatorType)) ? 'Group' : 'User';
        return {
          universe_id: Number(g.id), place_id: Number(g.rootPlaceId ?? 0), name: String(g.name ?? 'Untitled experience'),
          slug: `${String(g.name ?? 'experience').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'') || 'experience'}-${g.id}`,
          description: String(g.description ?? ''), playing: Number(g.playing ?? 0), visits: Number(g.visits ?? 0),
          genre: String(g.genre_l1 ?? g.genre ?? 'Other'), subgenre: String(g.genre_l2 ?? ''),
          image: imageMap.get(Number(g.id)) ?? null, rating: total ? Number(vote.upVotes) / total * 100 : null,
          up_votes: vote?.upVotes ?? null, down_votes: vote?.downVotes ?? null,
          updated_at: g.updated ?? null, max_players: Number(g.maxPlayers ?? 1),
          creator_id: Number(creator.id ?? g.creatorId ?? 0) || null,
          creator_type: Number(creator.id ?? g.creatorId ?? 0) ? type : null,
          creator_name: String(creator.name ?? '')
        };
      });
      if (records.length) {
        await sql`
          INSERT INTO games (universe_id,place_id,name,slug,description,playing,visits,genre,subgenre,image,rating,up_votes,down_votes,updated_at,max_players,creator_id,creator_type,creator_name,quality_status,refreshed_at,last_seen_at)
          SELECT x.universe_id,x.place_id,x.name,x.slug,x.description,x.playing,x.visits,x.genre,x.subgenre,x.image,x.rating,x.up_votes,x.down_votes,x.updated_at,x.max_players,x.creator_id,x.creator_type,x.creator_name,
                 CASE WHEN x.playing>0 THEN 'active' WHEN x.visits>1000 THEN 'established' ELSE 'unverified' END,NOW(),NOW()
          FROM jsonb_to_recordset(${JSON.stringify(records)}::jsonb) AS x(
            universe_id bigint,place_id bigint,name text,slug text,description text,playing integer,visits bigint,genre text,subgenre text,image text,rating numeric,up_votes bigint,down_votes bigint,updated_at timestamptz,max_players integer,creator_id bigint,creator_type text,creator_name text)
          ON CONFLICT (universe_id) DO UPDATE SET
            place_id=EXCLUDED.place_id,name=EXCLUDED.name,slug=EXCLUDED.slug,description=EXCLUDED.description,
            playing=EXCLUDED.playing,visits=EXCLUDED.visits,genre=EXCLUDED.genre,subgenre=EXCLUDED.subgenre,
            image=COALESCE(EXCLUDED.image,games.image),rating=EXCLUDED.rating,up_votes=EXCLUDED.up_votes,
            down_votes=EXCLUDED.down_votes,updated_at=EXCLUDED.updated_at,max_players=EXCLUDED.max_players,
            creator_id=EXCLUDED.creator_id,creator_type=EXCLUDED.creator_type,creator_name=EXCLUDED.creator_name,
            quality_status=EXCLUDED.quality_status,refreshed_at=NOW(),last_seen_at=NOW()
        `;
        await enqueueCreators(records.filter(r => r.creator_id && r.creator_type).map(r => ({ id:r.creator_id,type:r.creator_type,name:r.creator_name })));
        await sql`
          INSERT INTO creator_games (creator_id,creator_type,universe_id)
          SELECT x.creator_id,x.creator_type,x.universe_id
          FROM jsonb_to_recordset(${JSON.stringify(records)}::jsonb) AS x(creator_id bigint,creator_type text,universe_id bigint)
          WHERE x.creator_id IS NOT NULL AND x.creator_type IS NOT NULL
          ON CONFLICT DO NOTHING
        `;
        const snapshots = records.map(r => ({ universe_id:r.universe_id,playing:r.playing,visits:r.visits }));
        await sql`
          INSERT INTO player_snapshots (universe_id,playing,visits)
          SELECT x.universe_id,x.playing,x.visits FROM jsonb_to_recordset(${JSON.stringify(snapshots)}::jsonb) AS x(universe_id bigint,playing integer,visits bigint)
          ON CONFLICT DO NOTHING
        `;
        enriched += records.length;
      }
      await sql`UPDATE discovery_queue SET completed_at=NOW(),locked_at=NULL,last_error=NULL WHERE target_type='game' AND target_id=ANY(${batch}::bigint[])`;
    } catch (error) {
      failed++;
      await sql`UPDATE discovery_queue SET attempts=attempts+1,available_at=NOW()+LEAST(INTERVAL '6 hours',INTERVAL '1 minute'*POWER(2,LEAST(attempts,8))),last_error=${String(error).slice(0,1000)} WHERE target_type='game' AND target_id=ANY(${batch}::bigint[])`;
      console.error('Game batch failed', String(error));
    }
    await sleep(350);
  }
}

async function crawlCreators() {
  const creators = await sql`
    SELECT c.creator_id,c.creator_type,c.name,c.next_page_cursor
    FROM creators c
    JOIN discovery_queue q ON q.target_type='creator' AND q.target_id=c.creator_id AND q.creator_type=c.creator_type
    WHERE q.completed_at IS NULL AND q.available_at<=NOW()
    ORDER BY q.priority DESC,q.queue_id LIMIT 40
  `;
  for (const creator of creators) {
    const endpoint = creator.creator_type === 'Group'
      ? `https://games.roblox.com/v2/groups/${creator.creator_id}/games?accessFilter=Public&limit=100&sortOrder=Desc`
      : `https://games.roblox.com/v2/users/${creator.creator_id}/games?accessFilter=Public&limit=100&sortOrder=Desc`;
    const url = new URL(endpoint);
    if (creator.next_page_cursor) url.searchParams.set('cursor', creator.next_page_cursor);
    try {
      const data = await roblox(url);
      const games = (data.data ?? []).map(g => Number(g.id ?? g.universeId)).filter(id => Number.isSafeInteger(id) && id > 0);
      await enqueueGames(games, `creator:${creator.creator_type}:${creator.creator_id}`);
      const next = data.nextPageCursor ?? null;
      await sql`UPDATE creators SET next_page_cursor=${next},last_crawled_at=NOW(),exhausted_at=CASE WHEN ${next}::text IS NULL THEN NOW() ELSE NULL END WHERE creator_id=${creator.creator_id} AND creator_type=${creator.creator_type}`;
      await sql`UPDATE discovery_queue SET completed_at=CASE WHEN ${next}::text IS NULL THEN NOW() ELSE NULL END,available_at=CASE WHEN ${next}::text IS NULL THEN NOW()+INTERVAL '30 days' ELSE NOW()+INTERVAL '1 minute' END WHERE target_type='creator' AND target_id=${creator.creator_id} AND creator_type=${creator.creator_type}`;
    } catch (error) {
      failed++;
      await sql`UPDATE discovery_queue SET attempts=attempts+1,available_at=NOW()+INTERVAL '30 minutes',last_error=${String(error).slice(0,1000)} WHERE target_type='creator' AND target_id=${creator.creator_id} AND creator_type=${creator.creator_type}`;
      console.error('Creator crawl failed', creator.creator_id, String(error));
    }
    await sleep(300);
  }
}

await sql`INSERT INTO crawl_runs (source) VALUES ('scheduled-discovery')`;
try {
  // Import legacy discoveries once, so the first database run starts with the known IDs.
  try {
    const legacy = JSON.parse(await readFile(new URL('./roblox-index-state.json', import.meta.url), 'utf8'));
    await enqueueGames((legacy.ids ?? []).map(Number), 'legacy-index-migration');
  } catch {}
  await discoverExplore();
  await discoverSearchTopics();
  await crawlCreators();
  await enrichGames();
  const [counts] = await sql`SELECT COUNT(*)::int AS games FROM games`;
  console.log(JSON.stringify({ discovered, enriched, failed, totalIndexed:Number(counts?.games ?? 0), durationMs:Date.now()-started }));
  await sql`UPDATE crawl_runs SET finished_at=NOW(),discovered_count=${discovered},enriched_count=${enriched},failed_count=${failed},details=${JSON.stringify({durationMs:Date.now()-started})}::jsonb WHERE run_id=(SELECT MAX(run_id) FROM crawl_runs)`;
} catch (error) {
  await sql`UPDATE crawl_runs SET finished_at=NOW(),failed_count=failed_count+1,details=${JSON.stringify({error:String(error)})}::jsonb WHERE run_id=(SELECT MAX(run_id) FROM crawl_runs)`;
  throw error;
}
