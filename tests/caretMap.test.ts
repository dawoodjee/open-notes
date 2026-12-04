import { describe, it, expect } from './harness';
import { mapCaretThroughEdit } from '../lib/notes/caretMap';

const at = (r: { start: number; end: number }) => [r.start, r.end];

describe('caretMap — keeping the caret through a remote edit', () => {
  it('an edit after the caret leaves it where it is', () => {
    // caret after "Hello" (5); someone appends to the end
    expect(at(mapCaretThroughEdit('Hello world', 'Hello world, again', 5, 5))).toEqual([5, 5]);
  });

  it('an edit before the caret shifts it by the length added', () => {
    // caret after "world" (11); "big " inserted at 6
    expect(at(mapCaretThroughEdit('Hello world', 'Hello big world', 11, 11))).toEqual([15, 15]);
  });

  it('a deletion before the caret shifts it back', () => {
    expect(at(mapCaretThroughEdit('Hello big world', 'Hello world', 15, 15))).toEqual([11, 11]);
  });

  it('a caret inside the rewritten words lands at the end of the replacement', () => {
    // caret in "big" (8); "big" replaced by "small"
    expect(at(mapCaretThroughEdit('Hello big world', 'Hello small world', 8, 8))).toEqual([11, 11]);
  });

  it('a selection spanning the edit keeps both ends sensible', () => {
    // select "Hello big" (0..9); "big" -> "small"
    expect(at(mapCaretThroughEdit('Hello big world', 'Hello small world', 0, 9))).toEqual([0, 11]);
  });

  it('repeated characters do not let prefix and suffix overlap', () => {
    // "xaaay" -> "xaaaay"; caret after "y" must follow the added "a"
    expect(at(mapCaretThroughEdit('xaaay', 'xaaaay', 5, 5))).toEqual([6, 6]);
  });

  it('text inserted exactly at the caret goes after it', () => {
    // the caret stays before what the other device typed at the same spot
    expect(at(mapCaretThroughEdit('ab', 'aXb', 1, 1))).toEqual([1, 1]);
  });

  it('identical text changes nothing', () => {
    expect(at(mapCaretThroughEdit('same', 'same', 2, 3))).toEqual([2, 3]);
  });

  it('never returns an offset past the new end', () => {
    expect(at(mapCaretThroughEdit('a long note', '', 7, 7))).toEqual([0, 0]);
  });

  it('a whole new line above the caret moves it down by that line', () => {
    const before = 'Title\nline one\nline two';
    const after = 'Title\nNEW\nline one\nline two';
    const caret = before.indexOf('two');
    expect(at(mapCaretThroughEdit(before, after, caret, caret))).toEqual([
      after.indexOf('two'),
      after.indexOf('two'),
    ]);
  });
});
