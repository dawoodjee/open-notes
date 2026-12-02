import { Mark } from '@tiptap/core';
type CustomStyleAttrs = {
    foregroundColor?: string | null;
    backgroundColor?: string | null;
    fontSize?: number | null;
    fontFamily?: string | null;
};
export declare function normalizeFontFamily(value: string | null | undefined): string | null;
declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        customStyle: {
            setCustomStyle: (attrs: CustomStyleAttrs) => ReturnType;
        };
    }
}
export declare const EnrichedCustomStyle: Mark<any, any>;
export {};
