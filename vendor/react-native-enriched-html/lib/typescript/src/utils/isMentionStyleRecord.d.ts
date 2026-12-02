import type { HtmlStyle, MentionStyleProperties } from '../types';
export declare function isMentionStyleRecord(mentionStyle: HtmlStyle['mention']): mentionStyle is Record<string, MentionStyleProperties>;
