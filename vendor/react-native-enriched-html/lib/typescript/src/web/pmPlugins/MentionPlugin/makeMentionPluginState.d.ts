import type { StateField } from '@tiptap/pm/state';
import type { MentionPluginOptions, TriggerState } from './types';
export declare function makeMentionPluginState(getIndicators: MentionPluginOptions['getIndicators']): StateField<TriggerState>;
