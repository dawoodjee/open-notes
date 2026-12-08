import { envelopeNonce } from '@/lib/crypto/envelope';
import { encryptField } from '@/lib/crypto/noteCrypto';

/**
 * The note-body writes this device made, by envelope nonce.
 *
 * WHY. An open editor must ignore its own saves when they come back through
 * the watch, or it resets its own document and loops. It used to recognise
 * them by TEXT ("anything I have said before"), which also swallowed another
 * device's revert to an earlier version -- same text, different write
 * (Decisions Log, 2026-12-08). Every encryption draws a fresh random nonce, so
 * the nonce names the write itself. This records which writes are ours.
 *
 * Module-level, not per editor: writes happen outside the editor too (the
 * connector's merge write-back). Memory only: after a restart the editor
 * mounts from the row, so there is no earlier save of ours to recognise.
 */
const MAX_WRITES = 500;
const written = new Map<string, true>();

export function recordWrittenHere(envelope: string): void {
  const nonce = envelopeNonce(envelope);
  if (nonce === null) return;
  written.set(nonce, true);
  if (written.size > MAX_WRITES) written.delete(written.keys().next().value as string);
}

export function wasWrittenHere(nonce: string): boolean {
  return written.has(nonce);
}

/** encryptField for a note BODY written by this device: encrypts and records it. */
export function encryptBodyWrittenHere(plaintext: string): string {
  const envelope = encryptField(plaintext);
  recordWrittenHere(envelope);
  return envelope;
}
