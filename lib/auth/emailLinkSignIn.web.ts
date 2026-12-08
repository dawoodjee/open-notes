/**
 * Web: no-op. Live has no hosted web app for a link to return to, and a web
 * page's own URL is read by lib/auth/oauthReturn.web.ts. The native version is
 * emailLinkSignIn.ts.
 */
export function onEmailLinkError(_listener: (message: string) => void): () => void {
  return () => {};
}

export async function signInFromEmailLink(_url: string | null): Promise<void> {}

export function installEmailLinkSignIn(): void {}
