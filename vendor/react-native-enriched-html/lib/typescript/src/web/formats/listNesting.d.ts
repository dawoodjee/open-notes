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
/** Tab / Shift-Tab inside a list; outside one they fall through. */
export declare const listTabShortcuts: {
    Tab: ({ editor }: {
        editor: Editor;
    }) => boolean;
    'Shift-Tab': ({ editor }: {
        editor: Editor;
    }) => boolean;
};
