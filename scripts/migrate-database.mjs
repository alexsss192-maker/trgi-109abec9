import { readFile } from 'node:fs/promises';
import { neon } from '@neondatabase/serverless';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required. Configure it as a GitHub Actions secret.');
const sql = neon(url);
const migration = await readFile(new URL('../database/migrations/001_initial.sql', import.meta.url), 'utf8');
const statements = migration.split(';').map(part => part.trim()).filter(Boolean);
for (const statement of statements) {
  await sql.query(statement);
}
console.log(`Applied ${statements.length} PostgreSQL migration statements.`);
