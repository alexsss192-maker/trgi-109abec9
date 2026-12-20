import { createFileRoute } from '@tanstack/react-router';
import { catalogQuery } from '@/lib/catalog-query';
import { metadata } from '@/lib/catalog';
import { searchSchema } from '@/lib/search-schema';
import { Browse } from '@/components/browse';
import { CatalogPending, RouteError } from '@/components/catalog-state';
export const Route=createFileRoute('/discover')({validateSearch:searchSchema,loader:({context})=>context.queryClient.ensureQueryData(catalogQuery),head:()=>({meta:metadata('Discover Roblox Games | TRGI','Search Roblox games and combine genre, player count, and Roblox rating filters to find your next favorite experience.')}),component:()=> <Browse mode="discover"/>,pendingComponent:CatalogPending,errorComponent:RouteError});
