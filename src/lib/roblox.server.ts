import { slugify, type Catalog, type Game } from './catalog';
// Stable universe identifiers, not invented metadata. All displayed fields come from Roblox.
const universeIds = [994732206,245662005,383310974,1000233041,1686885941,2440500124,2619619496,2316994223,111958650,650498636,88070565,6035872082,5361032378,3317771874,3462404408,1537690962,47545,321778215,658757714,212154879,926687383,115797356,2008546478,2239430935,4372279972,442738337,7018190066,4777817887,5293755937,110400634,1526814825,66654135];
let cache: Catalog | null = null;
let pending: Promise<Catalog> | null = null;
async function request(url: string) {
 for(let attempt=0;attempt<2;attempt++) {
 try { const r=await fetch(url,{signal:AbortSignal.timeout(12000)}); if(r.ok) return await r.json(); if(r.status!==429&&r.status<500) throw new Error(`Roblox ${r.status}`); } catch(e) { if(attempt===1) throw e; }
 }
 throw new Error('Roblox unavailable');
}
async function load(): Promise<Catalog> {
 const ids=universeIds.join(',');
 try {
 const [details, images, votes]=await Promise.all([
 request(`https://games.roblox.com/v1/games?universeIds=${ids}`),
 request(`https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds=${ids}&countPerUniverse=1&defaults=false&size=768x432&format=Webp&isCircular=false`).catch(()=>({data:[]})),
 request(`https://games.roblox.com/v1/games/votes?universeIds=${ids}`).catch(()=>({data:[]})),
 ]);
 type Raw={id:number;rootPlaceId:number;name:string;description:string;playing:number;visits:number;genre:string;genre_l1?:string;genre_l2?:string;updated:string;maxPlayers:number};
 type Image={universeId:number;thumbnails?:{state:string;imageUrl:string}[]};
 type Votes={id:number;upVotes:number;downVotes:number};
 const games:Game[]=(details.data as Raw[]).map(g=>{
 const image=(images.data as Image[]).find(i=>i.universeId===g.id)?.thumbnails?.find(t=>t.state==='Completed')?.imageUrl??null;
 const v=(votes.data as Votes[]).find(v=>v.id===g.id); const total=v?(v.upVotes+v.downVotes):0;
 return {id:g.id,placeId:g.rootPlaceId,name:g.name,slug:`${slugify(g.name)}-${g.id}`,description:g.description,playing:g.playing,visits:g.visits,genre:g.genre_l1||g.genre,subgenre:g.genre_l2||'',updated:g.updated,maxPlayers:g.maxPlayers,image,rating:v&&total>0?Math.round(v.upVotes/total*100):null,upVotes:v?.upVotes??null,downVotes:v?.downVotes??null};
 });
 cache={games,fetchedAt:new Date().toISOString(),error:null,stale:false}; return cache;
 }catch(e){console.error('Roblox provider unavailable',e);return cache?{...cache,stale:true,error:'Roblox is temporarily unavailable. Showing the last verified update.'}:{games:[],fetchedAt:null,stale:false,error:'Roblox is temporarily unavailable. Please try again shortly.'};}
}
export async function readCatalog():Promise<Catalog> {
 if(cache?.fetchedAt&&Date.now()-Date.parse(cache.fetchedAt)<60000) return cache;
 if(pending) return pending;
 pending=load(); try{return await pending;}finally{pending=null;}
}
