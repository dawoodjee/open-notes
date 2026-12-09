/**
 * Reading the emailed sign-in link once it comes back into the app.
 *
 * The link in a sign-in email goes to Supabase, which checks it and then
 * redirects to `notes://` with the session in the fragment:
 *
 *   notes://#access_token=...&refresh_token=...&expires_in=3600&type=magiclink
 *
 * or, when the link is spent or stale, with an error instead:
 *
 *   notes://#error=access_denied&error_code=otp_expired&error_description=...
 *
 * Deliberately free of expo/supabase imports, like oauthErrors.ts, so the
 * classification runs under the Node test harness. The half that signs in is
 * emailLinkSignIn.ts.
 */

/**
 * The `type` values Supabase puts on a redirect that came from an email.
 * This is what tells an email link apart from the Google redirect, which
 * also arrives at `notes://` carrying tokens but no `type`. On Android the
 * system hands that redirect to the app's link listener as well as to the
 * in-app browser session, and treating it as an email link would apply the
 * same session twice.
 */
const EMAIL_LINK_TYPES = new Set(['magiclink', 'signup', 'invite', 'recovery', 'email']);

/** GoTrue's codes for an email link that can no longer be used. */
const SPENT_LINK_CODES = new Set(['otp_expired', 'otp_disabled']);

export const SPENT_LINK_MESSAGE = 'That sign-in link has expired or was already used. Request a new one.';

export type EmailLinkResult =
  | { kind: 'session'; accessToken: string; refreshToken: string }
  | { kind: 'error'; message: string };

/** Query and fragment parameters together; the fragment wins on a clash. */
export function linkParams(url: string): Record<string, string> {
  const params: Record<string, string> = {};
  const hashAt = url.indexOf('#');
  const queryAt = url.indexOf('?');
  const query = queryAt === -1 ? '' : url.slice(queryAt + 1, hashAt > queryAt ? hashAt : undefined);
  const fragment = hashAt === -1 ? '' : url.slice(hashAt + 1);
  for (const part of [query, fragment]) {
    if (!part) continue;
    try {
      new URLSearchParams(part).forEach((value, key) => {
        params[key] = value;
      });
    } catch {
      // A malformed part carries nothing we can use.
    }
  }
  return params;
}

/**
 * What an incoming URL means for email sign-in, or null when it is not an
 * email link at all (a plain `notes://`, a Google redirect, anything else).
 */
export function readEmailLink(url: string | null | undefined): EmailLinkResult | null {
  if (!url) return null;
  const params = linkParams(url);

  const code = params.error_code ?? '';
  if (code) {
    return SPENT_LINK_CODES.has(code) ? { kind: 'error', message: SPENT_LINK_MESSAGE } : null;
  }

  const { access_token, refresh_token, type } = params;
  if (!access_token || !refresh_token || !type || !EMAIL_LINK_TYPES.has(type)) return null;
  return { kind: 'session', accessToken: access_token, refreshToken: refresh_token };
}

/**
 * Whether an incoming URL is the end of a sign-in -- an email link, the Google
 * redirect, or either one's error -- rather than an address in the app.
 *
 * Expo Router treats every incoming `notes://` URL as navigation. A sign-in
 * redirect is `notes://#access_token=...`, which it reads as "go to /" and
 * pushes a SECOND copy of the main screen on top of the open sign-in sheet.
 * The sheet then closes itself on sign-in by dismissing the top screen -- the
 * duplicate -- and reappears over the recovery-code screen. app/+native-intent
 * uses this to tell the router to stay put; the sign-in itself is handled by
 * emailLinkSignIn.ts (email) and the OAuth session (Google).
 */
export function isAuthRedirect(url: string | null | undefined): boolean {
  if (!url) return false;
  const params = linkParams(url);
  return Boolean(params.access_token || params.refresh_token || params.error_code || params.code);
}
