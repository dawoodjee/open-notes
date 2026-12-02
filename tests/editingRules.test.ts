/**
 * The Apple Notes editing rules. Each case is a document the editor really
 * reports -- the round-trip harness (app/dev-roundtrip.tsx) is where these
 * shapes come from.
 */
import { describe, it, expect } from './harness';
import { LIST_SHORTCUTS, needsTitleOnOpen } from '../lib/notes/editingRules';

describe('needsTitleOnOpen', () => {
  it('Android: an empty note that lost its <h1> seed gets one', () => {
    // What Android's parser hands back for the `<html>\n<h1></h1>\n</html>` seed.
    expect(needsTitleOnOpen('<html>\n</html>')).toBe(true);
    expect(needsTitleOnOpen('<html></html>')).toBe(true);
    expect(needsTitleOnOpen('')).toBe(true);
  });

  it('a blank body line or a zero-width anchor is still empty', () => {
    expect(needsTitleOnOpen('<html>\n<p></p>\n</html>')).toBe(true);
    expect(needsTitleOnOpen('<html>\n<p>​</p>\n</html>')).toBe(true);
    expect(needsTitleOnOpen('<html><br></html>')).toBe(true);
  });

  it('NEVER when the heading survived — toggling would turn it off', () => {
    // iOS and web keep the seed.
    expect(needsTitleOnOpen('<html>\n<h1></h1>\n</html>')).toBe(false);
    expect(needsTitleOnOpen('<html><h1></h1></html>')).toBe(false);
    expect(needsTitleOnOpen('<html><h1>​</h1></html>')).toBe(false);
  });

  it('NEVER when there is text, whatever style it is in', () => {
    expect(needsTitleOnOpen('<html>\n<p>Body first, on purpose</p>\n</html>')).toBe(false);
    expect(needsTitleOnOpen('<html>\n<ul>\n<li>Milk</li>\n</ul>\n</html>')).toBe(false);
    expect(needsTitleOnOpen('<html>\n<h1>Groceries</h1>\n</html>')).toBe(false);
  });
});

describe('LIST_SHORTCUTS', () => {
  it("covers Apple's three list starters", () => {
    const triggers = LIST_SHORTCUTS.map((s) => s.trigger).sort();
    expect(triggers).toEqual(['* ', '- ', '1. ']);
  });
  it('keeps the editor defaults it replaces', () => {
    expect(LIST_SHORTCUTS.some((s) => s.trigger === '- ' && s.style === 'unordered_list')).toBe(true);
    expect(LIST_SHORTCUTS.some((s) => s.trigger === '1. ' && s.style === 'ordered_list')).toBe(true);
  });
});
