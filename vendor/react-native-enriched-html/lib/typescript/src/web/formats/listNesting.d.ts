import type { Editor } from '@tiptap/core';
import type { EditorState } from '@tiptap/pm/state';
export declare const LIST_NAMES: readonly ["unorderedList", "dashedList", "orderedList", "checkboxList"];
export type ListName = (typeof LIST_NAMES)[number];
/**
 * Nesting depth of the caret's list, reported per list type the way native
 * does: 0 is top level; a type that is not the innermost list reports 0.
 */
export declare function listDepth(state: EditorState, type: ListName): number;
/**
 * One level deeper. Needs a previous item to nest under (ProseMirror's
 * `sinkListItem` refuses otherwise), which is also what Apple Notes does:
 * the first item of a list cannot be indented.
 */
export declare function indentList(editor: Editor): boolean;
/**
 * One level shallower, stopping at the top level: at depth 0 `liftListItem`
 * would take the item out of the list altogether, which is Backspace's job,
 * not outdent's.
 */
export declare function outdentList(editor: Editor): boolean;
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
export declare function nestListAtPos(editor: Editor, pos: number, increasing: boolean): boolean;
/**
 * `nestListAtPos` for a point given in the input's own coordinates (what a
 * React Native gesture reports): (0, 0) is the top-left of the component.
 * A point beside or between lines, rather than on one, does nothing.
 */
export declare function nestListAtPoint(editor: Editor, x: number, y: number, increasing: boolean): boolean;
/** Tab / Shift-Tab inside a list; outside one they fall through. */
export declare const listTabShortcuts: {
    Tab: ({ editor }: {
        editor: Editor;
    }) => boolean;
    'Shift-Tab': ({ editor }: {
        editor: Editor;
    }) => boolean;
};
