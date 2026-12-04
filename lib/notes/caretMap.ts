/**
 * Where the caret belongs after another device's edit replaces the text.
 *
 * WHY THIS EXISTS: the editor library's `setValue` always puts the caret at
 * the END of the new text (both platforms do it on purpose). A remote edit is
 * applied with `setValue`, so without this, someone typing mid-note would have
 * their caret -- and the scroll position, and their next keystroke -- thrown to
 * the bottom of the note.
 *
 * HOW: one changed region, found as the longest common prefix and suffix of
 * the old and new plain text. A caret before it stays put; after it, it moves
 * by however much the text grew or shrank; inside it (the remote edit rewrote
 * the very words you were on), it lands at the end of what replaced them.
 *
 * Offsets are the editor's plain-text ("visible") offsets -- what
 * onChangeSelection reports and setSelection takes. Pure; tests pin it.
 */
export function mapCaretThroughEdit(
  oldText: string,
  newText: string,
  start: number,
  end: number
): { start: number; end: number } {
  if (oldText === newText) return { start, end };

  const max = Math.min(oldText.length, newText.length);
  let prefix = 0;
  while (prefix < max && oldText[prefix] === newText[prefix]) prefix++;

  // The suffix may not overlap the prefix in EITHER string.
  let suffix = 0;
  while (
    suffix < max - prefix &&
    oldText[oldText.length - 1 - suffix] === newText[newText.length - 1 - suffix]
  ) {
    suffix++;
  }

  const oldChangeEnd = oldText.length - suffix;
  const newChangeEnd = newText.length - suffix;
  const delta = newText.length - oldText.length;

  const map = (offset: number): number => {
    if (offset <= prefix) return offset;
    if (offset >= oldChangeEnd) return offset + delta;
    return newChangeEnd;
  };
  const clamp = (n: number) => Math.max(0, Math.min(n, newText.length));
  return { start: clamp(map(start)), end: clamp(map(end)) };
}
