import { describe, it, expect } from './harness';
import { matchesSearch } from '../lib/notes/search';

const note = '<html>\n<h1>Eggs &amp; bread</h1>\n<p>Buy <strong>milk</strong> and caf&#233;</p>\n<ul><li>apples</li></ul>\n</html>';

describe('matchesSearch -- the words a reader sees, not the HTML', () => {
  it('finds real words, any case, across formatting', () => {
    expect(matchesSearch(note, 'MILK')).toBe(true);
    expect(matchesSearch(note, 'buy milk')).toBe(true);
    expect(matchesSearch(note, 'apples')).toBe(true);
    expect(matchesSearch(note, 'eggs & bread')).toBe(true);
    expect(matchesSearch(note, 'café')).toBe(true);
  });

  it('does not find tag names, attributes or character codes', () => {
    for (const q of ['strong', 'li', '<p', 'html', 'amp', '&#233', 'h1']) {
      expect(matchesSearch(note, q)).toBe(false);
    }
  });

  it('a padded query is the same query; an empty one matches everything', () => {
    expect(matchesSearch(note, '  milk  ')).toBe(true);
    expect(matchesSearch(note, '   ')).toBe(true);
  });

  it('an edited note is searched as it is now', () => {
    expect(matchesSearch('<p>before</p>', 'after')).toBe(false);
    expect(matchesSearch('<p>after</p>', 'after')).toBe(true);
  });
});
