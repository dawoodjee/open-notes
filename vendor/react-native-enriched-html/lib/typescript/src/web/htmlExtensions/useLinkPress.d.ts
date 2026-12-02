import type { EnrichedTextInputProps } from '../..';
export declare function useLinkPress(getOnLinkPress: () => EnrichedTextInputProps['onLinkPress']): {
    handleLinkPress: (event: PointerEvent) => boolean;
    handleLinkMouseDown: (event: MouseEvent) => boolean;
};
