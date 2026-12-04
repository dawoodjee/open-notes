/**
 * Undo / redo as a stack of whole-document snapshots (Stage 21 spike, route 2).
 *
 * WHY SNAPSHOTS, not the text view's own undo: the native editor rewrites its
 * text itself (the `- ` shortcut, Enter in a list, toolbar actions), and
 * UIKit's undo manager drops its history whenever that happens -- measured on
 * the simulator, it never undoes past the last such edit. Android's EditText
 * has no undo at all. A snapshot of the stored HTML cannot fall out of step
 * with the text, because restoring it replaces the text outright.
 *
 * WHAT ONE STEP IS: a burst of editing with no pause longer than `idleMs`, or
 * a single toolbar action. Undo goes back to the state before the burst.
 *
 * Pure: no React, no editor. RichEditor feeds it; tests pin it.
 */

export interface Snapshot {
  html: string;
  /** Selection, in the editor's plain-text offsets (what setSelection takes). */
  start: number;
  end: number;
}

export interface UndoHistory {
  past: Snapshot[];
  future: Snapshot[];
  /** The document as it is now. Null until the editor first reports it. */
  current: Snapshot | null;
  /** When the last recorded edit happened; a gap longer than idleMs starts a new step. */
  lastEditAt: number;
  /** Set by a toolbar action: the next edit is its own step whatever the timing. */
  boundaryPending: boolean;
}

export const UNDO_IDLE_MS = 1000;
export const UNDO_LIMIT = 100;

export function createHistory(): UndoHistory {
  return { past: [], future: [], current: null, lastEditAt: 0, boundaryPending: false };
}

/** The editor showed `html` without anyone editing (mount, a remote edit applied):
 *  that becomes the floor -- nothing before it can be undone to. */
export function resetTo(h: UndoHistory, html: string): UndoHistory {
  return { ...createHistory(), current: { html, start: 0, end: 0 } };
}

/**
 * Reopening a note: keep its history only if the note is still the version
 * that history ends on. Anything else means another device changed it while
 * you were away -- a remote edit, which clears history (Decisions Log,
 * 2026-12-04). `bodies` lists every form the opening body can take (stored and
 * migrated), since either may be what the history last recorded.
 */
export function resumeOrReset(
  stored: UndoHistory | undefined,
  bodies: string[]
): UndoHistory {
  if (stored?.current && bodies.includes(stored.current.html)) {
    // A fresh visit starts a fresh step, whatever the clock says.
    return { ...stored, lastEditAt: 0, boundaryPending: true };
  }
  return resetTo(createHistory(), bodies[0] ?? '');
}

/** Mark that the next edit is a separate step (a toolbar button was pressed). */
export function markBoundary(h: UndoHistory): UndoHistory {
  return { ...h, boundaryPending: true };
}

/** The person changed the document. */
export function recordEdit(h: UndoHistory, html: string, now: number): UndoHistory {
  if (h.current === null) {
    return { ...h, current: { html, start: 0, end: 0 }, lastEditAt: now };
  }
  if (html === h.current.html) return h;

  // lastEditAt is 0 after a reset or an undo, so the first edit always starts a step.
  const startsStep = h.boundaryPending || now - h.lastEditAt > UNDO_IDLE_MS;
  const past = startsStep ? [...h.past, h.current].slice(-UNDO_LIMIT) : h.past;
  return {
    past,
    // Any new edit forks history: what was undone can no longer be redone.
    future: [],
    current: { html, start: h.current.start, end: h.current.end },
    lastEditAt: now,
    // A toolbar action is one step on its own, so the edit AFTER it starts
    // another -- clear the flag, and make the next edit see a fresh step.
    boundaryPending: false,
  };
}

/** The caret moved: remember where, so undoing back here puts it back. */
export function recordSelection(h: UndoHistory, start: number, end: number): UndoHistory {
  if (h.current === null) return h;
  return { ...h, current: { ...h.current, start, end } };
}

export function canUndo(h: UndoHistory): boolean {
  return h.past.length > 0;
}

export function canRedo(h: UndoHistory): boolean {
  return h.future.length > 0;
}

/** Step back. Returns the snapshot to apply, or null if there is nothing. */
export function undo(h: UndoHistory): { history: UndoHistory; apply: Snapshot } | null {
  if (h.past.length === 0 || h.current === null) return null;
  const apply = h.past[h.past.length - 1];
  return {
    apply,
    history: {
      past: h.past.slice(0, -1),
      future: [...h.future, h.current],
      current: apply,
      lastEditAt: 0,
      boundaryPending: true,
    },
  };
}

export function redo(h: UndoHistory): { history: UndoHistory; apply: Snapshot } | null {
  if (h.future.length === 0 || h.current === null) return null;
  const apply = h.future[h.future.length - 1];
  return {
    apply,
    history: {
      past: [...h.past, h.current],
      future: h.future.slice(0, -1),
      current: apply,
      lastEditAt: 0,
      boundaryPending: true,
    },
  };
}

/**
 * The editor re-emitted a restored snapshot in its own serialisation (it may
 * differ in whitespace or attribute order from what was stored). Adopt it as
 * the current version WITHOUT creating a step or clearing redo.
 */
export function adoptRendition(h: UndoHistory, html: string): UndoHistory {
  if (h.current === null) return h;
  return { ...h, current: { ...h.current, html } };
}
