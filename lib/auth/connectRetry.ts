/**
 * When a failed first sync connect is tried again: 5 s, 15 s, 60 s, then
 * every 5 minutes (and at once whenever the app comes back to the
 * foreground -- AuthContext). Decisions Log, 2026-12-08: before this, a device
 * that launched offline never connected until the app was restarted.
 */
const EARLY_DELAYS_MS = [5_000, 15_000, 60_000];
export const STEADY_DELAY_MS = 5 * 60_000;

export function connectRetryDelayMs(attempt: number): number {
  return EARLY_DELAYS_MS[attempt] ?? STEADY_DELAY_MS;
}
