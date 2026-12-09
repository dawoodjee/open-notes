import { withBase } from '@/lib/pwa/basePath';

/**
 * Where a sign-in on the web build asks to be sent back: the site the page is
 * on, at the web app's base path (`/` locally, `/notes/` if hosted under one).
 *
 * Both Google and the emailed link use it. Before, the email request on web
 * sent no address at all, so GoTrue fell back to its Site URL -- `notes://`,
 * the native app's scheme -- and a link asked for in a browser opened the
 * phone app, or nothing on a desktop.
 *
 * The origin must also be on that stack's redirect allow-list (dev:
 * `supabase/config.toml`, self-host: ADDITIONAL_REDIRECT_URLS, live: the
 * dashboard). GoTrue silently swaps an untrusted address for the Site URL, so
 * a missing entry looks exactly like the old bug.
 *
 * `origin` is undefined during the static export, where there is no window.
 */
export function webRedirectTo(origin: string | undefined, base?: string): string {
  const path = withBase('/', base);
  return origin ? `${origin}${path}` : path;
}
