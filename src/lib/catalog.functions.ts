import { createServerFn } from '@tanstack/react-start';
import { readCatalog } from './roblox.server';

export const getCatalog = createServerFn({ method: 'GET' }).handler(async () => {
  try {
    const { readCatalogFromDatabase } = await import('./database.server');
    return await readCatalogFromDatabase();
  } catch (error) {
    console.error('Supabase catalog read failed; using live Roblox discovery fallback', error);
    return readCatalog();
  }
});
