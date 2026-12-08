/**
 * Pure helpers in `types/note.ts`.
 *
 * `isBlankNote` gets the most attention here because it is the only function in
 * the app whose wrong answer PERMANENTLY DELETES a note rather than trashing it
 * (see `leaveNote`/`discardIfEmpty`). It also has to keep working against
 * whatever the editor emits, so if the editor is ever replaced these are the
 * tests that have to go green first.
 */
import { describe, it, expect } from './harness';
import { isBlankNote, noteToPlainText, formatNoteDate, parseNoteContent } from '../types/note';

describe('isBlankNote', () => {
  it('empty string is blank', () => {
    expect(isBlankNote('')).toBe(true);
  });

  it('the heading TenTap seeds a new note with is blank', () => {
    expect(isBlankNote('<h1></h1>')).toBe(true);
  });

  it('a paragraph left behind by typing and deleting is blank', () => {
    expect(isBlankNote('<p></p>')).toBe(true);
  });

  it('several empty blocks together are still blank', () => {
    expect(isBlankNote('<h1></h1><p></p><p></p>')).toBe(true);
  });

  it('whitespace only is blank', () => {
    expect(isBlankNote('<p>   </p>')).toBe(true);
  });

  it('a non-breaking space is blank -- it is what an "empty" line often holds', () => {
    expect(isBlankNote('<p>&nbsp;</p>')).toBe(true);
  });

  it('a single character is NOT blank', () => {
    // The note that must never be silently destroyed.
    expect(isBlankNote('<h1>r</h1>')).toBe(false);
  });

  it('a title with no body is NOT blank', () => {
    expect(isBlankNote('<h1>Groceries</h1><p></p>')).toBe(false);
  });

  it('body with no title is NOT blank', () => {
    expect(isBlankNote('<h1></h1><p>milk</p>')).toBe(false);
  });
});

describe('noteToPlainText', () => {
  it('strips tags', () => {
    expect(noteToPlainText('<h1>Title</h1><p>Body</p>')).toBe('Title\n\nBody');
  });

  it('decodes entities, because this text leaves the app', () => {
    // "Eggs &amp; bread" arriving literally in someone's Messages thread is
    // the app's mistake, not theirs.
    expect(noteToPlainText('<p>Eggs &amp; bread</p>')).toBe('Eggs & bread');
  });

  it('decodes numeric entities', () => {
    expect(noteToPlainText('<p>caf&#233;</p>')).toBe('café');
  });

  it('leaves an unknown entity exactly as written', () => {
    // A stray "&foo;" is someone's literal typing far more often than markup.
    expect(noteToPlainText('<p>a &foo; b</p>')).toContain('&foo;');
  });

  it('separates blocks with a blank line so paragraphs survive elsewhere', () => {
    expect(noteToPlainText('<p>one</p><p>two</p>')).toBe('one\n\ntwo');
  });

  it('drops empty blocks rather than emitting stray blank lines', () => {
    expect(noteToPlainText('<h1>T</h1><p></p><p>B</p>')).toBe('T\n\nB');
  });

  it('an empty note produces an empty string', () => {
    expect(noteToPlainText('<h1></h1>')).toBe('');
  });
});

describe('parseNoteContent', () => {
  it('decodes entities in the preview (a non-breaking space is not shown as "&#160;")', () => {
    const r = parseNoteContent('<p>Title</p><p>one&#160;two &amp; three &#xA0;four</p>');
    expect(r.preview).toBe('one\u00a0two & three \u00a0four');
  });

  it('skips a paragraph that is only a non-breaking space', () => {
    expect(parseNoteContent('<p>Title</p><p>&#160;</p><p>Real text</p>').preview).toBe('Real text');
  });

  it('decodes the title: it is plain text, stored and shown as such', () => {
    expect(parseNoteContent('<p>Eggs &amp; bread</p>').title).toBe('Eggs & bread');
    expect(parseNoteContent('<p>a &lt;b&gt; tag</p>').title).toBe('a <b> tag');
    expect(parseNoteContent('<p>Tom&#39;s list</p>').title).toBe("Tom's list");
    expect(parseNoteContent('<p>caf&#233; &#128512;</p>').title).toBe('café 😀');
  });

  it('decodes once: an escaped entity stays an entity', () => {
    expect(parseNoteContent('<p>write &amp;amp; for &amp;</p>').title).toBe('write &amp; for &');
  });

  it('a first line that is only a non-breaking space is not the title', () => {
    expect(parseNoteContent('<p>&#160;</p><p>Real title</p><p>Body</p>')).toEqual({
      title: 'Real title',
      preview: 'Body',
    });
    expect(parseNoteContent('<p>&#160;</p>').title).toBe('New Note');
  });

  it('truncates by characters, not by entity codes', () => {
    expect(parseNoteContent('<p>&amp;&amp;&amp;&amp;</p>', 3).title).toBe('&&&...');
  });

  it('an out-of-range numeric entity is left as written, not a crash', () => {
    expect(parseNoteContent('<p>T</p><p>a &#99999999; b</p>').preview).toBe('a &#99999999; b');
  });

  it('takes the title from the first line', () => {
    expect(parseNoteContent('<h1>Meeting notes</h1><p>Body</p>').title).toBe('Meeting notes');
  });

  it('an empty note gets the "New Note" placeholder, not an empty title', () => {
    // A blank row in the list would read as a rendering bug; the placeholder
    // is deliberate.
    expect(parseNoteContent('<h1></h1>').title).toBe('New Note');
  });
});

