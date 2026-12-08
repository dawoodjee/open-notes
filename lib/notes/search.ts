import { noteToPlainText } from '@/types/note';

/**
 * Does a note's VISIBLE text contain the search? Not its stored HTML: matching
 * the raw body found tag names and character codes -- "p", "strong", "li",
 * "amp" matched notes that say none of them (2026-12-08). The text is what a
 * reader sees: tags stripped, entities decoded (noteToPlainText), so "Eggs &
 * bread" is found by "&" and not by "amp".
 *
 * The stored title is not consulted: it is derived from the first line, which
 * the body's text already contains, and titles saved before 2026-12-08 still
 * hold "&amp;" until their note is next saved.
 *
 * Case-insensitive; the query is trimmed, matching when the list decides it
 * is searching at all.
 */
export function matchesSearch(body: string, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return searchTextOf(body).includes(needle);
}

/**
 * Plain text per body, kept between keystrokes: search re-filters every note
 * on each character typed, and stripping HTML is the expensive part. Keyed by
 * the body itself, so an edited note simply misses and is recomputed. Bounded
 * so a long session of edits can't grow it without limit.
 */
const MAX_CACHED = 2000;
const cache = new Map<string, string>();

function searchTextOf(body: string): string {
  const hit = cache.get(body);
  if (hit !== undefined) return hit;
  const text = noteToPlainText(body).toLowerCase();
  cache.set(body, text);
  if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value as string);
  return text;
}
