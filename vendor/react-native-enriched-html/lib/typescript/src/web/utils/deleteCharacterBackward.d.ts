import type { EditorState, Transaction } from '@tiptap/pm/state';
export declare function lastGraphemeLength(text: string): number;
export declare function deleteCharacterBackward(state: EditorState): Transaction | null;
