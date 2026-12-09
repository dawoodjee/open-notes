/**
 * Whether sign-in offers "Enter a code instead".
 *
 * Only an email that CONTAINS a code can be answered with one, and that is set
 * by the stack, not the app: dev and self-hosting send
 * supabase/templates/magic_link.html (link + code); live sends Supabase's stock
 * email (link only) until custom SMTP. Supabase's /auth/v1/settings cannot
 * reveal which, so each build says so (Adam, 2026-12-09): eas.json's live
 * profile sets EXPO_PUBLIC_EMAIL_CODE=false. Unset means on, so dev and a
 * self-hosted build need no configuration.
 */
export const EMAIL_CODE_ENABLED = process.env.EXPO_PUBLIC_EMAIL_CODE !== 'false';
