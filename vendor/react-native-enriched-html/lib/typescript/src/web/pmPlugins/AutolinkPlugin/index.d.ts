import { Extension } from '@tiptap/core';
import { type LinkEmitterState } from '../../tiptapWatchers/emitLinkDetected';
interface AutolinkPluginOptions {
    getLinkEmitter: () => LinkEmitterState;
}
export declare const AutolinkPlugin: Extension<AutolinkPluginOptions, any>;
export {};
