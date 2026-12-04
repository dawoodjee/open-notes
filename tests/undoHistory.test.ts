import { describe, it, expect } from './harness';
import {
  adoptRendition,
  canRedo,
  canUndo,
  markBoundary,
  recordEdit,
  recordSelection,
  redo,
  resetTo,
  undo,
  createHistory,
  resumeOrReset,
  UNDO_IDLE_MS,
} from '../lib/notes/undoHistory';
import {
  clearUndoStore,
  getStoredHistory,
  storeHistory,
  UNDO_STORE_LIMIT,
} from '../lib/notes/undoStore';

const T = 1_000_000;
const base = () => resetTo(createHistory(), '<p>a</p>');

describe('undoHistory — what one step is', () => {
  it('a burst of typing is one step, back to before the burst', () => {
    let h = base();
    h = recordEdit(h, '<p>ab</p>', T);
    h = recordEdit(h, '<p>abc</p>', T + 100);
    h = recordEdit(h, '<p>abcd</p>', T + 200);
    const r = undo(h)!;
    expect(r.apply.html).toBe('<p>a</p>');
    expect(canUndo(r.history)).toBe(false);
  });

  it('a pause longer than the idle gap starts a new step', () => {
    let h = base();
    h = recordEdit(h, '<p>ab</p>', T);
    h = recordEdit(h, '<p>abc</p>', T + UNDO_IDLE_MS + 1);
    expect(undo(h)!.apply.html).toBe('<p>ab</p>');
  });

  it('a toolbar action starts a step; typing straight after it joins that step', () => {
    let h = base();
    h = recordEdit(h, '<p>ab</p>', T);
    h = markBoundary(h);
    h = recordEdit(h, '<p><b>ab</b></p>', T + 50);
    h = recordEdit(h, '<p><b>ab</b>c</p>', T + 100);
    // One undo removes the bold AND the "c" typed within the idle gap after
    // it. Pinned because it is a visible choice (Apple splits these).
    expect(undo(h)!.apply.html).toBe('<p>ab</p>');
  });
});

describe('undoHistory — redo', () => {
  it('undo then redo returns to where you were', () => {
    let h = base();
    h = recordEdit(h, '<p>ab</p>', T);
    const u = undo(h)!;
    const r = redo(u.history)!;
    expect(r.apply.html).toBe('<p>ab</p>');
    expect(canRedo(r.history)).toBe(false);
    expect(canUndo(r.history)).toBe(true);
  });

  it('a new edit after undo throws the redo away', () => {
    let h = base();
    h = recordEdit(h, '<p>ab</p>', T);
    const u = undo(h)!;
    expect(canRedo(u.history)).toBe(true);
    const typed = recordEdit(u.history, '<p>ax</p>', T + 5000);
    expect(canRedo(typed)).toBe(false);
  });

  it('the editor re-serialising a restored version is not a new edit', () => {
    let h = base();
    h = recordEdit(h, '<p>ab</p>', T);
    const u = undo(h)!;
    const adopted = adoptRendition(u.history, '<p>a</p>\n');
    expect(canRedo(adopted)).toBe(true);
    expect(adopted.current!.html).toBe('<p>a</p>\n');
  });
});

describe('undoHistory — the caret', () => {
  it('undo restores the caret where it was when that version was current', () => {
    let h = base();
    h = recordSelection(h, 1, 1);
    h = recordEdit(h, '<p>ab</p>', T);
    h = recordSelection(h, 2, 2);
    const u = undo(h)!;
    expect([u.apply.start, u.apply.end]).toEqual([1, 1]);
    expect([redo(u.history)!.apply.start, redo(u.history)!.apply.end]).toEqual([2, 2]);
  });

  it('nothing to undo on a freshly opened note', () => {
    expect(undo(base())).toBe(null);
    expect(redo(base())).toBe(null);
  });
});

describe('undoHistory — reopening a note (kept until the app closes)', () => {
  it('picks the history back up when the note is unchanged', () => {
    let h = base();
    h = recordEdit(h, '<p>ab</p>', T);
    const reopened = resumeOrReset(h, ['<p>ab</p>']);
    expect(undo(reopened)!.apply.html).toBe('<p>a</p>');
  });

  it('starts clean when the note changed while away (a remote edit)', () => {
    let h = base();
    h = recordEdit(h, '<p>ab</p>', T);
    const reopened = resumeOrReset(h, ['<p>ab and theirs</p>']);
    expect(canUndo(reopened)).toBe(false);
    expect(reopened.current!.html).toBe('<p>ab and theirs</p>');
  });

  it('matches either form of the opening body (stored or migrated)', () => {
    let h = base();
    h = recordEdit(h, '<html><p>ab</p></html>', T);
    expect(canUndo(resumeOrReset(h, ['<p>ab</p>', '<html><p>ab</p></html>']))).toBe(true);
  });

  it('the first edit after reopening is its own step', () => {
    let h = base();
    h = recordEdit(h, '<p>ab</p>', T);
    let r = resumeOrReset(h, ['<p>ab</p>']);
    r = recordEdit(r, '<p>abc</p>', T + 10); // within the idle gap of the last edit
    expect(undo(r)!.apply.html).toBe('<p>ab</p>');
  });

  it('a first visit starts with nothing to undo', () => {
    expect(canUndo(resumeOrReset(undefined, ['<p>x</p>']))).toBe(false);
  });
});

describe('undoStore — per note, most recent kept', () => {
  it('stores and returns each note separately', () => {
    clearUndoStore();
    storeHistory('a', resetTo(createHistory(), '<p>a</p>'));
    storeHistory('b', resetTo(createHistory(), '<p>b</p>'));
    expect(getStoredHistory('a')!.current!.html).toBe('<p>a</p>');
    expect(getStoredHistory('b')!.current!.html).toBe('<p>b</p>');
  });

  it('drops the least recently touched note past the limit', () => {
    clearUndoStore();
    for (let i = 0; i <= UNDO_STORE_LIMIT; i++) storeHistory(`n${i}`, createHistory());
    expect(getStoredHistory('n0')).toBe(undefined);
    expect(getStoredHistory(`n${UNDO_STORE_LIMIT}`) !== undefined).toBe(true);
  });

  it('touching a note keeps it from being dropped', () => {
    clearUndoStore();
    for (let i = 0; i < UNDO_STORE_LIMIT; i++) storeHistory(`n${i}`, createHistory());
    storeHistory('n0', createHistory()); // n0 is now the newest
    storeHistory('extra', createHistory());
    expect(getStoredHistory('n0') !== undefined).toBe(true);
    expect(getStoredHistory('n1')).toBe(undefined);
  });
});
