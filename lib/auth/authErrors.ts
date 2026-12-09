import { SIGNUPS_CLOSED_MESSAGE, isSignupClosedError } from './signups';

/**
 * Sign-in errors in words a person would use. GoTrue's own messages are
 * written for developers ("Token has expired or is invalid", "For security
 * purposes, you can only request this after 47 seconds"). Unrecognised errors
 * keep GoTrue's text rather than a vague "something went wrong": specific and
 * odd beats friendly and useless.
 *
 * Pure apart from the shared signups helper, so it runs under the Node tests.
 */
export function friendlyAuthError(error: { message?: string; code?: string; status?: number } | null | undefined): string {
  if (!error) return 'Something went wrong. Try again.';
  if (isSignupClosedError(error as any)) return SIGNUPS_CLOSED_MESSAGE;

  const message = String(error.message ?? '');
  const code = String(error.code ?? '');

  const wait = message.match(/after (\d+) seconds?/i);
  if (wait) return `Wait ${wait[1]} seconds before asking for another email.`;
  if (code === 'over_email_send_rate_limit' || /rate limit/i.test(message) || error.status === 429) {
    return 'Too many emails sent. Wait a few minutes, then try again.';
  }
  if (code === 'otp_expired' || /expired or is invalid|invalid otp|token has expired/i.test(message)) {
    return "That code didn't work. It may be mistyped or expired. Check the latest email, or send a new one.";
  }
  if (/network request failed|failed to fetch|network error|timed out/i.test(message)) {
    return "Couldn't reach the server. Check your connection and try again.";
  }
  if (code === 'email_address_invalid' || /invalid.*email|email.*invalid/i.test(message)) {
    return "That email address doesn't look right.";
  }
  return message || 'Something went wrong. Try again.';
}
