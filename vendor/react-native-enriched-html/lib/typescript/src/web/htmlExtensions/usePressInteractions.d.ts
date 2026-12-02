import { type RefObject } from 'react';
import type { OnLinkPressEvent, OnMentionPressEvent, OnImagePressEvent } from '../../types';
type OnLinkPressEventRef = RefObject<((event: OnLinkPressEvent) => void) | undefined>;
type OnMentionPressEventRef = RefObject<((event: OnMentionPressEvent) => void) | undefined>;
type OnImagePressEventRef = RefObject<((event: OnImagePressEvent) => void) | undefined>;
export declare function usePressInteractions(containerRef: RefObject<HTMLDivElement | null>, onLinkPressRef: OnLinkPressEventRef, onMentionPressRef: OnMentionPressEventRef, onImagePressRef: OnImagePressEventRef): void;
export {};
