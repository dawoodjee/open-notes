import type { HtmlStyleInternal } from '../spec/EnrichedTextInputNativeComponent';
import type { EnrichedTextHtmlStyle, HtmlStyle } from '../types';
import type { EnrichedTextHtmlStyleInternal } from '../spec/EnrichedTextNativeComponent';
export declare const normalizeHtmlStyle: (style: HtmlStyle, mentionIndicators: string[]) => HtmlStyleInternal;
export declare const normalizeEnrichedTextHtmlStyle: (style: EnrichedTextHtmlStyle) => EnrichedTextHtmlStyleInternal;
