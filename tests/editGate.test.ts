import { describe, it, expect } from './harness';
import {
  INTERACTION_EVENTS,
  RENDITION_WINDOW_MS,
  isEdit,
  isOpeningRendition,
  isOwnEcho,
  isRemoteRendition,
  sameDocument,
  sameWords,
  wordsOf,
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
    expect(isRemoteRendition({ now: 1000, renditionUntil: 1000 + RENDITION_WINDOW_MS, sameText: true })).toBe(true);
  });

  it('once the window has passed: an edit again', () => {
    expect(isRemoteRendition({ now: 1000 + RENDITION_WINDOW_MS, renditionUntil: 1000 + RENDITION_WINDOW_MS, sameText: true })).toBe(false);
  });

  it('no remote apply yet (window 0): never a rendition', () => {
    expect(isRemoteRendition({ now: 5, renditionUntil: 0, sameText: true })).toBe(false);
  });

  it('inside the window, changed words are typing and are saved', () => {
    // Android's on-screen keyboard reports no key press, so this is the only
    // thing that tells its typing from a redraw.
    expect(isRemoteRendition({ now: 1000, renditionUntil: 1000 + RENDITION_WINDOW_MS, sameText: false })).toBe(false);
  });

  it('the window is shorter than the idle a remote apply waits for', () => {
    // RichEditor holds a remote edit until 1.5 s after the last keystroke, so
    // a window this short cannot swallow typing that was already under way.
    expect(RENDITION_WINDOW_MS < 1500).toBe(true);
  });
});

describe('isOpeningRendition — Android rendering the note it was opened with', () => {
  const base = { personActed: false, eventsSoFar: 0, sameText: true };

  it('the first event, untouched, same words: not saved -- however late (4 s on a cold start)', () => {
    expect(isOpeningRendition(base)).toBe(true);
  });

  it('a second event is saved: only the mount emission is skipped', () => {
    expect(isOpeningRendition({ ...base, eventsSoFar: 1 })).toBe(false);
  });

  it('after a key press it is typing', () => {
    expect(isOpeningRendition({ ...base, personActed: true })).toBe(false);
  });

  it('changed words are typing, with no key press reported (Android keyboard)', () => {
    expect(isOpeningRendition({ ...base, sameText: false })).toBe(false);
  });
});

describe('sameWords — a redraw changes markup, not words', () => {
  it('Android and iPhone serialisations of the same note match', () => {
    expect(
      sameWords(
        '<html>\n<h1>Undo test</h1>\n<p>a&#160; b</p>\n</html>',
        '<html><h1>Undo test</h1><p>a\u00a0 b</p></html>'
      )
    ).toBe(true);
  });

  it('a character written as a numeric reference matches the character (Android vs iPhone, measured)', () => {
    expect(sameWords('<p>text&#128512; i4</p>', '<p>text\u{1F600} i4</p>')).toBe(true);
    expect(sameWords('<p>a5&#160; b1</p>', '<p>a5\u00a0 b1</p>')).toBe(true);
    expect(sameWords('<p>&#x1F600;</p>', '<p>\u{1F600}</p>')).toBe(true);
  });

  it('markup alone (lists, emphasis) does not count', () => {
    expect(sameWords('<ul><li>one</li><li>two</li></ul>', '<ol><li><b>one</b></li><li>two</li></ol>')).toBe(true);
  });

  it('a typed character does count', () => {
    expect(sameWords('<p>red three a</p>', '<p>red three aq</p>')).toBe(false);
  });

  it('an emptied line is a change', () => {
    expect(sameWords('<p>one</p><p>two</p>', '<p>one</p><p></p>')).toBe(false);
  });

  it('a typed space does count (a remote edit applied next would erase it unsaved)', () => {
    expect(sameWords('<p>red three a</p>', '<p>red three a </p>')).toBe(false);
  });
});

