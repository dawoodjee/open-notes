import type { Editor } from '@tiptap/core';
import type { ResolvedPos } from '@tiptap/pm/model';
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
  return innermostItemAt(state.selection.$from);
}

function innermostItemAt($from: ResolvedPos): ItemName | null {
  for (let d = $from.depth; d > 0; d--) {
    const name = $from.node(d).type.name;
    if ((ITEM_NAMES as readonly string[]).includes(name))
      return name as ItemName;
  }
  return null;
}

/** The lists around the caret, innermost first. */
function enclosingLists(state: EditorState): ListName[] {
  return enclosingListsAt(state.selection.$from);
}

function enclosingListsAt($from: ResolvedPos): ListName[] {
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

/**
 * Vendored (patch 0008): nest or un-nest the list item at document position
 * `pos` -- the one under a finger, not the one with the caret. Used by the
 * swipe-to-indent gesture, through `nestListAtPoint` below.
 *
 * The caret is left where it was (mapped through the change), and the editor
 * is NOT focused: a swipe while reading must not raise the keyboard. Same
 * limits as indent/outdent: the first item cannot nest, and a top-level item
 * cannot un-nest (that would take it out of the list).
 */
export function nestListAtPos(
  editor: Editor,
  pos: number,
  increasing: boolean
): boolean {
  const { doc, selection: before } = editor.state;
  if (pos < 0 || pos > doc.content.size) return false;
  const $pos = doc.resolve(pos);
  const item = innermostItemAt($pos);
  if (!item) return false;
  if (!increasing && enclosingListsAt($pos).length < 2) return false;

  // The item's own alignment, which sink/lift would otherwise drop.
  let alignment: string | null = null;
  for (let d = $pos.depth; d >= 0; d--) {
    const a = $pos.node(d).attrs.textAlign;
    if (a) {
      alignment = a;
      break;
    }
  }

  let c = editor.chain().setTextSelection(pos);
  c = increasing ? c.sinkListItem(item) : c.liftListItem(item);
  if (alignment && alignment !== 'auto') c = c.setTextAlign(alignment);
  return c
    .command(({ tr }) => {
      tr.setSelection(before.map(tr.doc, tr.mapping));
      return true;
    })
    .run();
}

/**
 * `nestListAtPos` for a point given in the input's own coordinates (what a
 * React Native gesture reports): (0, 0) is the top-left of the component.
 * A point beside or between lines, rather than on one, does nothing.
 */
export function nestListAtPoint(
  editor: Editor,
  x: number,
  y: number,
  increasing: boolean
): boolean {
  const host = editor.view.dom.parentElement ?? editor.view.dom;
  const box = host.getBoundingClientRect();
  const left = box.left + x;
  const top = box.top + y;
  const hit = editor.view.posAtCoords({ left, top });
  if (!hit) return false;
  const line = editor.view.coordsAtPos(hit.pos);
  if (top < line.top - 4 || top > line.bottom + 4) return false;
  return nestListAtPos(editor, hit.pos, increasing);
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
