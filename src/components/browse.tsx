import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { Search, SlidersHorizontal, X, ArrowRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { catalogQuery } from '@/lib/catalog-query';
import { filterGames, type Filters } from '@/lib/catalog';
import { GameCard } from './game-card';
import { DataStatus, EmptyState } from './catalog-state';
export function Browse({mode='discover'}:{mode?:'discover'|'popular'|'trending'}) {
 const {data}=useSuspenseQuery(catalogQuery);const search:Filters=useSearch({strict:false}); const navigate=useNavigate();const [q,setQ]=useState(search.q??'');const [page,setPage]=useState(1);const loadMoreRef=useRef<HTMLDivElement|null>(null);const loadingMore=useRef(false);
 function update(next:Filters){setPage(1);navigate({to:mode==='popular'?'/popular':mode==='trending'?'/trending':'/discover',search:{...search,...next,page:1}});}
 const f={...search,sort:search.sort??(mode==='trending'?'updated':'players')};const games=filterGames(data.games,f);const visible=games.slice(0,page*18);const maxPage=Math.ceil(games.length/18);const genres=Array.from(new Set(['Adventure','Roleplay','Horror','Simulation','Action','Obby',...data.games.map(g=>g.genre)])).sort();
 useEffect(()=>{setPage(1);},[search.q,search.genre,search.players,search.rating,search.sort]);
 useEffect(()=>{
  loadingMore.current=false;
  const node=loadMoreRef.current;
  if(!node||page>=maxPage)return;
  const observer=new IntersectionObserver(entries=>{
   if(entries.some(entry=>entry.isIntersecting)&&!loadingMore.current){
    loadingMore.current=true;
    setPage(current=>Math.min(current+1,maxPage));
   }
  },{rootMargin:'600px 0px'});
  observer.observe(node);
  return ()=>observer.disconnect();
 },[page,maxPage]);
 const title=mode==='popular'?'Popular right now':mode==='trending'?'Trending experiences':'Find your next adventure.';
 return <main className="container browse-page"><div className="browse-heading"><span className="eyebrow">THE ROBLOX GAME INDEX</span><h1>{title}</h1><p>{mode==='popular'?'Explore the games bringing Roblox players together right now.':mode==='trending'?'Active experiences, ordered by their latest Roblox update. This is not a player-growth ranking.':'Big adventures. Hidden gems. There’s a Roblox world for everyone.'}</p></div><DataStatus catalog={data}/><form className="browse-search" onSubmit={e=>{e.preventDefault();update({q});}}><Search size={22}/><input aria-label="Search the game index" placeholder="Try ‘scary games with friends’ or ‘similar to Blox Fruits’" value={q} onChange={e=>setQ(e.target.value)} list="game-suggestions"/><datalist id="game-suggestions">{data.games.filter(g=>q.length>1&&g.name.toLowerCase().includes(q.toLowerCase())).slice(0,6).map(g=><option key={g.id} value={g.name}/>)}</datalist>{q&&<button type="button" aria-label="Clear search" onClick={()=>{setQ('');update({q:''});}}><X size={18}/></button>}<button className="primary-button" type="submit">Search <ArrowRight size={16}/></button></form><div className="filter-bar"><span className="filter-label"><SlidersHorizontal size={17}/>Filters</span><Filter label="Genre" value={search.genre||'all'} onChange={v=>update({genre:v==='all'?'':v})} options={[['all','All genres'],...genres.map(g=>[g,g])]}/><Filter label="Current players" value={search.players||'all'} onChange={v=>update({players:v==='all'?'':v})} options={[["all","Any player count"],["1000","1,000+ playing"],["10000","10,000+ playing"],["100000","100,000+ playing"]]}/><Filter label="Roblox rating" value={search.rating||'all'} onChange={v=>update({rating:v==='all'?'':v})} options={[["all","Any rating"],["80","80%+ likes"],["90","90%+ likes"],["95","95%+ likes"]]}/><button className="clear-filters" onClick={()=>{setQ('');navigate({to:mode==='popular'?'/popular':mode==='trending'?'/trending':'/discover',search:{}});}}>Clear all</button></div><div className="results-heading"><span><strong>{games.length}</strong> {search.q?`results for “${search.q}”`:'experiences'}<span className="results-scope"> · in the TRGI index</span></span><Filter label="Sort games" value={f.sort} onChange={v=>update({sort:v})} options={[["players","Most players"],["rating","Highest rated"],["visits","Most visits"],["updated","Recently updated"]]}/></div>{visible.length?<div className="game-grid">{visible.map(g=><GameCard game={g} key={g.id}/>)}</div>:<EmptyState/>}{games.length>visible.length&&<div className="load-more" ref={loadMoreRef} aria-label="Loading more games"><span className="live-dot"/>Loading more games as you scroll…</div>}<div className="catalog-note"><span><span className="live-dot"/>Player counts refresh every minute</span><Link to="/">Back to discovery <ArrowRight size={14}/></Link></div></main>;
}
function Filter({label,value,onChange,options}:{label:string;value:string;onChange:(v:string)=>void;options:string[][]}) {return <Select value={value} onValueChange={onChange}><SelectTrigger aria-label={label} className="filter-select"><SelectValue/></SelectTrigger><SelectContent>{options.map(o=>o[0]&&o[1]?<SelectItem key={o[0]} value={o[0]}>{o[1]}</SelectItem>:null)}</SelectContent></Select>;}