describe('sameDocument -- the same note, written differently', () => {
  // Measured 2026-12-08: what Android emitted after a tap on a misspelled word,
  // and the document it was showing (verbatim).
  const shown =
    '<html>\n<h1>Fix check</h1>\n<p>plain\u{1F600}</p>\n<ul>\n<li>Sr kmnb&nbsp; ghjf wert</li>\n</ul>\n</html>';
  const emitted =
    '<html>\n<h1>Fix check</h1>\n<p>plain&#128512;</p>\n<ul>\n<li>Sr kmnb&#160; ghjf wert</li>\n</ul>\n</html>';

  it('Android and iPhone spellings of the same characters match (measured)', () => {
    expect(sameDocument(emitted, shown)).toBe(true);
    expect(sameDocument('<p>a&#xA0;b</p>', '<p>a&nbsp;b</p>')).toBe(true);
  });

  it('a formatting change is a change', () => {
    expect(sameDocument('<p>one</p>', '<p><b>one</b></p>')).toBe(false);
  });

  it('a ticked checkbox (an attribute) is a change', () => {
    expect(sameDocument('<li checked="false">a</li>', '<li checked="true">a</li>')).toBe(false);
  });

  it('text that looks like markup never equals markup', () => {
    expect(sameDocument('<p>&lt;b&gt;x</p>', '<p><b>x</p>')).toBe(false);
    expect(sameDocument('<p>&#60;b&#62;x</p>', '<p><b>x</p>')).toBe(false);
    expect(sameDocument('<p>a &#38; b</p>', '<p>a & b</p>')).toBe(false);
  });

  it('a typed character or space is a change', () => {
    expect(sameDocument('<p>red</p>', '<p>reds</p>')).toBe(false);
    expect(sameDocument('<p>red</p>', '<p>red </p>')).toBe(false);
  });

  it('nothing to compare with: a change', () => {
    expect(sameDocument('<p>a</p>', undefined)).toBe(false);
  });
});

describe('isOwnEcho -- this editor\'s save coming back, or news?', () => {
  // The ledger holds every text this editor produced or showed: v1 (shown at
  // mount, written elsewhere) and v2 (typed here).
  const ledger = new Set(['<p>v1</p>', '<p>v2</p>']);
  const seen = new Set(['rev-mount']);
  const mine = new Set(['rev-saved-here', 'rev-merged-here']);
  const echo = (text: string, rev: string | null) => isOwnEcho({ text, rev }, ledger, seen, (r) => mine.has(r));

  it('its own save, however stale: an echo', () => {
    expect(echo('<p>v2</p>', 'rev-saved-here')).toBe(true);
  });

  it('another device writing a version shown before (a revert): news', () => {
    expect(echo('<p>v1</p>', 'rev-other-device')).toBe(false);
  });

  it('a write it already showed, delivered again: an echo', () => {
    expect(echo('<p>v1</p>', 'rev-mount')).toBe(true);
  });

  it('new text is news, whoever wrote it -- the merge write-back carries the other device\'s words', () => {
    expect(echo('<p>v3</p>', 'rev-other-device')).toBe(false);
    expect(echo('<p>v3</p>', 'rev-merged-here')).toBe(false);
  });

  it('an unencrypted body has no write identity: the text-only rule', () => {
    expect(echo('<p>v1</p>', null)).toBe(true);
    expect(echo('<p>v3</p>', null)).toBe(false);
  });
});

describe('sameWords — nested lists (2026-12-10)', () => {
  // iOS redraws a note it is handed as plain paragraphs for a moment, before
  // its styles apply. The gate must see those as the same words, or it saves
  // the plain redraw -- which flattened a note on live.
  const nested =
    '<html>\n<h1>Todo</h1>\n<ul>\n<li>parent&#160;one<ul data-type="dash">\n<li>child</li>\n<li>child two<ol>\n<li>grandchild</li>\n</ol>\n</li>\n</ul>\n</li>\n<li>after</li>\n</ul>\n</html>';
  const plainRedraw =
    '<html>\n<p>Todo</p>\n<p>parent&nbsp;one</p>\n<p>child</p>\n<p>child two</p>\n<p>grandchild</p>\n<p>after</p>\n</html>';

  it('a nested list reads as its own lines', () => {
    expect(wordsOf(nested)).toBe('Todo\nparent one\nchild\nchild two\ngrandchild\nafter');
  });

  it("iOS's plain redraw of a nested note has the same words", () => {
    expect(sameWords(plainRedraw, nested)).toBe(true);
  });

  it('a real edit inside a nested item is still a change', () => {
    expect(sameWords(plainRedraw.replace('child two', 'child 2'), nested)).toBe(false);
  });
});
