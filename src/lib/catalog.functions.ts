import { createServerFn } from '@tanstack/react-start';
import { readCatalog } from './roblox.server';
export const getCatalog=createServerFn({method:'GET'}).handler(()=>readCatalog());
