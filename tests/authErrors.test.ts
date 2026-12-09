import { describe, it, expect } from './harness';
import { friendlyAuthError } from '../lib/auth/authErrors';

describe('friendlyAuthError -- sign-in errors a person can act on', () => {
  it('turns the per-address wait into a countdown sentence', () => {
    expect(friendlyAuthError({ message: 'For security purposes, you can only request this after 47 seconds.' })).toBe(
      'Wait 47 seconds before asking for another email.'
    );
  });

  it('explains the project-wide email limit', () => {
    expect(friendlyAuthError({ message: 'email rate limit exceeded', code: 'over_email_send_rate_limit', status: 429 })).toContain(
      'Too many emails'
    );
  });

  it('explains a wrong or expired code', () => {
    expect(friendlyAuthError({ message: 'Token has expired or is invalid', code: 'otp_expired' })).toContain("didn't work");
  });

  it('explains being offline', () => {
    expect(friendlyAuthError({ message: 'Network request failed' })).toContain("Couldn't reach the server");
  });

  it('keeps an unrecognised message as it is', () => {
    expect(friendlyAuthError({ message: 'Database error saving new user' })).toBe('Database error saving new user');
  });
});
