/**
 * Highlight colours (lib/notes/colourPalette.ts). The behaviour rules are
 * Apple Notes' (Stage 19 Phase 0); the contrast floor is what makes one fixed
 * colour usable in both themes.
 */
import { describe, it, expect } from './harness';
import {
  HUES,
  TINT_ALPHA,
  highlightStyle,
  highlighterAction,
  hueOf,
  normaliseHex,
} from '../lib/notes/colourPalette';

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lin = (c: number) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const lum = ([r, g, b]: number[]) => 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b!);
const contrast = (a: number[], b: number[]) => {
  const [lo, hi] = [lum(a), lum(b)].sort((x, y) => x - y);
  return (hi! + 0.05) / (lo! + 0.05);
};
/** The tint as it is actually seen: the hue at TINT_ALPHA over the page. */
const over = (fg: number[], bg: number[], alpha: number) =>
  fg.map((c, i) => Math.round(c * alpha + bg[i]! * (1 - alpha)));

const LIGHT = rgb('#FBFBFD');
const DARK = rgb('#0A0A0C');
const ALPHA = parseInt(TINT_ALPHA, 16) / 255;

describe('colourPalette — the five hues', () => {
  it("are Apple's, in Apple's order", () => {
    expect(HUES.map((h) => h.label)).toEqual(['Purple', 'Pink', 'Orange', 'Mint', 'Blue']);
  });

  it('are pinned: they are stored in notes, so a change is a data change', () => {
    expect(HUES.map((h) => h.hex)).toEqual(['#A740DB', '#DD002A', '#A96300', '#00817B', '#006EE7']);
    expect(TINT_ALPHA).toBe('33');
  });

  it('every highlight reads at 3:1 or better on its own tint, in BOTH themes', () => {
    for (const h of HUES) {
      const fg = rgb(h.hex);
      expect(contrast(fg, over(fg, LIGHT, ALPHA)) >= 3).toBe(true);
      expect(contrast(fg, over(fg, DARK, ALPHA)) >= 3).toBe(true);
    }
  });

  it('a highlight writes the hue for the text and the hue at 20% behind it', () => {
    expect(highlightStyle('mint')).toEqual({ foregroundColor: '#00817B', backgroundColor: '#00817B33' });
  });
});

describe('colourPalette — reading the colour back', () => {
  it('accepts what each platform writes', () => {
    // Android/iOS: uppercase, alpha appended when not opaque; web normalises
    // to the same. Lowercase and #rgb arrive from pasted HTML.
    expect(normaliseHex('#00817B')).toBe('#00817B');
    expect(normaliseHex('#00817B33')).toBe('#00817B');
    expect(normaliseHex('#00817b')).toBe('#00817B');
    expect(normaliseHex('#abc')).toBe('#AABBCC');
    expect(normaliseHex('')).toBe(null);
    expect(normaliseHex('rgb(0,0,0)')).toBe(null);
  });

  it('every hue round-trips through its own stored form', () => {
    for (const h of HUES) {
      expect(hueOf(highlightStyle(h.key).foregroundColor)).toBe(h.key);
      expect(hueOf(h.hex.toLowerCase())).toBe(h.key);
    }
  });

  it('a colour outside the palette is not a hue', () => {
    expect(hueOf('#FF0000')).toBe(null);
    expect(hueOf('')).toBe(null);
  });
});

describe("colourPalette — the highlighter, as Apple's behaves", () => {
  it('on plain text: applies the current hue', () => {
    expect(highlighterAction('pink', null)).toEqual({ kind: 'apply', hue: 'pink' });
  });
  it('on text already in the current hue: removes it', () => {
    expect(highlighterAction('pink', 'pink')).toEqual({ kind: 'clear' });
  });
  it('on text in another hue: switches it to the current one', () => {
    expect(highlighterAction('mint', 'pink')).toEqual({ kind: 'apply', hue: 'mint' });
  });
});
