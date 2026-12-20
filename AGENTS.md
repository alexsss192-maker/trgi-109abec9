# Architecture
- Use TanStack Start file routes and React Query for SSR catalog reads, so discovery pages are crawlable.
- Keep the Roblox provider in src/lib/roblox.server.ts and expose public read-only server functions; cache and batch upstream calls to protect freshness and limits.
- Keep filtering and recommendation rules in client-safe catalog helpers with unit tests, so all discovery paths share the same behavior.
