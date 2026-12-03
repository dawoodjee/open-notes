import { Extension } from '@tiptap/core';
import type { MentionPluginOptions } from './types';
export type { MentionPluginOptions, TriggerState } from './types';
export { mentionPluginKey } from './mentionPluginKey';
export { setMention } from './setMention';
export { startMention } from './startMention';
export { useMentionEvents } from './useMentionEvents';
export declare const MentionPlugin: Extension<MentionPluginOptions, any>;
