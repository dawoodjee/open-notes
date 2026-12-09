import { supabase } from '@/lib/supabase/client';
import { bytesToBase64 } from './base64';
import { LinkKeyPair, LinkQr, newLinkKeyPair, sealKeyForLink } from './deviceLink';
import { getDataKey } from './vault';

/**
 * The server half of linking a device: public.device_links through
 * supabase-js, like user_keys (keyBackup.ts) -- account metadata needed once,
 * not note content, so it has no business in a sync stream.
 *
 * Nothing here ever holds a usable key: rows carry public keys and a sealed
 * blob only the requesting device can open. See deviceLink.ts.
 */

export interface LinkRequest {
  id: string;
  keyPair: LinkKeyPair;
  expiresAt: number;
}

export type LinkPoll =
  | { kind: 'waiting' }
  | { kind: 'answered'; senderPublicKey: string; sealedKey: string }
  | { kind: 'expired' };

/** New device: publish a one-time public key and get back what the QR code shows. */
export async function createLinkRequest(userId: string): Promise<LinkRequest> {
  const keyPair = newLinkKeyPair();
  const { data, error } = await supabase
    .from('device_links')
    .insert({ user_id: userId, request_public_key: bytesToBase64(keyPair.publicKey) })
    .select('id, expires_at')
    .single();
  if (error) throw error;
  return { id: data.id, keyPair, expiresAt: Date.parse(data.expires_at) };
}

export async function pollLinkRequest(request: LinkRequest): Promise<LinkPoll> {
  if (Date.now() > request.expiresAt) return { kind: 'expired' };
  const { data, error } = await supabase
    .from('device_links')
    .select('sender_public_key, sealed_key')
    .eq('id', request.id)
    .maybeSingle();
  if (error) throw error;
  // Gone means someone removed it -- the account started over, or it was
  // cleaned up. Either way this request can no longer be answered.
  if (!data) return { kind: 'expired' };
  if (data.sender_public_key && data.sealed_key) {
    return { kind: 'answered', senderPublicKey: data.sender_public_key, sealedKey: data.sealed_key };
  }
  return { kind: 'waiting' };
}

/** Best effort: a leftover row is harmless (ciphertext, expired), just untidy. */
export async function removeLinkRequest(id: string): Promise<void> {
  await supabase.from('device_links').delete().eq('id', id);
}

/**
 * Signed-in device: seal this device's data key to the public key read from
 * the QR code and answer the request.
 *
 * Seals to `qr.publicKey`, never to the row's request_public_key. The QR code
 * is what this device saw with its own camera; the row is what the server
 * says. Using the row would hand the key to whoever could write it.
 */
export async function answerLinkRequest(qr: LinkQr): Promise<void> {
  const { data: row, error: readError } = await supabase
    .from('device_links')
    .select('id, expires_at, sealed_key')
    .eq('id', qr.id)
    .maybeSingle();
  if (readError) throw readError;
  // Invisible covers two cases RLS makes indistinguishable on purpose: the
  // request was removed, or it belongs to a different account.
  if (!row || Date.parse(row.expires_at) < Date.now()) {
    throw new LinkExpiredError();
  }
  if (row.sealed_key) throw new LinkAlreadyAnsweredError();

  // The raw key is read here, inside lib/crypto, and never handed to a
  // screen -- the lint rule on vault.getDataKey exists to keep it that way.
  const { senderPublicKey, sealedKey } = sealKeyForLink(getDataKey(), qr.publicKey);
  const { error } = await supabase
    .from('device_links')
    .update({ sender_public_key: senderPublicKey, sealed_key: sealedKey })
    .eq('id', qr.id);
  if (error) throw error;
}

export class LinkExpiredError extends Error {
  constructor() {
    super(
      "That code has expired, or it's from a device signed into a different account. Show a new one on the other device."
    );
    this.name = 'LinkExpiredError';
  }
}

export class LinkAlreadyAnsweredError extends Error {
  constructor() {
    super('That code has already been used.');
    this.name = 'LinkAlreadyAnsweredError';
  }
}
