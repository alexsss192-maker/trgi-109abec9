import { readFile, writeFile } from 'node:fs/promises';

const SITE=(process.env.TRGI_SITE_URL||process.env.SITE_URL||'').replace(/\/$/,'');
const SECRET=process.env.INGEST_SECRET;
if(!SITE||!SECRET) throw new Error('Set TRGI_SITE_URL and INGEST_SECRET.');
const CONCURRENCY=Math.max(1,Math.min(6,Number(process.env.TRGI_CONCURRENCY||4)));
const MAX_IDS=Math.max(1000,Number(process.env.TRGI_MAX_IDS||30000));
const MAX_PAGES=Math.max(1,Number(process.env.TRGI_PAGES_PER_QUERY||8));
const BATCH=Math.max(50,Math.min(200,Number(process.env.TRGI_BATCH_SIZE||150)));
const STATE=new URL('./roblox-ingest-state.json',import.meta.url);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const phrases='top games,popular games,trending games,new games,most played,obby,roleplay,simulator,simulation,horror,tycoon,anime,rpg,racing,hangout,survival,sports,adventure,pets,story,fashion,building,music,tower defense,mystery,puzzle,parkour,life,restaurant,farming,zombie,superhero,driving,escape,strategy,open world,school roleplay,family roleplay,clicker,fighting,battlegrounds,islands,combat,shooter,fps,pvp,pve,social,multiplayer,co op,casual,competitive,battle royale,platformer,survival crafting,mining,fishing,cooking,trains,flight,planes,boats,cars,motorcycles,football,soccer,basketball,baseball,hockey,volleyball,golf,tennis,wrestling,boxing,skating,dance,rhythm,drawing,painting,design,makeover,dress up,runway,city builder,space,galaxy,aliens,fantasy,magic,dragons,monsters,vampires,ghosts,backrooms,maze,detective,investigation,crime,heist,stealth,quest,dungeon,raid,boss,incremental,idle,merge,collection,animals,horses,cats,dogs,farming simulator,garden, aquarium,zoo,wildlife,theme park,rollercoaster,waterpark,sandbox,creative,house builder,interior design,medieval,kingdom,castle,war strategy,ww2,military,naval,aircraft,drift,street racing,formula racing,rally,kart,motocross,mechanic,dealership,gas station,delivery,retail,supermarket,business,hotel,resort,cafe,bakery,pizza,sushi,airport,airline,pilot,astronaut,planet exploration,school simulator,police roleplay,firefighter roleplay,hospital roleplay,prison roleplay,city roleplay,anime fighting,pet simulator,car driving,train simulator,flight simulator,restaurant tycoon,theme park tycoon'.split(',').map(s=>s.trim()).filter(Boolean);
const topics=[...new Set([...phrases,...phrases.filter(s=>s.length>4).map(s=>s.slice(0,3))])].slice(0,Number(process.env.TRGI_MAX_SEARCH_QUERIES||1200));
const state=await readFile(STATE,'utf8').then(JSON.parse).catch(()=>({ids:[],cursors:{},groups:[],users:[]}));
const ids=new Set((state.ids||[]).map(Number).filter(n=>Number.isSafeInteger(n)&&n>0));
const groups=new Set((state.groups||[]).map(Number));
const users=new Set((state.users||[]).map(Number));
for(const n of (process.env.TRGI_GROUP_IDS||'').split(',').map(Number))if(Number.isSafeInteger(n)&&n>0)groups.add(n);
for(const n of (process.env.TRGI_USER_IDS||'').split(',').map(Number))if(Number.isSafeInteger(n)&&n>0)users.add(n);
let failures=0;
async function get(url){
 let last;
 for(let a=0;a<5;a++){
  try{
   const r=await fetch(url,{headers:{accept:'application/json'},signal:AbortSignal.timeout(20000)});
   if(r.ok)return await r.json();
   if(r.status!==429&&r.status<500)throw new Error('Roblox HTTP '+r.status);
   const retry=Number(r.headers.get('retry-after'));await sleep(retry>0?Math.min(retry*1000,15000):Math.min(800*2**a,10000));
   last=new Error('Roblox HTTP '+r.status);
  }catch(e){last=e;if(a<4)await sleep(Math.min(500*2**a,8000));}
 }
 throw last||new Error('Roblox request failed');
}
function collect(v){
 if(!v||typeof v!=='object')return;
 if(Array.isArray(v)){v.forEach(collect);return;}
 for(const k of ['universeId','universeID','universe_id']){const n=Number(v[k]);if(Number.isSafeInteger(n)&&n>0)ids.add(n);}
 if(v.rootPlaceId&&Number.isSafeInteger(Number(v.id))&&Number(v.id)>0)ids.add(Number(v.id));
 const c=v.creator;if(c&&typeof c==='object'){const n=Number(c.id);if(n>0)(/group/i.test(String(c.type))?groups:users).add(n);}
 Object.values(v).forEach(x=>{if(x&&typeof x==='object')collect(x);});
}
function sortIds(v,out=new Set()){
 if(!v||typeof v!=='object')return out;
 if(Array.isArray(v)){v.forEach(x=>sortIds(x,out));return out;}
 if(typeof v.sortId==='string')out.add(v.sortId);
 Object.values(v).forEach(x=>{if(x&&typeof x==='object')sortIds(x,out);});return out;
}
async function parallel(list,limit,fn){
 let i=0;await Promise.all(Array.from({length:Math.min(limit,list.length)},async()=>{while(i<list.length){const x=list[i++];try{await fn(x);}catch(e){failures++;console.warn(String(e).slice(0,180));}}}));
}
async function explore(){
 const sid=crypto.randomUUID();const data=await get('https://apis.roblox.com/explore-api/v1/get-sorts?sessionId='+sid+'&device=computer&country=all');
 const sorts=[...sortIds(data)];for(const s of ['top-playing-now','top-trending','up-and-coming','top-revisited','fun-with-friends'])if(!sorts.includes(s))sorts.push(s);
 await parallel(sorts,2,async sort=>{
  let token='';const seen=new Set();
  for(let p=0;p<20&&ids.size<MAX_IDS;p++){
   const u=new URL('https://apis.roblox.com/explore-api/v1/get-sort-content');u.searchParams.set('sessionId',sid);u.searchParams.set('sortId',sort);u.searchParams.set('device','computer');u.searchParams.set('country','all');if(token)u.searchParams.set('pageToken',token);
   const d=await get(u);collect(d);const next=d.nextPageToken||d.nextPageCursor||'';if(typeof next!=='string'||!next||seen.has(next))break;seen.add(next);token=next;await sleep(150);
  }
 });
}
async function search(){
 await parallel(topics,CONCURRENCY,async q=>{
  state.cursors=state.cursors||{};
  const cursor=state.cursors[q]||{};
  const sid=cursor.sessionId||crypto.randomUUID();
  let token=cursor.token||'';const seen=new Set();
  for(let p=0;p<MAX_PAGES&&ids.size<MAX_IDS;p++){
   const u=new URL('https://apis.roblox.com/search-api/omni-search');u.searchParams.set('searchQuery',q);u.searchParams.set('pageToken',token);u.searchParams.set('sessionId',sid);u.searchParams.set('pageType','Game');
   const d=await get(u);collect(d);const next=typeof d.nextPageToken==='string'?d.nextPageToken:'';
   state.cursors[q]={sessionId:sid,token:next,updatedAt:new Date().toISOString()};
   if(!next||seen.has(next)){state.cursors[q].token='';break;}seen.add(next);token=next;await sleep(100);
  }
 });
}
async function related(){
 const frontier=[...ids];await parallel(frontier,CONCURRENCY,async id=>{
  if(ids.size>=MAX_IDS)return;const d=await get('https://games.roblox.com/v1/games/recommendations/game/'+id+'?maxRows=50');collect(d);await sleep(100);
 });
}
async function creatorCrawl(){
 const jobs=[...[...groups].map(id=>({type:'groups',id})),...[...users].map(id=>({type:'users',id}))];
 await parallel(jobs,3,async job=>{
  let cursor='';const seen=new Set();
  for(let p=0;p<10&&ids.size<MAX_IDS;p++){
   const u=new URL('https://games.roblox.com/v2/'+job.type+'/'+job.id+'/games');u.searchParams.set('accessFilter','Public');u.searchParams.set('limit',job.type==='groups'?'100':'50');u.searchParams.set('sortOrder','Desc');if(cursor)u.searchParams.set('cursor',cursor);
   const d=await get(u);collect(d);const next=d.nextPageCursor||'';if(!next||seen.has(next))break;seen.add(next);cursor=next;await sleep(120);
  }
 });
}
async function enrich(list){
 const out=[];
 for(let i=0;i<list.length;i+=50){
  const batch=list.slice(i,i+50),csv=batch.join(',');
  const [d,v,t]=await Promise.all([
   get('https://games.roblox.com/v1/games?universeIds='+csv),
   get('https://games.roblox.com/v1/games/votes?universeIds='+csv).catch(()=>({data:[]})),
   get('https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds='+csv+'&countPerUniverse=1&defaults=false&size=768x432&format=Webp&isCircular=false').catch(()=>({data:[]})),
  ]);
  const vm=new Map((v.data||[]).map(x=>[Number(x.id),x])),im=new Map((t.data||[]).map(x=>[Number(x.universeId),x.thumbnails?.find(y=>y.state==='Completed')?.imageUrl||null]));
  for(const g of d.data||[]){
   const id=Number(g.id),vote=vm.get(id),total=Number(vote?.upVotes||0)+Number(vote?.downVotes||0),c=g.creator||{},cid=Number(c.id||0),name=String(g.name||'Untitled experience');
   out.push({universe_id:id,place_id:Number(g.rootPlaceId||0),name:name.slice(0,200),slug:(name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,200)||'experience')+'-'+id,description:String(g.description||'').slice(0,10000),playing:Number(g.playing||0),visits:Number(g.visits||0),genre:String(g.genre_l1||g.genre||'Other').slice(0,100),subgenre:String(g.genre_l2||'').slice(0,100),image:im.get(id)||null,rating:total?Number(vote.upVotes)/total*100:null,up_votes:vote?.upVotes??null,down_votes:vote?.downVotes??null,updated_at:g.updated||null,max_players:Math.max(1,Number(g.maxPlayers||1)),creator_id:cid>0?cid:null,creator_type:cid>0?(/group/i.test(String(c.type))?'Group':'User'):null,creator_name:c.name?String(c.name).slice(0,200):null});
  }
  await sleep(150);
 }
 return out;
}
async function send(games){
 const r=await fetch(SITE+'/api/public/ingest',{method:'POST',headers:{'content-type':'application/json','x-ingest-secret':SECRET},body:JSON.stringify({games}),signal:AbortSignal.timeout(45000)});
 if(!r.ok)throw new Error('Ingest HTTP '+r.status+': '+(await r.text()).slice(0,500));return r.json();
}
console.log('TRGI crawl starting: '+topics.length+' search terms.');
await explore();await search();await related();await creatorCrawl();
const found=[...ids].slice(0,MAX_IDS);console.log('Discovered '+found.length+' unique universes.');
const games=await enrich(found);let upserted=0;
for(let i=0;i<games.length;i+=BATCH){const r=await send(games.slice(i,i+BATCH));upserted+=Number(r.upserted||r.received||0);console.log('Ingested '+Math.min(i+BATCH,games.length)+'/'+games.length);}
state.ids=[...ids].sort((a,b)=>a-b);state.groups=[...groups];state.users=[...users];state.updatedAt=new Date().toISOString();
await writeFile(STATE,JSON.stringify(state,null,2)+'\n');
console.log(JSON.stringify({discovered:found.length,enriched:games.length,upserted,searchTerms:topics.length,groupCreators:groups.size,userCreators:users.size,failures}));
