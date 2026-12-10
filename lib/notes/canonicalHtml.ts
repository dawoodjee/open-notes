/**
 * One note, two spellings -- and how to tell a broken note from a whole one.
 *
 * The iPhone and Android editors write the same document differently: iOS
 * writes `😀` and `&nbsp;`, Android writes `&#128512;` and `&#160;`. Anything
 * that compares two versions of a note has to look past that, or a document
 * read back in the other phone's spelling looks like an edit.
 *
 * Shared by the edit gate (lib/notes/editGate.ts: "is this re-emission a
 * change?") and the sync merge (lib/powersync/mergeBody.ts: "did both devices
 * make the same change?").
 */

const MARKUP_CODES = new Set([0x22, 0x26, 0x27, 0x3c, 0x3e]);

/**
 * The note with character references spelled out as the characters they are.
 *
 * Only references that cannot be markup are decoded: never one that makes `<`,
 * `>`, `&`, `"` or `'`, so text reading `&lt;b&gt;` never becomes a real `<b>`.
 * Everything else -- tags, attributes, spacing -- is left exactly as written.
 */
export function canonicalHtml(html: string): string {
  const fromCode = (m: string, code: number) =>
    Number.isInteger(code) && code > 0 && code <= 0x10ffff && !MARKUP_CODES.has(code)
      ? String.fromCodePoint(code)
      : m;
  return html
    .replace(/&#(\d+);/g, (m, n) => fromCode(m, Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => fromCode(m, parseInt(n, 16)))
    .replace(/&nbsp;/g, ' ');
}

/** Tags that never have a closing tag. */
const VOID_TAGS = new Set(['br', 'hr', 'img', 'input', 'meta', 'wbr', 'source', 'col']);

/**
 * Is this a whole document: one `<html>` element, every tag closed, in order?
 *
 * WHY. The sync merge patches raw HTML strings. When both devices changed the
 * same spot, its fuzzy fallback can apply a structural change twice and leave
 * stray `</li></ul>` and an unclosed list (reproduced 2026-12-10: two devices
 * un-nesting the same item). The editors cannot read that and flatten the
 * broken part to plain paragraphs; a few rounds of it flattened a whole note
 * on live. A merge that produces this must never be saved.
 *
 * Deliberately a structure check only -- it does not know which tag may
 * contain which. Text cannot contain a raw `<` (the editors escape it), so a
 * tag-shaped run is always a tag.
 */
export function isWellFormedHtml(html: string): boolean {
  const trimmed = html.trim();
  if (!trimmed.startsWith('<html>') || !trimmed.endsWith('</html>')) return false;
  const stack: string[] = [];
  const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*?(\/?)>/g;
  let match: RegExpExecArray | null;
  let lastIndex = 0;
  while ((match = tagRe.exec(trimmed)) !== null) {
    const [, closing, rawName, selfClosing] = match;
    const name = rawName.toLowerCase();
    lastIndex = tagRe.lastIndex;
    if (VOID_TAGS.has(name) || selfClosing) continue;
    if (closing) {
      if (stack.pop() !== name) return false;
      // Nothing may follow the closing </html>.
      if (stack.length === 0 && lastIndex !== trimmed.length) return false;
    } else {
      // Only the first tag may open at the top level.
      if (stack.length === 0 && name !== 'html') return false;
      if (stack.length === 0 && match.index !== 0) return false;
      stack.push(name);
    }
  }
  return stack.length === 0 && lastIndex === trimmed.length;
}
