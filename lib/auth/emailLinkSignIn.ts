import * as Linking from 'expo-linking';
import { supabase } from '@/lib/supabase/client';
import { clearIssue, logIssue } from '@/lib/errors/issueLog';
import { readEmailLink } from './emailLink';

/**
 * Sign in from the emailed link, on native.
 *
 * The link is the default way to sign in by email (Decisions Log, 2026-12-08):
 * live sends Supabase's stock email, which is only a link, and the link is
 * what every stack's email leads with. Opening it brings the app up with the
 * session in the URL; setSession() fires the same SIGNED_IN that Google
 * sign-in does, so AuthContext's existing path (key reconcile, connect, retry)
 * takes it from there.
 *
 * Installed once at module scope, like the global error handlers: a link
 * that cold-starts the app is the initial URL, one that arrives while the app
 * is running is a 'url' event.
 */

const KEY = 'app:sign-in-link';
const errorListeners = new Set<(message: string) => void>();
let installed = false;

/** The sign-in screen shows a failed link's sentence while it is open. */
export function onEmailLinkError(listener: (message: string) => void): () => void {
  errorListeners.add(listener);
  return () => errorListeners.delete(listener);
}

export async function signInFromEmailLink(url: string | null): Promise<void> {
  const link = readEmailLink(url);
  if (!link) return;
  if (link.kind === 'error') {
    logIssue(KEY, link.message);
    errorListeners.forEach((listener) => listener(link.message));
    return;
  }
  const { error } = await supabase.auth.setSession({
    access_token: link.accessToken,
    refresh_token: link.refreshToken,
  });
  if (error) {
    logIssue(KEY, "Couldn't sign in from that link", error);
    errorListeners.forEach((listener) => listener(error.message));
    return;
  }
  clearIssue(KEY);
}

export function installEmailLinkSignIn(): void {
  if (installed) return;
  installed = true;
  void Linking.getInitialURL()
    .then(signInFromEmailLink)
    .catch((err) => logIssue(KEY, "Couldn't read the link that opened the app", err));
  Linking.addEventListener('url', ({ url }) => {
    void signInFromEmailLink(url).catch((err) => logIssue(KEY, "Couldn't sign in from that link", err));
  });
}
