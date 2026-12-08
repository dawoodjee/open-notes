// =============================================================================
// TYPESCRIPT INTERFACES & TYPES
// =============================================================================

export interface Note {
  id: string;              // UUID — parsed as Postgres uuid on sync
  userId: string | null;   // null = local-only, not yet claimed by an account
  body: string;
  title: string;           // Derived from 1st line of body
  createdAt: string;       // ISO string — matches Postgres timestamptz later
  updatedAt: string;       // ISO string — matches Postgres timestamptz later

  // Trash / Soft Delete.
  isTrashed: boolean;

  // When it was trashed; null exactly when isTrashed is false.
  //
  // Stage 4 deliberately did NOT have this, on the grounds that two fields
  // describing one fact can contradict each other. Stage 10 added it because
  // the 30-day auto-purge needs an AGE, and updatedAt is not one -- it moves
  // whenever an inbound merge rewrites the row, which would restart the clock
  // on a note deleted weeks ago. The original objection is answered rather
  // than dropped: a check constraint server-side makes both illegal
  // combinations unrepresentable, and trashNoteInDB/restoreNoteInDB write the
  // pair in a single statement so they cannot drift.
  trashedAt: string | null;

  // Which folder the note is filed in. null = unfiled, shown in All Notes.
  // A real state, not a missing one -- notes predating folders, and notes
  // whose folder was deleted, both legitimately have none.
  folderId: string | null;

  // Per-note opt-out of the API access gate. This app reads, edits and syncs
  // the note exactly as before either way -- the flag governs only what
  // lib/plaintext/ will hand to an outside caller, content and metadata alike.
  isHiddenFromApi: boolean;

  // Pinned to the top of the list, in its own section above the first date
  // group. Structure, not content, so it is plaintext and syncs -- pinning is
  // a statement about the note, not about the device you pinned it on.
  isPinned: boolean;

  // True when the stored ciphertext could not be decrypted with the current
  // data key -- a locked vault, or content written under a different key.
  // Distinguishes "this note is empty" from "this note is unreadable right
  // now", which matters because the first is safe to overwrite and the second
  // very much is not.
  decryptFailed?: boolean;

  // Which WRITE produced this body: the nonce of its encryption, unique per
  // write (lib/crypto/envelope.ts). Not stored -- read off the stored value.
  // Lets an open editor tell its own save coming back from another device's
  // write of the same text (a revert). Null for a body that isn't encrypted.
  bodyRev?: string | null;
}

export interface NotesState {
  notes: Note[];
  selectedNoteId: string | null;
  searchQuery: string;

  // No loading flag here on purpose. There used to be one, dispatched by
  // nobody and read by nobody. Whether the app is still settling on what to
  // show at launch is NotesLayout's `launchSettled`, because it depends on
  // more than this state -- see the comment there.

  // Whether the "open something on launch" rule has already had its turn.
  // Without this the rule re-fires on every watch tick, so going back to the
  // list instantly re-opens a note and the list is unreachable. See the
  // reducer.
  hasAutoSelected: boolean;
}

export type NotesAction =
  | { type: 'SET_NOTES'; payload: { notes: Note[] } }
  | { type: 'SELECT_NOTE'; payload: { id: string | null } }
  | { type: 'SET_SEARCH_QUERY'; payload: { query: string } };

// =============================================================================
// HELPER FUNCTIONS
// =============================================================================
/**
 * Strip a note's HTML down to the non-empty lines a reader would actually see.
 *
 * Shared by parseNoteContent and isBlankNote so the two can never disagree
 * about what "empty" means -- which matters a lot more than it sounds, since
 * one of them is used to decide whether a note may be deleted.
 */
