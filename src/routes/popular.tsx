import { createFileRoute } from '@tanstack/react-router';
import { catalogQuery } from '@/lib/catalog-query';
import { metadata } from '@/lib/catalog';
import { searchSchema } from '@/lib/search-schema';
import { Browse } from '@/components/browse';
import { CatalogPending, RouteError } from '@/components/catalog-state';
export const Route=createFileRoute('/popular')({validateSearch:searchSchema,loader:({context})=>context.queryClient.ensureQueryData(catalogQuery),head:()=>({meta:metadata('Popular Roblox Games | TRGI','Explore the most played Roblox games in the TRGI index with current player counts and official ratings.')}),component:()=> <Browse mode="popular"/>,pendingComponent:CatalogPending,errorComponent:RouteError});
