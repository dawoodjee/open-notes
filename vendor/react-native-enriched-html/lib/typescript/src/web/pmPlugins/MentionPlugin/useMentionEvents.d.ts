import type { Editor } from '@tiptap/react';
import type { MentionCallbacks } from './types';
export declare function useMentionEvents(editor: Editor, getCallbacks: () => MentionCallbacks): void;
