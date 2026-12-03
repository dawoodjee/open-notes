import type { HtmlStyle, MentionStyleProperties } from '../types';
export declare function expandMentionStylesForIndicators(mention: HtmlStyle['mention'] | undefined, indicators: string[], htmlStyleToMergeWith: HtmlStyle): Record<string, MentionStyleProperties>;
