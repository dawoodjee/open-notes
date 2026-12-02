import type { ReturnKeyTypeOptions } from 'react-native';
export type EnterKeyHint = 'enter' | 'done' | 'go' | 'next' | 'previous' | 'search' | 'send';
export declare function returnKeyTypeToEnterKeyHint(returnKeyType: ReturnKeyTypeOptions | undefined): EnterKeyHint;
