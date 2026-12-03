import { type CommandProps, mergeAttributes } from '@tiptap/core';
import { BulletList } from '@tiptap/extension-list';

import { applyWrappingListToSelection } from './applyWrappingListToSelection';
import { withPreservedAlignment } from './formatRules';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    dashedList: {
      toggleDashedList: () => ReturnType;
    };
  }
}

/*
 * A bulleted list drawn with dashes -- Apple Notes' "Dashed List".
 *
 * Its own node type rather than an attribute on `unorderedList`, the way
 * checklists are: Enter, merging adjacent lists, toggling and nesting all ask
 * "same kind of list?" by node type, so a separate type gets every one of
 * those right for free. Stored as `<ul data-type="dash">` on every platform.
 */
export const EnrichedDashedList = BulletList.extend({
  name: 'dashedList',

  parseHTML() {
    // Above the plain `ul` rule of `unorderedList`, which would also match.
    return [{ tag: 'ul[data-type="dash"]', priority: 51 }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'ul',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-type': 'dash',
      }),
      0,
    ];
  },

  addInputRules() {
    return [];
  },

  addKeyboardShortcuts() {
    return {};
  },

  addCommands() {
    return {
      toggleDashedList:
        () =>
        ({ editor, chain }: CommandProps) => {
          if (editor.isActive('dashedList')) {
            return withPreservedAlignment(editor, chain(), (c) =>
              c.clearNodes().setParagraph()
            );
          }

          return applyWrappingListToSelection(
            editor,
            chain,
            'dashedList',
            'listItem'
          );
        },
    };
  },
});
