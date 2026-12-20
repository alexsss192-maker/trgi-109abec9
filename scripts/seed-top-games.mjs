const SITE=(process.env.TRGI_SITE_URL||process.env.SITE_URL||'').replace(/\/$/,'');
const SECRET=process.env.INGEST_SECRET;
if(!SITE||!SECRET)throw new Error('Set TRGI_SITE_URL and INGEST_SECRET.');
const TARGET=Math.max(100,Math.min(1000,Number(process.env.TRGI_SEED_LIMIT||1000)));
const BATCH=Math.max(50,Math.min(200,Number(process.env.TRGI_BATCH_SIZE||150)));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function get(url){
 for(let a=0;a<5;a++){
  try{
   const r=await fetch(url,{headers:{accept:'application/json'},signal:AbortSignal.timeout(20000)});
   if(r.ok)return await r.json();
   if(r.status!==429&&r.status<500)throw new Error('Roblox HTTP '+r.status);
   const retry=Number(r.headers.get('retry-after'));await sleep(retry>0?Math.min(retry*1000,15000):1000*2**a);
  }catch(e){if(a===4)throw e;await sleep(500*2**a);}
 }
 throw new Error('Roblox request retries exhausted');
}
const ids=new Set();
function collect(v){
 if(!v||typeof v!=='object')return;
 if(Array.isArray(v)){v.forEach(collect);return;}
 for(const k of ['universeId','universeID','universe_id']){const n=Number(v[k]);if(Number.isSafeInteger(n)&&n>0)ids.add(n);}
 if(v.rootPlaceId&&Number.isSafeInteger(Number(v.id))&&Number(v.id)>0)ids.add(Number(v.id));
 Object.values(v).forEach(x=>{if(x&&typeof x==='object')collect(x);});
}
const sid=crypto.randomUUID();
const sortResponse=await get('https://apis.roblox.com/explore-api/v1/get-sorts?sessionId='+sid+'&device=computer&country=all');
const sorts=new Set(['top-playing-now','top-trending','up-and-coming','top-revisited','fun-with-friends']);
(function walk(v){if(!v||typeof v!=='object')return;if(Array.isArray(v)){v.forEach(walk);return;}if(typeof v.sortId==='string')sorts.add(v.sortId);Object.values(v).forEach(x=>{if(x&&typeof x==='object')walk(x);});})(sortResponse);
for(const sort of [...sorts]){
 if(ids.size>=TARGET)break;
 let token='';const seen=new Set();
 for(let p=0;p<25&&ids.size<TARGET;p++){
  const u=new URL('https://apis.roblox.com/explore-api/v1/get-sort-content');u.searchParams.set('sessionId',sid);u.searchParams.set('sortId',sort);u.searchParams.set('device','computer');u.searchParams.set('country','all');if(token)u.searchParams.set('pageToken',token);
  const d=await get(u);collect(d);const next=d.nextPageToken||d.nextPageCursor||'';if(typeof next!=='string'||!next||seen.has(next))break;seen.add(next);token=next;await sleep(180);
 }
}
const topics=['popular','trending','most played','top games','obby','roleplay','simulator','horror','tycoon','anime','rpg','racing','survival','adventure','pets','story','fashion','building','tower defense','fighting','battlegrounds','shooter','football','soccer','basketball','parkour','open world','multiplayer','friends','new games','underrated'];
for(const q of topics){
 if(ids.size>=TARGET)break;
 let token='';const seen=new Set();
 for(let p=0;p<10&&ids.size<TARGET;p++){
  const u=new URL('https://apis.roblox.com/search-api/omni-search');u.searchParams.set('searchQuery',q);u.searchParams.set('pageToken',token);u.searchParams.set('sessionId',sid);u.searchParams.set('pageType','Game');
  const d=await get(u);collect(d);const next=typeof d.nextPageToken==='string'?d.nextPageToken:'';if(!next||seen.has(next))break;seen.add(next);token=next;await sleep(120);
 }
}
const list=[...ids].slice(0,TARGET);console.log('Discovered '+list.length+' universe IDs. Fetching real metadata.');
const games=[];
for(let i=0;i<list.length;i+=50){
 const csv=list.slice(i,i+50).join(',');
 const [d,v,t]=await Promise.all([
  get('https://games.roblox.com/v1/games?universeIds='+csv),
  get('https://games.roblox.com/v1/games/votes?universeIds='+csv).catch(()=>({data:[]})),
  get('https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds='+csv+'&countPerUniverse=1&defaults=false&size=768x432&format=Webp&isCircular=false').catch(()=>({data:[]})),
 ]);
 const vm=new Map((v.data||[]).map(x=>[Number(x.id),x])),im=new Map((t.data||[]).map(x=>[Number(x.universeId),x.thumbnails?.find(y=>y.state==='Completed')?.imageUrl||null]));
 for(const g of d.data||[]){
  const id=Number(g.id),vote=vm.get(id),total=Number(vote?.upVotes||0)+Number(vote?.downVotes||0),name=String(g.name||'Untitled experience'),creator=g.creator||{},cid=Number(creator.id||0);
  games.push({universe_id:id,place_id:Number(g.rootPlaceId||0),name:name.slice(0,200),slug:(name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,200)||'experience')+'-'+id,description:String(g.description||'').slice(0,10000),playing:Number(g.playing||0),visits:Number(g.visits||0),genre:String(g.genre_l1||g.genre||'Other').slice(0,100),subgenre:String(g.genre_l2||'').slice(0,100),image:im.get(id)||null,rating:total?Number(vote.upVotes)/total*100:null,up_votes:vote?.upVotes??null,down_votes:vote?.downVotes??null,updated_at:g.updated||null,max_players:Math.max(1,Number(g.maxPlayers||1)),creator_id:cid>0?cid:null,creator_type:cid>0?(/group/i.test(String(creator.type))?'Group':'User'):null,creator_name:creator.name?String(creator.name).slice(0,200):null});
 }
 await sleep(150);
}
games.sort((a,b)=>b.playing-a.playing);
let upserted=0;
for(let i=0;i<games.length;i+=BATCH){
 const r=await fetch(SITE+'/api/public/ingest',{method:'POST',headers:{'content-type':'application/json','x-ingest-secret':SECRET},body:JSON.stringify({games:games.slice(i,i+BATCH)}),signal:AbortSignal.timeout(45000)});
 if(!r.ok)throw new Error('Ingest HTTP '+r.status+': '+(await r.text()).slice(0,500));
 const data=await r.json();upserted+=Number(data.upserted||data.received||0);
 console.log('Uploaded '+Math.min(i+BATCH,games.length)+'/'+games.length);
}
console.log(JSON.stringify({discovered:list.length,enriched:games.length,upserted,topPlaying:games.slice(0,10).map(g=>({name:g.name,playing:g.playing}))}));
