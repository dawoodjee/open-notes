/**
 * Where each note's undo history lives between visits (Stage 21).
 *
 * A MODULE-LEVEL Map, on purpose: the editor component is keyed by note id, so
 * React discards its memory every time you open a different note. A module's
 * variables live as long as the JS process -- which is exactly the lifetime
 * Adam chose: "undo all local edits in each note until the app closes". Nothing
 * is written to disk, so a relaunch starts clean (Decisions Log, 2026-12-04).
 *
 * Capped by recency so a long session cannot grow without bound: the least
 * recently touched note's history is the one dropped.
 */
import type { UndoHistory } from './undoHistory';

export const UNDO_STORE_LIMIT = 50;

const store = new Map<string, UndoHistory>();

export function getStoredHistory(noteId: string): UndoHistory | undefined {
  return store.get(noteId);
}

export function storeHistory(noteId: string, history: UndoHistory): void {
  // Delete-then-set moves the note to the newest position in insertion order.
  store.delete(noteId);
  store.set(noteId, history);
  while (store.size > UNDO_STORE_LIMIT) {
    store.delete(store.keys().next().value as string);
  }
}

/** Tests only. */
export function clearUndoStore(): void {
  store.clear();
}