function toVisibleLines(body: string): string[] {
  return body
    .replace(/&nbsp;/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<\/h[1-6]>/gi, '\n')
    // List items, so bullets are separate lines rather than one run of text.
    // Today they usually separate anyway -- TenTap emits <li><p>...</p></li>
    // and the inner </p> above does the work -- but that is luck, not design:
    // a list item without an inner paragraph concatenates with the next one
    // and no space at all ("MilkEggsBread"). Harmless where it already works
    // (two newlines collapse and the blank line is filtered below).
    .replace(/<\/li>/gi, '\n')
    // A nested list starts a new line: native stores <li>Fruit<ul><li>Apples…,
    // which would otherwise read "FruitApples". Unconditional because the
    // blank line it adds before a top-level list is filtered below.
    .replace(/<(ul|ol)(?=[\s>])/gi, '\n<$1')
    .replace(/<[^>]+>/g, '')
    .trim()
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/**
 * Does this note contain nothing a person would call content?
 *
 * Not `body === ''`. An "empty" note in a rich-text editor is almost never an
 * empty string: TenTap seeds every document with `<h1></h1>` (see
 * formatInitialContent), typing and deleting leaves `<p></p>`, and both look
 * blank on screen. Comparing raw HTML would treat all of those as content.
 *
 * Anything that decides to DELETE a note must ALSO check `decryptFailed`
 * separately -- an unreadable note reads as empty here, and it is not.
 */
export function isBlankNote(body: string): boolean {
  return toVisibleLines(body).length === 0;
}

/**
 * A note's body as plain text, for handing to something outside the app.
 *
 * Reuses toVisibleLines rather than stripping tags again, so what gets shared
 * is the same reading of the note the list already shows -- one source of
 * truth for "what does this note actually say". Lines are rejoined with a
 * blank line between them because the shared text lands in Messages, Mail or
 * another notes app, where paragraph breaks are the only structure that
 * survives; single newlines get reflowed away by some of them.
 *
 * Entities ARE decoded: "Eggs &amp; bread" arriving literally in somebody's
 * Messages thread is the app's mistake, not theirs. toVisibleLines itself
 * leaves them alone because isBlankNote reads it, and that decides deletion.
 */
const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  '#39': "'",
  nbsp: ' ',
};

function decodeEntities(text: string): string {
  return text.replace(/&(#?\w+);/g, (whole, name: string) => {
    const named = ENTITIES[name.toLowerCase()];
    if (named !== undefined) return named;

    const numeric = /^#(\d+)$/.exec(name) ?? /^#x([0-9a-f]+)$/i.exec(name);
    if (numeric) {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(numeric[1], 16) : Number(numeric[1]);
      // fromCodePoint throws above U+10FFFF -- one bad entity must not crash the list.
      if (code > 0 && code <= 0x10ffff) return String.fromCodePoint(code);
    }

    // Unknown entity: leave it exactly as written rather than guessing. A
    // stray "&foo;" in the text is someone's literal typing far more often
    // than it is markup.
    return whole;
  });
}

export function noteToPlainText(body: string): string {
  return decodeEntities(toVisibleLines(body).join('\n\n'));
}

/**
 * Where the first sentence of a line ends, or -1.
 *
 * Returns the index the NEXT sentence starts at, so callers can slice.
 *
 * This replaces `indexOf('.')`, which is wrong in a way that only shows up on
 * real notes: it splits inside "v1.2", "e.g.", "Dr." and every URL, so the
 * preview would begin mid-abbreviation. It also missed "?" and "!" entirely,
 * so a note that opened with a question never got a preview at all.
 *
 * The rule that does the work is requiring WHITESPACE after the terminator --
 * that alone rules out decimals and domain names, because nobody writes
 * "v1. 2". The abbreviation list handles what survives that: a single capital
 * ("J. Smith") and a short closed set of honorifics and Latin tags. Kept
 * short on purpose. This is a preview line, not a parser; the cost of missing
 * a case is a slightly odd second line, so an exhaustive list would be effort
 * spent where nothing is riding on it.
 */
const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st',
  'eg', 'ie', 'etc', 'vs', 'approx', 'no', 'fig', 'al',
]);

