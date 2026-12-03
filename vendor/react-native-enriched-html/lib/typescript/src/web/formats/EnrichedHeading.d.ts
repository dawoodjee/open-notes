export declare const HEADING_LEVELS: readonly [1, 2, 3, 4, 5, 6];
export type HeadingTag = `h${(typeof HEADING_LEVELS)[number]}`;
export declare const HEADING_TAGS: readonly HeadingTag[];
export declare const EnrichedHeading: import("@tiptap/core").Node<import("@tiptap/extension-heading").HeadingOptions, any>;
