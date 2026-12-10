import { diff_match_patch } from 'diff-match-patch';
import { canonicalHtml, isWellFormedHtml } from '../notes/canonicalHtml';

// One shared instance -- diff_match_patch is stateless between calls (all
// tuning lives in these instance fields), so there's no reason to allocate
// one per merge.
const dmp = new diff_match_patch();

// How far patch_apply may search from a patch's expected offset before giving
// up. The default (32) is tuned for short strings; note bodies are HTML, where
// a single edit near the top shifts every later offset by more than that, so
// well-separated edits would fail to apply purely because they moved. 1000 is
// comfortably past any realistic shift within one note.
dmp.Match_Distance = 1000;

// How much fuzziness to tolerate when locating context. 0.5 is the library
// default; stated explicitly because it's the knob that decides "same region,
// slightly moved" (merge) vs "can't find it, give up" (fall back).
dmp.Match_Threshold = 0.5;

export interface MergeResult {
  body: string;
  /**
   * 'clean'    -- server hasn't moved since our ancestor; nothing to merge.
   * 'merged'   -- both sides changed and every local edit applied cleanly.
   * 'partial'  -- both sides changed and at least one local hunk could not be
   *               placed; that hunk lost, the server's text for it stands.
   * 'no-base'  -- no ancestor recorded, so a real merge isn't possible.
   * 'overwrote'-- both sides changed and the merge came out as broken HTML;
   *               this device's version replaced the server's (Adam,
   *               2026-12-10: "this device should win"). The other device's
   *               change to the note is lost, so the caller reports it.
   */
  outcome: 'clean' | 'merged' | 'partial' | 'no-base' | 'overwrote';
}

/**
 * Three-way merge of a note body: what we have locally, what the server has
 * now, and the last version both agreed on (`base`).
 *
 * The naive alternative is last-write-wins -- upload `local` and let it
 * replace `server`. That throws away the other device's entire edit even when
 * the two touched completely different paragraphs, which is the case that
 * actually matters: two devices, both offline, editing different parts of the
 * same note.
 *
 * The trick is that `local` on its own doesn't tell you what this device
 * *changed*; only the difference between `base` and `local` does. So we take
 * that difference as a patch and replay it onto the server's current text.
 * Edits to different regions then compose naturally, because each patch
 * carries its own surrounding context and diff-match-patch locates it by that
 * context rather than by a byte offset that the other device's edit has
 * already invalidated.
 *
 * Known limit, stated plainly: this merges the raw HTML string that `body`
 * holds, not the rich-text document it represents. Edits in different
 * paragraphs merge correctly. Two edits inside the same sentence can still
 * produce odd markup, and a hunk that can't be placed is reported as
 * 'partial' rather than silently pretended to have worked. Edits that don't
 * touch are applied exactly (`mergeApart`); only when both devices edited the
 * same words is a patch placed by its surrounding text, and in repetitive
 * text that can still pick a look-alike line. Fixing that
 * properly means a CRDT-backed editor, which is a different project.
 */
export function mergeBody(base: string | null, local: string, server: string): MergeResult {
  // Server matches the ancestor: nobody else touched this note since we last
  // agreed, so our version is simply the newer one. The common path.
  if (base !== null && base === server) {
    return { body: local, outcome: 'clean' };
  }

  // Server already matches us -- someone (probably this device, via an
  // earlier op in the same queue) got there first. Nothing to do.
  if (local === server) {
    return { body: local, outcome: 'clean' };
  }

  // The same document in the other phone's spelling (iOS writes 😀 and
  // &nbsp;, Android &#128512; and &#160;): both devices made the same change.
  // Before this check the merge saw two different edits to one spot, patched
  // the change in twice and saved broken HTML -- two devices un-nesting the
  // same list item flattened a note on live (2026-12-10). Ours wins.
  if (canonicalHtml(local) === canonicalHtml(server)) {
    return { body: local, outcome: 'clean' };
  }

  // No ancestor: this note has never completed a round trip on this device,
  // so there's no way to know which side changed what. Overwriting is the
  // honest fallback -- but it's reported, not hidden, so the caller can
  // decide whether that's acceptable.
  if (base === null) {
    return { body: local, outcome: 'no-base' };
  }

  const merged = mergeCanonical(canonicalHtml(base), canonicalHtml(local), canonicalHtml(server));

  // The safety net. A merge of raw HTML can still come out broken when both
  // sides reshaped the same spot; saving that loses the note's structure on
  // every device that loads it. This device's version wins instead.
  if (merged.outcome !== 'clean' && !isWellFormedHtml(merged.body) && isWellFormedHtml(local)) {
    return { body: local, outcome: 'overwrote' };
  }
  return merged;
}

