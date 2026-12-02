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
 * Does this note need its first line made a Title?
 *
 * Asked at two moments, both Apple Notes behaviour (Phase 0, 2026-12-02):
 * when a note is opened (a new note's first line is a Title -- read back from
 * Notes as `<h1>Groceries</h1>`), and when its text has just been cleared
 * (select all, delete, type: the first line is a Title again).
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
export function needsTitle(html: string): boolean {
  // The editor anchors empty blocks on a zero-width space; it is not content.
  const visible = html.replace(/​/g, '');
  if (!isBlankNote(visible)) return false;
  return !/<h1[\s>]/i.test(visible);
}

/**
 * Typed at the start of a line, these turn it into a list -- Apple Notes' set
 * (Phase 0, 2026-12-02): `* ` is a bulleted list, `1. ` a numbered list, `- ` a
 * DASHED list.
 *
 * `- ` maps to the bulleted list here because the editor has no dashed list
 * yet (`dashedList` is in toolbarContext's UNSUPPORTED). That is the one known
 * difference from Apple: when a dashed style exists, change this line, and
 * notes made in the meantime stay bulleted.
 *
 * Passing this list REPLACES the editor's defaults (`- ` and `1. ` only), which
 * is why both of those are repeated.
 */
export const LIST_SHORTCUTS: { trigger: string; style: 'unordered_list' | 'ordered_list' }[] = [
  { trigger: '- ', style: 'unordered_list' },
  { trigger: '* ', style: 'unordered_list' },
  { trigger: '1. ', style: 'ordered_list' },
];
