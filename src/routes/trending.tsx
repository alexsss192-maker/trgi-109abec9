import { createFileRoute } from '@tanstack/react-router';
import { catalogQuery } from '@/lib/catalog-query';
import { metadata } from '@/lib/catalog';
import { searchSchema } from '@/lib/search-schema';
import { Browse } from '@/components/browse';
import { CatalogPending, RouteError } from '@/components/catalog-state';
export const Route=createFileRoute('/trending')({validateSearch:searchSchema,loader:({context})=>context.queryClient.ensureQueryData(catalogQuery),head:()=>({meta:metadata('Trending Roblox Experiences | TRGI','Browse active Roblox experiences with recent updates and official game metadata in the TRGI index.')}),component:()=> <Browse mode="trending"/>,pendingComponent:CatalogPending,errorComponent:RouteError});
