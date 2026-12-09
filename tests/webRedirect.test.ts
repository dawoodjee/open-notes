import { describe, it, expect } from './harness';
import { webRedirectTo } from '../lib/auth/webRedirect';

describe('webRedirectTo -- a web sign-in comes back to the web app', () => {
  it('returns to the site root', () => {
    expect(webRedirectTo('http://localhost:8081', '')).toBe('http://localhost:8081/');
  });

  it('keeps a hosted base path', () => {
    expect(webRedirectTo('https://example.com', '/notes')).toBe('https://example.com/notes/');
  });

  it('is never the phone scheme', () => {
    expect(webRedirectTo('https://example.com', '').startsWith('notes:')).toBe(false);
  });

  it('falls back to the bare path during the static export', () => {
    expect(webRedirectTo(undefined, '')).toBe('/');
  });
});
