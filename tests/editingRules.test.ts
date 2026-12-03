/**
 * The Apple Notes editing rules. Each case is a document the editor really
 * reports -- the round-trip harness (app/dev-roundtrip.tsx) is where these
 * shapes come from.
 */
import { describe, it, expect } from './harness';
import { LIST_SHORTCUTS, needsTitle } from '../lib/notes/editingRules';

describe('needsTitle', () => {
  it('Android: an empty note that lost its <h1> seed gets one', () => {
    // What Android's parser hands back for the `<html>\n<h1></h1>\n</html>` seed.
    expect(needsTitle('<html>\n</html>')).toBe(true);
    expect(needsTitle('<html></html>')).toBe(true);
    expect(needsTitle('')).toBe(true);
  });

  it('a blank body line or a zero-width anchor is still empty', () => {
    expect(needsTitle('<html>\n<p></p>\n</html>')).toBe(true);
    expect(needsTitle('<html>\n<p>​</p>\n</html>')).toBe(true);
    expect(needsTitle('<html><br></html>')).toBe(true);
  });

  it('NEVER when the heading survived — toggling would turn it off', () => {
    // iOS and web keep the seed.
    expect(needsTitle('<html>\n<h1></h1>\n</html>')).toBe(false);
    expect(needsTitle('<html><h1></h1></html>')).toBe(false);
    expect(needsTitle('<html><h1>​</h1></html>')).toBe(false);
  });

  it('NEVER when there is text, whatever style it is in', () => {
    expect(needsTitle('<html>\n<p>Body first, on purpose</p>\n</html>')).toBe(false);
    expect(needsTitle('<html>\n<ul>\n<li>Milk</li>\n</ul>\n</html>')).toBe(false);
    expect(needsTitle('<html>\n<h1>Groceries</h1>\n</html>')).toBe(false);
  });
});

describe('LIST_SHORTCUTS', () => {
  it("covers Apple's three list starters", () => {
    const triggers = LIST_SHORTCUTS.map((s) => s.trigger).sort();
    expect(triggers).toEqual(['* ', '- ', '1. ']);
  });
  it("maps them as Apple does: `- ` dashes, `* ` dots, `1. ` numbers", () => {
    const style = (t: string) => LIST_SHORTCUTS.find((s) => s.trigger === t)?.style;
    expect(style('- ')).toBe('dashed_list');
    expect(style('* ')).toBe('unordered_list');
    expect(style('1. ')).toBe('ordered_list');
  });
});
