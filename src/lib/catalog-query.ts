import { queryOptions } from '@tanstack/react-query';
import { getCatalog } from './catalog.functions';
export const catalogQuery=queryOptions({queryKey:['roblox-catalog'],queryFn:()=>getCatalog(),staleTime:60000,refetchInterval:60000,retry:1});
