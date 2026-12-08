/**
 * Has the access token expired, or will it within a minute? `expiresAt` is
 * Supabase's seconds-since-epoch; unknown counts as fresh (nothing to act on).
 */
export const TOKEN_REFRESH_MARGIN_MS = 60_000;
export function isTokenStale(expiresAt: number | undefined, nowMs: number): boolean {
  if (expiresAt === undefined) return false;
  return expiresAt * 1000 - nowMs <= TOKEN_REFRESH_MARGIN_MS;
}
