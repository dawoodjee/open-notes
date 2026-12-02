import type { CSSProperties } from 'react';
export declare const ET_STYLE_CSS_VARS: {
    readonly fontFamily: "--et-font-family";
};
export declare function enrichedStyleToCSSVariables(style: Pick<CSSProperties, 'fontFamily'>): CSSProperties;
export declare function withBaseFontFamilyFallback(fontFamily: string): string;
