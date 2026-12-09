import { Redirect } from 'expo-router';

/**
 * Any address the app has no screen for opens the notes list.
 *
 * The app is opened by `notes://` links it did not write itself: the default
 * Supabase sign-in email is a link (`notes://#access_token=...` or
 * `notes://?code=...`) whenever a project still has the stock template rather
 * than supabase/templates/magic_link.html. Live had exactly that after being
 * restored, and Expo Router's fallback is an "Unmatched route" developer
 * screen with no way back. Sign-in itself stays code-only; this only makes a
 * stray link land somewhere sensible.
 */
export default function NotFound() {
  return <Redirect href="/" />;
}
