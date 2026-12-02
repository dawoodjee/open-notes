import { sanitizeHtml } from '../sanitization/htmlSanitizer';
import type { SanitizationConfig } from '../../types';
import {
  checkboxHtmlForTiptap,
  checkboxHtmlFromTiptap,
} from './checkboxHtmlNormalizer';
import { normalizeColorToHex } from './colorNormalizer';
import { normalizeHtml, trimNestedListWhitespace } from './htmlNormalizer';

export function prepareHtmlForTiptap(
  html: string,
  useHtmlNormalizer: boolean | undefined,
  sanitizationConfig?: SanitizationConfig
): string {
  html = sanitizeHtml(html, sanitizationConfig);
  if (useHtmlNormalizer) {
    html = normalizeHtml(html);
  }
  html = trimNestedListWhitespace(html);
  html = checkboxHtmlForTiptap(html);
  html = html.replace(/<br\s*\/?>/gi, '<p></p>');
  return html;
}

export function normalizeHtmlFromTiptap(
  html: string,
  getSanitizationConfig: () => SanitizationConfig | undefined
): string {
  const sanitizationConfig = getSanitizationConfig();
  html = sanitizeHtml(html, sanitizationConfig);
  html = checkboxHtmlFromTiptap(html);

  // Strip <p> wrappers inside <li> elements.
  // TipTap renders <li><p>text</p></li> but native expects <li>text</li>.
  // An item is one paragraph optionally followed by one nested list
  // (listNesting.ts), so its <p> is always the li's first child. The text is
  // matched as "anything but </p>" -- a plain lazy (.*?) can run on through
  // `</p></li><li><p>` into the NEXT item and merge two items into one.
  // Nested first -- <li><p>a</p><ul>…</ul></li> becomes <li>a<ul>…</ul></li>:
  html = html.replace(
    /<li([^>]*)>\s*<p[^>]*>((?:(?!<\/p>).)*)<\/p>\s*(?=<(?:ul|ol)[\s>])/gs,
    '<li$1>$2'
  );
  html = html.replace(
    /<li([^>]*)>\s*<p[^>]*>((?:(?!<\/p>).)*)<\/p>\s*<\/li>/gs,
    '<li$1>$2</li>'
  );

  // Convert remaining empty <p></p> to <br> (outside of lists)
  html = html.replace(/<p><\/p>/g, '<br>');

  // Convert <img> tags to self-closing tags
  html = html.replace(/<img\b([^>]*)>/gi, (_, attrs: string) => {
    if (attrs.trimEnd().endsWith('/')) {
      return `<img${attrs}>`;
    }
    return `<img${attrs}/>`;
  });

  // Find all style="..." attributes in the HTML
  html = html.replace(/style="([^"]*)"/gi, (_, styleString: string) => {
    let updatedStyle = styleString;

    // Convert color: <value> to hex
    updatedStyle = updatedStyle.replace(
      /(?:^|;)\s*color\s*:\s*([^;]+)/gi,
      (match, colorValue) => {
        const hex = normalizeColorToHex(colorValue);
        return hex ? match.replace(colorValue, hex) : match;
      }
    );

    // Convert background-color: <value> to hex
    updatedStyle = updatedStyle.replace(
      /(?:^|;)\s*background-color\s*:\s*([^;]+)/gi,
      (match, bgColorValue) => {
        const hex = normalizeColorToHex(bgColorValue);
        return hex ? match.replace(bgColorValue, hex) : match;
      }
    );

    return `style="${updatedStyle}"`;
  });

  return `<html>${html}</html>`;
}
