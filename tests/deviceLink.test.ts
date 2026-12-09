import { describe, it, expect } from './harness';
import {
  LinkKeyMismatchError,
  decodeLinkQr,
  encodeLinkQr,
  newLinkKeyPair,
  openLinkedKey,
  sealKeyForLink,
} from '../lib/crypto/deviceLink';
import { UnwrapError, generateDataKey, keyFingerprint } from '../lib/crypto/keys';

const ID = '3f2a9c1e-7b4d-4e8a-9c0f-1a2b3c4d5e6f';

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function throwsAs(fn: () => unknown): string {
  try {
    fn();
    return 'no error';
  } catch (err) {
    return (err as Error).name;
  }
}

describe('device link -- the key reaches only the device that showed the code', () => {
  it('opens on the requesting device with the account key intact', () => {
    const dataKey = generateDataKey();
    const request = newLinkKeyPair();
    const { senderPublicKey, sealedKey } = sealKeyForLink(dataKey, request.publicKey);
    const opened = openLinkedKey(sealedKey, senderPublicKey, request.privateKey, keyFingerprint(dataKey));
    expect(bytesEqual(opened, dataKey)).toBe(true);
  });

  it('does not open with any other private key', () => {
    const dataKey = generateDataKey();
    const request = newLinkKeyPair();
    const eavesdropper = newLinkKeyPair();
    const { senderPublicKey, sealedKey } = sealKeyForLink(dataKey, request.publicKey);
    expect(
      throwsAs(() => openLinkedKey(sealedKey, senderPublicKey, eavesdropper.privateKey, keyFingerprint(dataKey)))
    ).toBe('UnwrapError');
  });

  it('refuses a tampered sealed key', () => {
    const dataKey = generateDataKey();
    const request = newLinkKeyPair();
    const { senderPublicKey, sealedKey } = sealKeyForLink(dataKey, request.publicKey);
    const tampered = sealedKey.slice(0, -4) + (sealedKey.endsWith('AAAA') ? 'BBBB' : 'AAAA');
    expect(
      throwsAs(() => openLinkedKey(tampered, senderPublicKey, request.privateKey, keyFingerprint(dataKey)))
    ).toBe(new UnwrapError().name);
  });

  it("refuses a key that opens but isn't the account's", () => {
    const someOtherKey = generateDataKey();
    const accountKey = generateDataKey();
    const request = newLinkKeyPair();
    const { senderPublicKey, sealedKey } = sealKeyForLink(someOtherKey, request.publicKey);
    expect(
      throwsAs(() => openLinkedKey(sealedKey, senderPublicKey, request.privateKey, keyFingerprint(accountKey)))
    ).toBe(new LinkKeyMismatchError().name);
  });

  it('makes a fresh pair for every request', () => {
    expect(bytesEqual(newLinkKeyPair().publicKey, newLinkKeyPair().publicKey)).toBe(false);
  });
});

describe('device link QR code', () => {
  it('round-trips the request id and public key', () => {
    const { publicKey } = newLinkKeyPair();
    const decoded = decodeLinkQr(encodeLinkQr({ id: ID, publicKey }));
    expect(decoded?.id).toBe(ID);
    expect(bytesEqual(decoded!.publicKey, publicKey)).toBe(true);
  });

  it('ignores codes that are not ours', () => {
    expect(decodeLinkQr('https://example.com')).toBe(null);
    expect(decodeLinkQr('')).toBe(null);
    expect(decodeLinkQr(null)).toBe(null);
    expect(decodeLinkQr('notes-link:v1:not-a-uuid:AAAA')).toBe(null);
    expect(decodeLinkQr(`notes-link:v1:${ID}`)).toBe(null);
    // Valid base64, wrong length for an X25519 key.
    expect(decodeLinkQr(`notes-link:v1:${ID}:AAAA`)).toBe(null);
    expect(decodeLinkQr(`notes-link:v2:${ID}:AAAA`)).toBe(null);
  });
});
