import { useRouter } from '@tanstack/react-router';
import { AlertCircle, RefreshCw } from 'lucide-react';
import type { Catalog } from '@/lib/catalog';
export function DataStatus({catalog}:{catalog:Catalog}){const router=useRouter();return catalog.error?<div className="data-warning" role="status"><AlertCircle size={18}/><span>{catalog.error}</span><button onClick={()=>router.invalidate()}><RefreshCw size={14}/>Try again</button></div>:null;}
export function CatalogPending(){return <main className="container pending"><div className="skeleton skeleton-hero"/><div className="game-grid">{[1,2,3,4,5,6].map(i=><div className="skeleton skeleton-card" key={i}/>)}</div></main>;}
export function RouteError(){const router=useRouter();return <main className="container empty-state"><AlertCircle/><h1>We couldn’t load these games.</h1><p>Please try again in a moment.</p><button className="primary-button" onClick={()=>router.invalidate()}>Try again</button></main>;}
export function EmptyState(){return <div className="empty-state"><h2>No games found</h2><p>Try another search or clear your filters. Only verified games are shown.</p></div>;}
