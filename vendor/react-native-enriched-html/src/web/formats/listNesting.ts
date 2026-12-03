import type { Editor } from '@tiptap/core';
import type { EditorState } from '@tiptap/pm/state';

import { withPreservedAlignment } from './formatRules';

/*
 * Nested lists on web -- the counterpart of iOS #814 and Android #836.
 *
 * Stored form, the same as native:
 *   <ul><li>a<ul><li>b</li></ul></li></ul>
 *
 * In the editor a list item is `paragraph` optionally followed by ONE nested
 * list (EnrichedListItem / EnrichedCheckboxItem `content`), which is the
 * standard ProseMirror nested-list schema. Indent and outdent are
 * ProseMirror's own sink/lift, so the structure stays valid by construction.
 */

export const LIST_NAMES = [
  'unorderedList',
  'dashedList',
  'orderedList',
  'checkboxList',
] as const;
export type ListName = (typeof LIST_NAMES)[number];

const ITEM_NAMES = ['listItem', 'checkboxItem'] as const;
type ItemName = (typeof ITEM_NAMES)[number];

/** The item the caret is in, innermost first -- the one Tab acts on. */
function innermostItem(state: EditorState): ItemName | null {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const name = $from.node(d).type.name;
    if ((ITEM_NAMES as readonly string[]).includes(name))
      return name as ItemName;
  }
  return null;
}

/** The lists around the caret, innermost first. */
function enclosingLists(state: EditorState): ListName[] {
  const { $from } = state.selection;
  const out: ListName[] = [];
  for (let d = $from.depth; d > 0; d--) {
    const name = $from.node(d).type.name;
    if ((LIST_NAMES as readonly string[]).includes(name))
      out.push(name as ListName);
  }
  return out;
}

/**
 * Nesting depth of the caret's list, reported per list type the way native
 * does: 0 is top level; a type that is not the innermost list reports 0.
 */
export function listDepth(state: EditorState, type: ListName): number {
  const lists = enclosingLists(state);
  if (lists[0] !== type) return 0;
  return lists.length - 1;
}

/**
 * One level deeper. Needs a previous item to nest under (ProseMirror's
 * `sinkListItem` refuses otherwise), which is also what Apple Notes does:
 * the first item of a list cannot be indented.
 */
export function indentList(editor: Editor): boolean {
  const item = innermostItem(editor.state);
  if (!item) return false;
  return withPreservedAlignment(editor, editor.chain(), (c) =>
    c.focus().sinkListItem(item)
  );
}

/**
 * One level shallower, stopping at the top level: at depth 0 `liftListItem`
 * would take the item out of the list altogether, which is Backspace's job,
 * not outdent's.
 */
export function outdentList(editor: Editor): boolean {
  const item = innermostItem(editor.state);
  if (!item) return false;
  if (enclosingLists(editor.state).length < 2) return false;
  return withPreservedAlignment(editor, editor.chain(), (c) =>
    c.focus().liftListItem(item)
  );
}

/** Tab / Shift-Tab inside a list; outside one they fall through. */
export const listTabShortcuts = {
  'Tab': ({ editor }: { editor: Editor }) => {
    if (!innermostItem(editor.state)) return false;
    // Consumed even when sink is impossible (first item): a Tab that moved
    // focus out of the note from inside a list would be worse than nothing.
    indentList(editor);
    return true;
  },
  'Shift-Tab': ({ editor }: { editor: Editor }) => {
    if (!innermostItem(editor.state)) return false;
    outdentList(editor);
    return true;
  },
};
