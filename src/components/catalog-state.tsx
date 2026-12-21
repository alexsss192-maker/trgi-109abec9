import { useRouter } from '@tanstack/react-router';
import { AlertCircle, RefreshCw } from 'lucide-react';
import type { Catalog } from '@/lib/catalog';

export function DataStatus({ catalog }: { catalog: Catalog }) {
  const router = useRouter();
  // Soft warning only when we have nothing useful, or an explicit error with zero games.
  // Never block the page when real games are already on screen.
  if (!catalog.error) return null;
  if (catalog.games.length > 0 && !catalog.stale) return null;

  const message =
    catalog.games.length > 0
      ? catalog.error || 'Showing the latest available catalog. Live player counts may be delayed.'
      : catalog.error;

  return (
    <div className="data-warning" role="status">
      <AlertCircle size={18} />
      <span>{message}</span>
      <button type="button" onClick={() => router.invalidate()}>
        <RefreshCw size={14} />
        Try again
      </button>
    </div>
  );
}

export function CatalogPending() {
  return (
    <main className="container pending">
      <div className="skeleton skeleton-hero" />
      <div className="game-grid">
        {[1, 2, 3, 4, 5, 6].map((i) => (
          <div className="skeleton skeleton-card" key={i} />
        ))}
      </div>
    </main>
  );
}

export function RouteError() {
  const router = useRouter();
  return (
    <main className="container empty-state">
      <AlertCircle />
      <h1>We couldn’t load these games.</h1>
      <p>Roblox or the catalog service is temporarily unavailable. Please try again in a moment.</p>
      <button className="primary-button" type="button" onClick={() => router.invalidate()}>
        Try again
      </button>
    </main>
  );
}

export function EmptyState() {
  return (
    <div className="empty-state">
      <h2>No games found</h2>
      <p>Try another search or clear your filters. Only verified experiences from the TRGI index are shown.</p>
    </div>
  );
}
