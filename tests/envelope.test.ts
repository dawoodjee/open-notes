import { describe, it, expect } from './harness';
import { encrypt, decrypt, envelopeNonce } from '../lib/crypto/envelope';

describe('envelopeNonce -- which write produced a stored value', () => {
  const key = new Uint8Array(32).fill(7);

  it('the same text encrypted twice is two writes', () => {
    const a = encrypt('<p>same</p>', key);
    const b = encrypt('<p>same</p>', key);
    expect(decrypt(a, key) === decrypt(b, key)).toBe(true);
    expect(envelopeNonce(a) === envelopeNonce(b)).toBe(false);
  });

  it('reads the nonce field of the envelope', () => {
    const v = encrypt('x', key);
    expect(v.startsWith(`enc:v1:${envelopeNonce(v)}:`)).toBe(true);
    expect((envelopeNonce(v) ?? '').length).toBe(16); // 12 bytes, base64
  });

  it('null for plaintext and malformed values', () => {
    expect(envelopeNonce('<p>legacy plaintext</p>')).toBe(null);
    expect(envelopeNonce('')).toBe(null);
    expect(envelopeNonce(null)).toBe(null);
    expect(envelopeNonce('enc:v1:')).toBe(null);
  });
});
