import { TaskItem } from '@tiptap/extension-list';

import { listBackspace, listEnter } from './listKeyboard';
import { listTabShortcuts } from './listNesting';

const CHECKBOX_LIST_WRAPPERS = [
  'checkboxList',
  'unorderedList',
  'dashedList',
  'orderedList',
] as const;

export const EnrichedCheckboxItem = TaskItem.extend({
  name: 'checkboxItem',

  addOptions() {
    return {
      nested: true,
      HTMLAttributes: {},
      taskListTypeName: 'checkboxList',
    };
  },

  // A paragraph, optionally followed by one nested list (listNesting.ts).
  content: 'paragraph (unorderedList | dashedList | orderedList | checkboxList)?',

  addKeyboardShortcuts() {
    return {
      ...listTabShortcuts,
      Enter: ({ editor }) => listEnter(editor, 'checkboxItem'),
      Backspace: ({ editor }) => {
        if (editor.isActive('listItem')) {
          return false;
        }
        return listBackspace(editor, 'checkboxItem', CHECKBOX_LIST_WRAPPERS);
      },
    };
  },
});
