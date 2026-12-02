/**
 * Highlight colours, the Apple Notes way, as pure decisions.
 *
 * THE SPEC (dev-docs/iteration-3-build-plan.md, Stage 19 Phase 0, read off
 * macOS Notes): there is no text colour. There is a highlighter and a hue,
 * one of five. A highlight draws the text IN the hue over a translucent tint
 * OF the hue. Picking a hue applies it and makes it current; the highlighter
 * on text already in the current hue removes it, on any other text applies
 * the current hue.
 *
 * WHY THESE HEX VALUES AND NOT APPLE'S. A highlight is stored as fixed hex in
 * the note (`<span style="color: …; background-color: …">`, the editor's own
 * markup -- Decisions Log 2026-12-02), so it cannot adapt to the theme. Apple's
 * system colours do adapt, and their light-mode values are too pale to read on
 * our light background. Each hue here is Apple's hue at the lightness where
 * text on its own tint is most readable in BOTH themes: 3.5:1 or better on
 * #fbfbfd and on #0a0a0c, which tests/colourPalette.test.ts holds.
 *
 * 4.5:1 on both is not reachable by any single colour -- against the light
 * background text needs luminance below ~0.18, against the dark one above it --
 * so 3:1 (WCAG's large-text level) is the floor the test enforces.
 *
 * THESE ARE STORED DATA. Changing a value later leaves every existing highlight
 * in the old shade, and `hueOf` stops recognising it (the highlighter then
 * treats it as a foreign colour and applies the current hue over it).
 */

export type HueKey = 'purple' | 'pink' | 'orange' | 'mint' | 'blue';

export interface Hue {
  key: HueKey;
  /** Apple's name for it, as the menu shows it. */
  label: string;
  /** The text colour, `#RRGGBB` uppercase -- the form all three platforms write. */
  hex: string;
}

/** Apple's menu order. */
export const HUES: readonly Hue[] = [
  { key: 'purple', label: 'Purple', hex: '#A740DB' },
  { key: 'pink', label: 'Pink', hex: '#DD002A' },
  { key: 'orange', label: 'Orange', hex: '#A96300' },
  { key: 'mint', label: 'Mint', hex: '#00817B' },
  { key: 'blue', label: 'Blue', hex: '#006EE7' },
];

/** Tint opacity behind highlighted text: 0x33 = 20%, what Apple's looks like. */
export const TINT_ALPHA = '33';

export const DEFAULT_HUE: HueKey = 'purple';

export function hueByKey(key: HueKey): Hue {
  return HUES.find((h) => h.key === key) ?? HUES[0]!;
}

/** The pair a highlight writes: the hue for the text, the hue at 20% behind it. */
export function highlightStyle(key: HueKey): { foregroundColor: string; backgroundColor: string } {
  const { hex } = hueByKey(key);
  return { foregroundColor: hex, backgroundColor: hex + TINT_ALPHA };
}

/**
 * A colour as the editor reports it, in one comparable form: `#RRGGBB`
 * uppercase, alpha dropped. Android and iOS write uppercase `#RRGGBB(AA)`, web
 * normalises to the same, and an empty string means "no colour" -- but pasted
 * or hand-written HTML can carry `#rgb` or lowercase, so those are accepted too.
 */
export function normaliseHex(value: string | null | undefined): string | null {
  if (!value) return null;
  const m = /^#([0-9a-f]{3,8})$/i.exec(value.trim());
  if (!m) return null;
  let hex = m[1]!;
  if (hex.length === 3 || hex.length === 4) hex = [...hex.slice(0, 3)].map((c) => c + c).join('');
  else if (hex.length === 6 || hex.length === 8) hex = hex.slice(0, 6);
  else return null;
  return '#' + hex.toUpperCase();
}

/** Which palette hue the text at the caret is highlighted in, if any. */
export function hueOf(foregroundColor: string | null | undefined): HueKey | null {
  const hex = normaliseHex(foregroundColor);
  if (!hex) return null;
  return HUES.find((h) => h.hex === hex)?.key ?? null;
}

export type HighlightAction = { kind: 'apply'; hue: HueKey } | { kind: 'clear' };

/** What the highlighter does, given the current hue and the selection's. */
export function highlighterAction(current: HueKey, atSelection: HueKey | null): HighlightAction {
  return atSelection === current ? { kind: 'clear' } : { kind: 'apply', hue: current };
}
