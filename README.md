# Trgi

Implement exactly the screenshot and nothing else

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://trgi.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/ad1b15d2-c06a-45b4-8ebc-4083fe0d797f).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

## PostgreSQL catalog

TRGI uses PostgreSQL as its persistent experience catalog. The app uses Neon's serverless HTTP driver so the database can be queried from the Cloudflare edge runtime.

### One-time setup

1. Create a PostgreSQL database (Neon is the recommended hosted provider).
2. Copy its pooled connection string.
3. Add the connection string as `DATABASE_URL` in the Lovable/Cloudflare server-side environment. Never use a `VITE_` prefix.
4. Add the same value as a GitHub Actions repository secret named `DATABASE_URL`.
5. Run the **PostgreSQL Roblox catalog ingestion** workflow once from the Actions tab. It applies `database/migrations/001_initial.sql`, seeds the legacy discovered IDs, and starts discovery.

The scheduled worker runs every 15 minutes when the Actions secret is configured. It discovers experiences through Roblox Explore and Omni-Search, expands group/user creator catalogs, enriches metadata in batches, records player snapshots, and requeues existing games on activity-based refresh intervals.

### Database tables

- `games`: canonical experience metadata keyed by Universe ID.
- `creators` and `creator_games`: creator graph and game relationships.
- `discovery_queue`: durable game and creator work queue with retries.
- `discovery_cursors`: persistent Omni-Search pagination state.
- `player_snapshots`: historical player/visit samples.
- `crawl_runs`: ingestion run metrics.

The site reads up to 50,000 catalog records for its current client-side browse experience and displays the database's full indexed count. The next scale step is server-side paginated search/browse so the browser never needs to download the full catalog.

### Required configuration

See `.env.example`. The database is not provisioned automatically by a GitHub commit; a database account and its private connection string must be configured in both hosting and GitHub Actions before ingestion can run.
