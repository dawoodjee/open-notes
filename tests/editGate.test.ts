import { describe, it, expect } from './harness';
import {
  INTERACTION_EVENTS,
  OPENING_RENDITION_MS,
  RENDITION_WINDOW_MS,
  isEdit,
  isOpeningRendition,
  isRemoteRendition,
} from '../lib/notes/editGate';

describe('isEdit — did a person cause this change event?', () => {
  it('armed, nobody has acted: a rendition, not an edit', () => {
    // The mount-time event, and the one after a remote edit is applied.
    expect(isEdit({ armed: true, userActed: false })).toBe(false);
  });

  it('armed, the person acted: an edit', () => {
    expect(isEdit({ armed: true, userActed: true })).toBe(true);
  });

  it('NOT armed: always an edit, whatever the flag says', () => {
    // Native, or a web mount whose listeners never attached. The gate must
    // never withhold a save it cannot justify -- that would discard typing.
    expect(isEdit({ armed: false, userActed: false })).toBe(true);
    expect(isEdit({ armed: false, userActed: true })).toBe(true);
  });
});

describe('INTERACTION_EVENTS', () => {
  it('covers typing, the keys the editor handles itself, clipboard, drop, IME and clicks', () => {
    for (const name of ['keydown', 'beforeinput', 'paste', 'cut', 'drop', 'compositionstart', 'pointerdown']) {
      expect((INTERACTION_EVENTS as readonly string[]).includes(name)).toBe(true);
    }
  });
});

describe('isRemoteRendition — the editor displaying another device\'s version', () => {
  it('inside the window after a remote apply: a rendition, not saved', () => {
    expect(isRemoteRendition({ now: 1000, renditionUntil: 1000 + RENDITION_WINDOW_MS })).toBe(true);
  });

  it('once the window has passed: an edit again', () => {
    expect(isRemoteRendition({ now: 1000 + RENDITION_WINDOW_MS, renditionUntil: 1000 + RENDITION_WINDOW_MS })).toBe(false);
  });

  it('no remote apply yet (window 0): never a rendition', () => {
    expect(isRemoteRendition({ now: 5, renditionUntil: 0 })).toBe(false);
  });

  it('the window is shorter than the idle a remote apply waits for', () => {
    // RichEditor holds a remote edit until 1.5 s after the last keystroke, so
    // a window this short cannot swallow typing that was already under way.
    expect(RENDITION_WINDOW_MS < 1500).toBe(true);
  });
});

describe('isOpeningRendition — Android rendering the note it was opened with', () => {
  const base = { openedAt: 1000, personActed: false, eventsSoFar: 0 };

  it('the first event right after opening, untouched: not saved', () => {
    expect(isOpeningRendition({ ...base, now: 1200 })).toBe(true);
  });

  it('a second event is saved: only the mount emission is skipped', () => {
    expect(isOpeningRendition({ ...base, now: 1200, eventsSoFar: 1 })).toBe(false);
  });

  it('after a key press it is typing, however soon', () => {
    expect(isOpeningRendition({ ...base, now: 1100, personActed: true })).toBe(false);
  });

  it('after the window it is an edit', () => {
    expect(isOpeningRendition({ ...base, now: 1000 + OPENING_RENDITION_MS })).toBe(false);
  });
});
