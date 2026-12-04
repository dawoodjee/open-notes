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
  UNDO_IDLE_MS,
} from '../lib/notes/undoHistory';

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
