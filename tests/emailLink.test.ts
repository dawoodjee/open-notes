import { describe, it, expect } from './harness';
import { readEmailLink, SPENT_LINK_MESSAGE } from '../lib/auth/emailLink';

const TOKENS = 'access_token=AT&refresh_token=RT&expires_in=3600&token_type=bearer';

describe('readEmailLink -- only an emailed sign-in link signs in', () => {
  it('reads a magic link redirect', () => {
    expect(readEmailLink(`notes://#${TOKENS}&type=magiclink`)).toEqual({
      kind: 'session',
      accessToken: 'AT',
      refreshToken: 'RT',
    });
  });

  it('reads a first sign-in (signup) redirect, with or without a path', () => {
    expect(readEmailLink(`notes://#${TOKENS}&type=signup`)?.kind).toBe('session');
    expect(readEmailLink(`notes:///#${TOKENS}&type=signup`)?.kind).toBe('session');
  });

  it('ignores the Google redirect, which has tokens but no type', () => {
    expect(readEmailLink(`notes://#${TOKENS}&provider_token=G`)).toBe(null);
  });

  it('ignores tokens of an unknown type', () => {
    expect(readEmailLink(`notes://#${TOKENS}&type=something`)).toBe(null);
  });

  it('turns a spent or stale link into the sentence', () => {
    const url = 'notes://#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired';
    expect(readEmailLink(url)).toEqual({ kind: 'error', message: SPENT_LINK_MESSAGE });
    expect(readEmailLink('notes://?error=access_denied&error_code=otp_expired')?.kind).toBe('error');
  });

  it('leaves other errors to the flow that owns them (Google)', () => {
    expect(readEmailLink('notes://#error=invalid_request&error_code=bad_oauth_state')).toBe(null);
  });

  it('ignores plain and malformed links', () => {
    expect(readEmailLink('notes://')).toBe(null);
    expect(readEmailLink('notes://no-such-screen?code=abc')).toBe(null);
    expect(readEmailLink('notes://#%E0%A4%A')).toBe(null);
    expect(readEmailLink(null)).toBe(null);
    expect(readEmailLink('')).toBe(null);
  });
});
