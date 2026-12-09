import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomBytes, utf8ToBytes } from '@noble/ciphers/utils.js';
import { base64ToBytes, bytesToBase64 } from './base64';
import { keyFingerprint, unwrapWith, wrapWith } from './keys';

/**
 * Handing the account's data key from a signed-in device to a new one, by QR.
 *
 * KEY EXCHANGE IN ONE PARAGRAPH. X25519 lets two devices agree on a secret
 * over a channel anyone can read. Each makes a key pair and publishes only the
 * public half; each combines its OWN private half with the OTHER's public half
 * and both arrive at the same 32 bytes, which no observer can compute. Here:
 *
 *   new device     makes a one-time pair, keeps the private half in memory,
 *                  shows the public half as a QR code;
 *   signed-in      scans it, makes its own one-time pair, derives the shared
 *   device         secret, seals the data key with it (our AES-GCM envelope),
 *                  and leaves the sealed key and its public half on the server;
 *   new device     derives the same secret, opens the key, and checks its
 *                  fingerprint against user_keys before using it.
 *
 * WHY THIS DIRECTION. The sender encrypts to the public key it physically saw,
 * so the server -- or anyone with the account's session -- cannot substitute
 * its own key in between. A photo of the QR code gives away only a public key,
 * which opens nothing. Run the other way round (the old device shows the code)
 * and the new device's public key would travel through the server unverified,
 * which is exactly the swap this rules out.
 *
 * Pure -- no supabase, no expo -- so it runs under the Node test harness. The
 * server half is deviceLinkServer.ts.
 */

const LINK_INFO = utf8ToBytes('notes-device-link-v1');
const QR_PREFIX = 'notes-link:v1:';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface LinkKeyPair {
  privateKey: Uint8Array;
  publicKey: Uint8Array;
}

export interface LinkQr {
  id: string;
  publicKey: Uint8Array;
}

export class LinkKeyMismatchError extends Error {
  constructor() {
    super("The key from the other device doesn't belong to this account.");
    this.name = 'LinkKeyMismatchError';
  }
}

/**
 * A one-time pair for one link request. The 32 random bytes come from the same
 * source as every other key here (@noble/ciphers' randomBytes, which the app's
 * crypto polyfill backs); X25519 clamps them itself.
 */
export function newLinkKeyPair(): LinkKeyPair {
  const privateKey = randomBytes(32);
  return { privateKey, publicKey: x25519.getPublicKey(privateKey) };
}

export function encodeLinkQr({ id, publicKey }: LinkQr): string {
  return `${QR_PREFIX}${id}:${bytesToBase64(publicKey)}`;
}

/** Null for anything that isn't one of our link codes -- a scanned menu, a URL. */
export function decodeLinkQr(text: string | null | undefined): LinkQr | null {
  if (!text?.startsWith(QR_PREFIX)) return null;
  const rest = text.slice(QR_PREFIX.length);
  const colon = rest.indexOf(':');
  if (colon === -1) return null;
  const id = rest.slice(0, colon);
  if (!UUID.test(id)) return null;
  try {
    const publicKey = base64ToBytes(rest.slice(colon + 1));
    return publicKey.length === 32 ? { id, publicKey } : null;
  } catch {
    return null;
  }
}

function sharedWrappingKey(privateKey: Uint8Array, peerPublicKey: Uint8Array): Uint8Array {
  // The raw X25519 output is not used as a key directly: HKDF with a purpose
  // label turns it into one, so the same pair could never collide with another
  // use of X25519 elsewhere.
  return hkdf(sha256, x25519.getSharedSecret(privateKey, peerPublicKey), undefined, LINK_INFO, 32);
}

/** Signed-in side: seal `dataKey` for the device whose QR code was scanned. */
export function sealKeyForLink(
  dataKey: Uint8Array,
  requestPublicKey: Uint8Array
): { senderPublicKey: string; sealedKey: string } {
  const sender = newLinkKeyPair();
  const wrapping = sharedWrappingKey(sender.privateKey, requestPublicKey);
  const sealedKey = wrapWith(dataKey, wrapping);
  sender.privateKey.fill(0);
  wrapping.fill(0);
  return { senderPublicKey: bytesToBase64(sender.publicKey), sealedKey };
}

/**
 * New-device side: open the sealed key and prove it is the account's.
 *
 * The fingerprint check is what makes a wrong key harmless rather than
 * destructive: adopting a key that isn't the account's would re-encrypt every
 * local note under it, and nothing on the server could read them afterwards.
 * Throws UnwrapError on a tampered or mis-addressed blob, and
 * LinkKeyMismatchError when it opens but belongs to something else.
 */
export function openLinkedKey(
  sealedKey: string,
  senderPublicKey: string,
  privateKey: Uint8Array,
  accountFingerprint: string
): Uint8Array {
  const wrapping = sharedWrappingKey(privateKey, base64ToBytes(senderPublicKey));
  try {
    const key = unwrapWith(sealedKey, wrapping);
    if (keyFingerprint(key) !== accountFingerprint) {
      key.fill(0);
      throw new LinkKeyMismatchError();
    }
    return key;
  } finally {
    wrapping.fill(0);
  }
}
