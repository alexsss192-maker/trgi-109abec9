/** Shared quality / refresh helpers for ingest and crawlers. */

export function isJunkName(name: string): boolean {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return true;
  return (
    /^roblox experience\s*\d+$/i.test(n) ||
    /^untitled/i.test(n) ||
    /^experience\s*\d+$/i.test(n) ||
    /^game\s*\d+$/i.test(n) ||
    /^place\s*\d*$/i.test(n) ||
    /^place1$/i.test(n) ||
    /^baseplate$/i.test(n) ||
    /^my place$/i.test(n) ||
    /^starter place$/i.test(n) ||
    /^default place$/i.test(n) ||
    /'s place$/i.test(n) ||
    /^test(\s|$)/i.test(n) ||
    /^asdf/i.test(n)
  );
}

export type QualityStatus =
  | 'verified'
  | 'active'
  | 'established'
  | 'unverified'
  | 'rejected';

export function qualityStatus(input: {
  name: string;
  place_id: number;
  playing: number;
  visits: number;
}): QualityStatus {
  if (isJunkName(input.name) || !input.place_id || input.place_id <= 0) return 'rejected';
  if (input.playing >= 10) return 'verified';
  if (input.playing >= 1) return 'active';
  if (input.visits >= 1000) return 'established';
  if (input.playing === 0 && input.visits < 500) return 'rejected';
  return 'unverified';
}

/** Tiered refresh schedule from concurrent players. */
export function nextRefreshAt(playing: number, from: Date = new Date()): string {
  const ms = from.getTime();
  if (playing >= 1000) return new Date(ms + 15 * 60_000).toISOString();
  if (playing >= 50) return new Date(ms + 4 * 3600_000).toISOString();
  if (playing >= 1) return new Date(ms + 24 * 3600_000).toISOString();
  return new Date(ms + 7 * 86400_000).toISOString();
}
