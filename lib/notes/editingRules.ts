/**
 * The Apple Notes editing rules, as pure decisions.
 *
 * Iteration 3's reference for how the editor behaves is Apple Notes itself
 * (dev-docs/iteration-3-build-plan.md, Decisions Log 2026-12-02), and each rule
 * here was checked against it before it was written. The editor
 * (components/RichEditor.tsx) only EXECUTES what these return, through the same
 * toggles a toolbar button uses -- the same split as lib/notes/paragraphStyle.ts,
 * so every rule is testable without a device.
 *
 * Rules that change the document must stay rare and specific: anything this
 * module asks for goes through the editor like a keystroke, and on a phone that
 * is saved and synced.
 */
import { isBlankNote } from '@/types/note';

/**
 * Does a note that has just been opened need its first line made a Title?
 *
 * APPLE NOTES: a new note's first line is a Title -- read back from Notes as
 * `<h1>Groceries</h1>` (Phase 0, 2026-12-02).
 *
 * WHY THIS IS NEEDED AT ALL. New notes are seeded `<h1></h1>`
 * (lib/notes/htmlMigrate.ts), and on iOS and web that is enough. Android's
 * parser drops an EMPTY heading (it never anchors one -- see the plan's
 * "Android Title" entry), so a new note there starts as Body. Patching the
 * parser made the live view and the saved note disagree, so the rule lives here
 * instead and asks the editor for the heading the way a person tapping H1 would.
 *
 * True only when the document has NO visible text and NO heading. Text already
 * there means someone wrote it in whatever style they chose; a heading already
 * there means the seed survived (iOS, web) and toggling would turn it OFF --
 * the editor's toggles are their own inverse.
 */
export function needsTitleOnOpen(html: string): boolean {
  // The editor anchors empty blocks on a zero-width space; it is not content.
  const visible = html.replace(/​/g, '');
  if (!isBlankNote(visible)) return false;
  return !/<h1[\s>]/i.test(visible);
}