/**
 * The merge proper, on versions already in one spelling -- so a character
 * written differently by the other phone is not mistaken for an edit.
 */
function mergeCanonical(base: string, local: string, server: string): MergeResult {
  if (base === server) return { body: local, outcome: 'clean' };

  const patches = dmp.patch_make(base, local);
  if (patches.length === 0) {
    // We changed nothing since the ancestor; the server's version is strictly
    // newer. Take theirs rather than pushing a stale copy back over it.
    return { body: server, outcome: 'clean' };
  }

  // Edits that don't touch each other: apply both sides exactly, no search.
  // This is a real three-way merge (what git does, per character run rather
  // than per line), and it is the common case -- two devices editing
  // different lines, or both adding to the end of a checklist.
  const exact = mergeApart(base, local, server);
  if (exact !== null) return { body: exact, outcome: 'merged' };

  // The two devices edited the same words: there is no right answer, so fall
  // back to placing our patches by their surrounding text. First point each
  // at where its spot is NOW: a patch remembers its position in `base`, and
  // patch_apply scores candidates by text difference PLUS distance from that
  // position. When the other device had added text above, the position was
  // stale, and in repetitive text a look-alike line near it outscored the
  // exact match further away -- the edit landed on the wrong line and still
  // reported 'merged' (46 of 120 cases in tests/mergeBody.test.ts, before).
  const moved = dmp.diff_main(base, server);
  // The type declarations call these patch_obj constructors; they are objects.
  for (const p of patches as unknown as { start1: number; start2: number }[]) {
    p.start2 += dmp.diff_xIndex(moved, p.start1) - p.start1;
  }

  const [merged, applied] = dmp.patch_apply(patches, server);
  const allApplied = applied.every(Boolean);

  return {
    body: merged,
    outcome: allApplied ? 'merged' : 'partial',
  };
}

/** One side's change: base[start, end) replaced by `text`. */
interface Hunk {
  start: number;
  end: number;
  text: string;
}

/** What changed from `a` to `b`, as replacements of ranges of `a`. */
function hunksOf(a: string, b: string): Hunk[] {
  const diffs = dmp.diff_main(a, b);
  // A character diff can describe an added line as starting mid-line --
  // "</p>\n<p>new item" inserted after "text" rather than "<p>new item</p>\n"
  // after "</p>\n": the same characters, rotated. That puts it right where
  // this device's edit is, so the two would look like they collide. This
  // slides each change to word and line edges without changing what it says.
  dmp.diff_cleanupSemanticLossless(diffs);
  const hunks: Hunk[] = [];
  let pos = 0;
  let current: Hunk | null = null;
  for (const [op, text] of diffs) {
    if (op === 0) {
      if (current) hunks.push(current);
      current = null;
      pos += text.length;
      continue;
    }
    current ??= { start: pos, end: pos, text: '' };
    if (op === -1) {
      pos += text.length;
      current.end = pos;
    } else {
      current.text += text;
    }
  }
  if (current) hunks.push(current);
  return hunks;
}

/**
 * Both sides' changes applied at their exact places in `base`, or null when a
 * change of ours touches one of theirs. Touching includes sharing an edge, and
 * both inserting at the same point: which goes first is a guess, so it isn't
 * made here.
 */
function mergeApart(base: string, local: string, server: string): string | null {
  const ours = hunksOf(base, local);
  const theirs = hunksOf(base, server);
  for (const o of ours) {
    for (const t of theirs) {
      if (o.start <= t.end && t.start <= o.end) return null;
    }
  }
  const all = [...ours, ...theirs].sort((x, y) => x.start - y.start);
  let out = '';
  let pos = 0;
  for (const h of all) {
    out += base.slice(pos, h.start) + h.text;
    pos = h.end;
  }
  return out + base.slice(pos);
}
