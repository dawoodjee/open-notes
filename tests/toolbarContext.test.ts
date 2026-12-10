/**
 * The keyboard bar's context-awareness.
 *
 * The assertions that matter are the INVARIANTS across contexts, not any one
 * ordering. The bar sits under a moving thumb and its context can change
 * mid-gesture -- typing `- ` turns a paragraph into a list item -- so "the set
 * never changes, only the order" is the property that keeps a button from
 * sliding out from under a finger already reaching for it.
 */
import { describe, it, expect } from './harness';
import {
  isSupported,
  toolbarOrder,
  UNSUPPORTED,
  type EditorContext,
  type ToolKey,
} from '../lib/notes/toolbarContext';

const PLAIN: EditorContext = { onListItem: false, onBlankBodyLine: false };
const LIST: EditorContext = { onListItem: true, onBlankBodyLine: false };
const BLANK: EditorContext = { onListItem: false, onBlankBodyLine: true };
const EMPTY_BULLET: EditorContext = { onListItem: true, onBlankBodyLine: true };

const ALL = [PLAIN, LIST, BLANK, EMPTY_BULLET];

const sorted = (keys: ToolKey[]) => [...keys].sort().join(',');

describe('toolbarOrder — what comes forward', () => {
  it('on a list item: indent, outdent, strikethrough lead', () => {
    expect(toolbarOrder(LIST).slice(0, 3)).toEqual(['indent', 'outdent', 'strikethrough']);
  });

  it('on a blank body line: heading and bullet lead', () => {
    expect(toolbarOrder(BLANK).slice(0, 2)).toEqual(['heading', 'bulletList']);
  });

  it('anywhere else: the plain inline set, bold first', () => {
    expect(toolbarOrder(PLAIN)[0]).toBe('bold');
  });

  it('AN EMPTY BULLET IS STILL A BULLET', () => {
    // Both contexts are true at once here, and list has to win: on an empty
    // bullet you want to nest it, not to turn its line into a heading.
    expect(toolbarOrder(EMPTY_BULLET).slice(0, 3)).toEqual(['indent', 'outdent', 'strikethrough']);
  });
});

describe('toolbarOrder — invariants across every context', () => {
  it('THE SET NEVER CHANGES, ONLY THE ORDER', () => {
    // The one that keeps a control from sliding out from under a thumb that is
    // already moving toward it.
    const reference = sorted(toolbarOrder(PLAIN));
    for (const ctx of ALL) {
      expect(sorted(toolbarOrder(ctx))).toBe(reference);
    }
  });

  it('Dashed list sits right after Bulleted list on the phone bar', () => {
    const order = toolbarOrder(PLAIN);
    expect(order.indexOf('dashedList')).toBe(order.indexOf('bulletList') + 1);
  });

  it('never repeats a control', () => {
    for (const ctx of ALL) {
      const order = toolbarOrder(ctx);
      expect(new Set(order).size).toBe(order.length);
    }
  });

  it('the promoted controls are REMOVED from their resting positions', () => {
    // Otherwise they would appear twice -- once at the front and once where
    // they normally live -- which the no-duplicates test would catch, but this
    // says why it matters.
    const order = toolbarOrder(LIST);
    expect(order.indexOf('strikethrough')).toBe(2);
    expect(order.lastIndexOf('strikethrough')).toBe(2);
  });

  it('unsupported controls are still present, never dropped', () => {
    // They render dimmed. Dropping them would make the bar's layout shift the
    // day the editor gains them, which is the whole reason for showing them.
    //
    // Scoped to the keys the BAR carries, not every unsupported key in the
    // vocabulary: `ToolKey` also names actions that only the desktop `Aa`
    // panel shows, and the bar is not wrong to leave those out.
    const barUnsupported = toolbarOrder(PLAIN).filter((key) => UNSUPPORTED.includes(key));
    expect(barUnsupported.length > 0).toBe(true);

    for (const ctx of ALL) {
      const order = toolbarOrder(ctx);
      for (const key of barUnsupported) {
        expect(order.includes(key)).toBe(true);
      }
    }
  });

  it('a key the bar does not carry is still a known tool', () => {
    // The desktop panel's own rows go through the same isSupported() gate, so
    // they have to be part of the vocabulary even though no bar shows them.
    expect(isSupported('heading2')).toBe(true);
    // Dashed List left UNSUPPORTED when the vendored editor gained it.
    expect(isSupported('dashedList')).toBe(true);
    expect(toolbarOrder(PLAIN).includes('heading2')).toBe(false);
  });

  it('the list context leads with three controls that all work (Stage 20)', () => {
    // This test used to record indent and outdent as dead -- "if it ever fails
    // because they became supported, that is the good outcome". It did: the
    // vendored editor nests lists.
    expect(isSupported('indent')).toBe(true);
    expect(isSupported('outdent')).toBe(true);
    expect(isSupported('strikethrough')).toBe(true);
  });
});
