import type { SanitizationConfig } from '../../types';
export declare function sanitizeHtml(html: string, config?: SanitizationConfig): string;
export declare function sanitizeMentionAttributes(attributes?: Record<string, string>): Record<string, string>;
export declare function checkMentionAttributes(attributes?: Record<string, string>): void;
