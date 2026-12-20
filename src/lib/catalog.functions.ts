import { createServerFn } from '@tanstack/react-start';
import { readCatalog } from './roblox.server';
import { readCatalogFromDatabase } from './database.server';

export const getCatalog = createServerFn({ method: 'GET' }).handler(async () => {
  const databaseUrl = process.env['DATABASE_URL'];
  if (databaseUrl) {
    try {
      return await readCatalogFromDatabase(databaseUrl);
    } catch (error) {
      console.error('PostgreSQL catalog read failed; falling back to Roblox discovery', error);
    }
  }
  return readCatalog();
});
