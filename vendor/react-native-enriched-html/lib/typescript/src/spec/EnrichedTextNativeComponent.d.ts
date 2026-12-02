import { type ColorValue } from 'react-native';
import type { CodegenTypes, HostComponent, ViewProps } from 'react-native';
type Heading = {
    fontSize?: CodegenTypes.Float;
    bold?: boolean;
};
export interface EnrichedTextHtmlStyleInternal {
    h1?: Heading;
    h2?: Heading;
    h3?: Heading;
    h4?: Heading;
    h5?: Heading;
    h6?: Heading;
    blockquote?: {
        borderColor?: ColorValue;
        borderWidth?: CodegenTypes.Float;
        gapWidth?: CodegenTypes.Float;
        color?: ColorValue;
    };
    codeblock?: {
        color?: ColorValue;
        borderRadius?: CodegenTypes.Float;
        backgroundColor?: ColorValue;
    };
    code?: {
        color?: ColorValue;
        backgroundColor?: ColorValue;
    };
    a?: {
        color?: ColorValue;
        textDecorationLine?: string;
        pressColor?: ColorValue;
        pressTextDecorationLine?: string;
    };
    mention?: CodegenTypes.UnsafeMixed;
    ol?: {
        gapWidth?: CodegenTypes.Float;
        marginLeft?: CodegenTypes.Float;
        markerFontWeight?: string;
        markerColor?: ColorValue;
    };
    ul?: {
        bulletColor?: ColorValue;
        bulletSize?: CodegenTypes.Float;
        marginLeft?: CodegenTypes.Float;
        gapWidth?: CodegenTypes.Float;
    };
    ulCheckbox?: {
        gapWidth?: CodegenTypes.Float;
        boxSize?: CodegenTypes.Float;
        marginLeft?: CodegenTypes.Float;
        boxColor?: ColorValue;
    };
}
export interface OnLinkPressEvent {
    url: string;
}
export interface OnMentionPressEventInternal {
    text: string;
    indicator: string;
    attributes: CodegenTypes.UnsafeMixed;
}
export interface OnMentionPressEvent {
    text: string;
    indicator: string;
    attributes: Record<string, string>;
}
export interface OnImagePressEvent {
    image: {
        uri: string;
        width: CodegenTypes.Float;
        height: CodegenTypes.Float;
    };
}
export interface NativeProps extends ViewProps {
    text: string;
    htmlStyle?: EnrichedTextHtmlStyleInternal;
    useHtmlNormalizer: boolean;
    allowFontScaling?: boolean;
    ellipsizeMode: string;
    numberOfLines: CodegenTypes.Int32;
    selectable: boolean;
    selectionColor?: ColorValue;
    onLinkPress?: CodegenTypes.DirectEventHandler<OnLinkPressEvent>;
    onMentionPress?: CodegenTypes.DirectEventHandler<OnMentionPressEventInternal>;
    onImagePress?: CodegenTypes.DirectEventHandler<OnImagePressEvent>;
    color?: ColorValue;
    fontSize?: CodegenTypes.Float;
    lineHeight?: CodegenTypes.Float;
    fontFamily?: string;
    fontWeight?: string;
    fontStyle?: string;
}
declare const _default: HostComponent<NativeProps>;
export default _default;
