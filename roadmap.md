# TRGI

## Cloud ingestion setup
- [x] Apply the existing catalog migration and secure access to discovery records.
- [x] Save the shared INGEST_SECRET in Lovable Cloud.
- [x] Resolve ingestion compilation errors and verify the preview endpoint.
- [ ] Publish the updated endpoint — awaiting publication by the owner.
- [ ] Configure GitHub Actions with the same INGEST_SECRET and TRGI_SITE_URL=https://trgi.lovable.app — awaiting owner configuration.
- [ ] Verify a live ingestion run — awaiting publication and GitHub secrets.

## Scale (Dec 2026)
- [x] Quality triage helpers (`src/lib/game-quality.ts`) + server-side reject on ingest.
- [x] `next_refresh_at` migration (`supabase/migrations/20261221021500_trgi_scale.sql`).
- [x] Hot refresh worker + workflow (`scripts/refresh-hot.mjs`, `.github/workflows/refresh-hot.yml`).
- [x] Refresh queue API (`GET /api/public/refresh-queue`).
- [x] Paginated catalog search API (`GET /api/catalog/search`).
- [ ] Apply scale migration in Lovable Cloud / Supabase.
- [ ] Run **TRGI seed active games** once after publish.
- [ ] Confirm scheduled discovery + hot refresh succeed in Actions.
- [ ] Migrate browse UI to `/api/catalog/search` (stop full-table client download).

## Earlier discovery work
- [ ] Build home, game pages, Discover, Popular, Trending, and curated collections.
- [ ] Connect official Roblox metadata, thumbnails, ratings, and fresh player counts.
- [ ] Add search, combined filters, theme preference, responsive navigation, and accessible rotation.
- [ ] Add route metadata and valid catalog sitemap support.
- Deferred by user: accounts, favorites, personal collections, recently viewed history.
