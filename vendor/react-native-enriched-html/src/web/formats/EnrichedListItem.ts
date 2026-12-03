import { ListItem } from '@tiptap/extension-list';

import { listBackspace, listEnter } from './listKeyboard';
import { listTabShortcuts } from './listNesting';

const LIST_WRAPPERS = ['unorderedList', 'dashedList', 'orderedList'] as const;

export const EnrichedListItem = ListItem.extend({
  // A paragraph, optionally followed by one nested list (listNesting.ts).
  content: 'paragraph (unorderedList | dashedList | orderedList | checkboxList)?',

  addKeyboardShortcuts() {
    return {
      ...listTabShortcuts,
      Enter: ({ editor }) => listEnter(editor, 'listItem'),
      Backspace: ({ editor }) =>
        listBackspace(editor, 'listItem', LIST_WRAPPERS),
    };
  },
});
