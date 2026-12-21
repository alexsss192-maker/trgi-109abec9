/** Shared quality / refresh helpers for ingest and crawlers. */

/**
 * Account starter places and empty templates.
 * Includes "{username}'s Place" which Roblox creates for new accounts.
 */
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
    /^new place$/i.test(n) ||
    /^spawn$/i.test(n) ||
    // "Alex's Place", "user123's Place", curly/smart apostrophes
    /[''\u2019]s place$/i.test(n) ||
    /[''\u2019]s experience$/i.test(n) ||
    /[''\u2019]s game$/i.test(n) ||
    /^test(\s|$)/i.test(n) ||
    /^asdf/i.test(n) ||
    /^qwerty/i.test(n) ||
    /^workspace$/i.test(n)
  );
}

/** Public index rule: must currently have at least one player. */
export function isPublicIndexEligible(input: {
  name: string;
  place_id: number;
  playing: number;
}): boolean {
  if (!input.place_id || input.place_id <= 0) return false;
  if (Number(input.playing) < 1) return false;
  if (isJunkName(input.name)) return false;
  return true;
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
  // Zero players = not shown in public index (starter places, abandoned)
  if (input.playing < 1) return 'rejected';
  if (input.playing >= 10) return 'verified';
  if (input.playing >= 1) return 'active';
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
