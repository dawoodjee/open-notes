import { type Editor } from '@tiptap/react';
import type { OnChangeHtmlEvent, SanitizationConfig } from '../../types';
import type { NativeSyntheticEvent } from 'react-native';
export declare const useOnChangeHtml: (editor: Editor, getSanitizationConfig: () => SanitizationConfig | undefined, onChangeHtml?: (e: NativeSyntheticEvent<OnChangeHtmlEvent>) => void) => void;
