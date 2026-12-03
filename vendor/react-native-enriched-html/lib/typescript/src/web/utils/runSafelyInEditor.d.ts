import type { Editor } from '@tiptap/react';
export declare function runSafelyInEditor<T>(editor: Editor | null, callback: (editor: Editor) => T): T | null;
