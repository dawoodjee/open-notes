import { Extension } from '@tiptap/core';
import type { TextShortcut, HtmlStyle } from '../../types';
export interface TextShortcutsPluginOptions {
    getTextShortcuts: () => TextShortcut[];
    getHtmlStyle: () => Required<HtmlStyle>;
}
export declare const TextShortcutsPlugin: Extension<TextShortcutsPluginOptions, any>;