function findSentenceEnd(line: string): number {
  const terminator = /[.?!]+\s+/g;
  let match: RegExpExecArray | null;

  while ((match = terminator.exec(line)) !== null) {
    const end = match.index + match[0].length;
    // Nothing after it -- not a boundary, just trailing punctuation.
    if (end >= line.length) return -1;

    // The word before the terminator, which does NOT include it -- the slice
    // stops at match.index. So "Email J. Smith" gives "J", and "for Q3." gives
    // "Q3".
    const word = line.slice(0, match.index).split(/[\s(]+/).pop() ?? '';

    // "J. Smith" -- a lone capital is an initial, not the end of a thought.
    // Anchored on the WHOLE word rather than "contains a capital": "Q3" also
    // reduces to one letter once digits are stripped, and treating that as an
    // initial swallowed the boundary in "...for Q3. We discussed...".
    if (/^[A-Z]$/.test(word)) continue;
    if (ABBREVIATIONS.has(word.replace(/[^A-Za-z]/g, '').toLowerCase())) continue;

    return end;
  }

  return -1;
}

export function parseNoteContent(body: string, titleLimit: number = 120) {
  // Decoded up front: the title and preview are PLAIN TEXT, and HTML's
  // "&amp;" is how the editor writes "&", not what the person typed. The
  // title is stored too, so this changes what is saved -- deliberately: export
  // filenames, the apps API and search all want the real characters
  // (Decisions Log, 2026-12-08; stored titles correct themselves on each
  // note's next save). A line that decodes to nothing ("&#160;") is skipped,
  // so it never becomes the title. Safe: nothing here is ever parsed as HTML.
  const paragraphs = toVisibleLines(body)
    .map((line) => decodeEntities(line).trim())
    .filter(Boolean);

  // --- Rule 1: Body is empty ---
  if (paragraphs.length === 0) {
    return {
      title: 'New Note',
      preview: 'No additional text',
    };
  }

  const firstLine = paragraphs[0];

  // --- Title Logic ---
  // Takes first line until truncation point
  const title =
    firstLine.length > titleLimit
      ? firstLine.substring(0, titleLimit) + '...'
      : firstLine;

  let preview = '';

  // --- Preview Logic ---
  //
  // One unit of text, never a concatenation. The rule is "whatever comes
  // immediately after the title", tried in three widths: the next paragraph,
  // else the next sentence of this one, else the part after the next comma.
  if (paragraphs.length > 1) {
    // The SECOND paragraph alone -- not slice(1).join(' '). Joining every
    // remaining paragraph is what turned a bulleted note into one run-on
    // strip ("Milk Eggs Bread Coffee beans") that kept going until the line
    // ran out of room. The row shows one clamped line either way, so the join
    // never bought more information, only a worse-looking version of it.
    // (Lines are already decoded, and empty ones dropped -- see the top.)
    preview = paragraphs[1];
  } else {
    // Only one paragraph, so the preview has to come out of the title's own
    // line -- "the rest of the title", in effect.
    const sentenceEnd = findSentenceEnd(firstLine);
    const commaIndex = firstLine.indexOf(',');

    // 1. After the first sentence.
    if (sentenceEnd !== -1) {
      preview = firstLine.slice(sentenceEnd).trim();
    }

    // 2. Else after the first comma.
    if (!preview && commaIndex !== -1 && commaIndex < firstLine.length - 1) {
      preview = firstLine.slice(commaIndex + 1).trim();
    }

    // 3. Else whatever spilled past the title's truncation point.
    if (!preview && firstLine.length > titleLimit) {
      preview = firstLine.slice(titleLimit).trim();
    }
  }

  preview = preview.trim();

  return {
    title,
    preview: preview || 'No additional text',
  };
}

export function formatNoteDate(date: Date, now: Date = new Date()): string {
  // `now` is injectable for the same reason lib/notes/grouping.ts injects it:
  // every branch below is a CALENDAR BOUNDARY, and a function that reads the
  // clock itself can only be tested by waiting until midnight. Defaulted, so
  // no caller changes.

  // Normalize both dates to midnight (00:00:00) to accurately compare calendar days
  const targetDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const nowDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const diffTime = nowDate.getTime() - targetDate.getTime();
  const diffDays = diffTime / (1000 * 60 * 60 * 24);

  // 1. If it's today -> Show just the time, 24-hour, as "HH:MM" (e.g. "16:32")
  //
  // Formatted by hand rather than through toLocaleTimeString, which is the
  // less obvious of the two options and the reason is worth keeping: the
  // locale formatter decides the clock from the DEVICE's region, so a
  // 12-hour locale would put "PM" back regardless of what is asked for here.
  // Passing hour12: false gets close but is not the same thing -- under the
  // h24 cycle some locales render midnight as "24:05" rather than "00:05".
  // padStart has neither problem and produces exactly two digits, always.
  if (diffDays === 0) {
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${hours}:${minutes}`;
  }

  // 2. If it's yesterday -> Show "Yesterday"
  if (diffDays === 1) {
    return 'Yesterday';
  }

  // 3. Within the last week -> the weekday name ("Monday").
  //
  // Added in Stage 11 to match the reference, and it is not just decoration:
  // the list now groups rows under a "Previous 7 Days" header, and repeating
  // "15 Aug" on every row under it says nothing the header hasn't. A weekday
  // is the one label that adds information at that range -- people remember
  // "Monday", not the date.
  if (diffDays < 7) {
    return date.toLocaleDateString([], { weekday: 'long' });
  }

  // 4. If it's older -> Show short date format (e.g., "Oct 15" or "15 Oct" depending on locale)
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}
