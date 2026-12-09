import { isAuthRedirect } from '@/lib/auth/emailLink';

/**
 * Expo Router's hook for rewriting URLs that open the app.
 *
 * Sign-in redirects are not navigation: the session in them is applied by
 * lib/auth/emailLinkSignIn.ts (email) or the OAuth session (Google). Left to
 * the router, `notes://#access_token=...` became "go to /", stacked a second
 * main screen over the sign-in sheet, and made the sheet reappear over the
 * recovery-code screen once sign-in dismissed the wrong one (reproduced on the
 * iOS 27.2 simulator against dev, 2026-12-09).
 *
 * Returning null keeps the app where it is. On a cold start there is no
 * "where it is" yet, so the app opens on its home screen.
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  try {
    if (isAuthRedirect(path)) return initial ? '/' : null;
    return path;
  } catch {
    return initial ? '/' : path;
  }
}