describe('formatNoteDate', () => {
  // formatNoteDate works in LOCAL calendar days, so fixtures are built by
  // stepping back from a local midday rather than written as UTC instants --
  // a UTC literal near midnight lands on a different local day and would make
  // these pass or fail depending on the machine's timezone.
  const now = new Date(2026, 7, 19, 15, 0, 0); // 19 Aug 2026, 15:00 local
  const daysBefore = (n: number) =>
    new Date(2026, 7, 19 - n, 9, 30, 0);

  it('today shows a time, not a date', () => {
    const out = formatNoteDate(daysBefore(0), now);
    expect(out).toBe('09:30');
  });

  it('yesterday is named', () => {
    expect(formatNoteDate(daysBefore(1), now)).toBe('Yesterday');
  });

  it('two to six days ago is a weekday name', () => {
    // Added in Stage 11; desktop-date-group-separator.png shows it and the
    // original implementation did not have it.
    const out = formatNoteDate(daysBefore(2), now);
    expect(
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].includes(out)
    ).toBe(true);
  });

  it('six days ago is still a weekday name', () => {
    const out = formatNoteDate(daysBefore(6), now);
    expect(
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].includes(out)
    ).toBe(true);
  });

  it('seven days ago is a date, not a weekday', () => {
    const out = formatNoteDate(daysBefore(7), now);
    expect(
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].includes(out)
    ).toBe(false);
  });
});

describe('the new enriched format', () => {
  // types/note.ts parses by stripping tags, so the <html> wrapper contributes
  // nothing and these all worked unchanged after the editor swap. Pinned here
  // because isBlankNote gates PERMANENT deletion, and "it happened to still
  // work" is not something to leave unasserted.
  it('an empty enriched document is blank', () => {
    expect(isBlankNote('<html>\n<p></p>\n</html>')).toBe(true);
    expect(isBlankNote('<html>\n<h1></h1>\n</html>')).toBe(true);
  });

  it('a one-character enriched note is NOT blank', () => {
    // The exact note that the library corrupted before the migration wrapper.
    expect(isBlankNote('<html>\n<h1>r</h1>\n</html>')).toBe(false);
  });

  it('titles come from the first block, wrapper ignored', () => {
    expect(parseNoteContent('<html>\n<h1>Note</h1>\n<p>Body</p>\n</html>').title).toBe('Note');
  });

  it('plain text ignores the wrapper', () => {
    expect(noteToPlainText('<html>\n<h1>Note</h1>\n<p>Body</p>\n</html>')).toBe('Note\n\nBody');
  });

  it('list items each become a line', () => {
    expect(noteToPlainText('<html>\n<ul>\n<li>a</li>\n<li>b</li>\n</ul>\n</html>')).toBe('a\n\nb');
  });

  it('the non-standard codeblock tag does not leak into text', () => {
    expect(noteToPlainText('<html>\n<codeblock>\n<p>x=1</p>\n</codeblock>\n</html>')).toBe('x=1');
  });
});

describe('parseNoteContent — nested lists (Stage 20)', () => {
  it('a nested item is its own line, not glued to its parent', () => {
    const html = '<html><h1>Groceries</h1><ul><li>Fruit<ul><li>Apples</li></ul></li><li>Milk</li></ul></html>';
    expect(parseNoteContent(html)).toEqual({ title: 'Groceries', preview: 'Fruit' });
  });
  it('a nested list as the first content still gives a clean title', () => {
    expect(parseNoteContent('<html><ul><li>Fruit<ol><li>Apples</li></ol></li></ul></html>').title).toBe('Fruit');
  });
});

