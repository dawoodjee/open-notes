import { toPlainText } from './plainTextBody';

/**
 * Is this change event an EDIT, or just the editor showing what it was given?
 *
 * WHY THE QUESTION EXISTS. The editor's web build fires a change event the
 * moment it mounts, carrying the note as IT serialises it -- and again when
 * content is set programmatically. A note last written on a phone, or imported,
 * serialises differently, so treating every change as typing rewrote each note
 * merely by opening it: "last edited" moved, and on a synced account the
 * rewrite uploaded to every other device. Nobody had touched anything.
 *
 * THE RULE. A change is an edit only once a person has done something -- a key,
 * an input event, a paste, a click in the editor, a toolbar button. Everything
 * before that is a rendition.
 *
 * FAIL-SAFE DIRECTION, and the reason this is a tested function rather than an
 * inline `&&`: the gate may only ever withhold a save when it is ARMED, meaning
 * the platform can observe interaction and the listeners are really attached.
 * Unarmed -- native, or a web mount where the element was not there -- every
 * change is an edit, exactly as before. Getting this backwards would not bump a
 * timestamp; it would silently discard what someone typed.
 */
export function isEdit({ armed, userActed }: { armed: boolean; userActed: boolean }): boolean {
  if (!armed) return true;
  return userActed;
}

/**
 * The DOM events that mean a person acted inside the editor. `beforeinput`
 * covers typing, dictation, spellcheck and IME; `keydown` covers the keys the
 * editor handles itself (Enter, Backspace, shortcuts) without an input event;
 * `pointerdown` covers ticking a checklist box.
 */
export const INTERACTION_EVENTS = [
  'keydown',
  'beforeinput',
  'paste',
  'cut',
  'drop',
  'compositionstart',
  'pointerdown',
] as const;

/**
 * How long after the app pushes another device's version into the editor its
 * change events count as the editor DISPLAYING that version, not as typing.
 *
 * WHY NATIVE NEEDS THIS. `isEdit` is unarmed on native, so every change event
 * there is an edit -- including the ones the editor fires when `applyRemote`
 * calls `setValue`. That saved each remote edit straight back as if this
 * device had made it, and the upload merge (lib/powersync/mergeBody.ts) then
 * replayed the other device's changes on top of a server copy that already
 * held them. Two devices with one note open fed each other spliced HTML --
 * `<</literifgh</p>` -- and every echo reloaded the other editor mid-typing,
 * jumping the caret to the end (Stage 20, iOS + Android, logged both sides).
 *
 * A window, not "the next event": iOS fires two change events per setValue
 * (a flattened intermediate, then the document), and a count would be wrong
 * the day that changes. 600 ms is generous for those -- they arrive within a
 * frame or two -- and short against the 1.5 s of idle a remote apply already
 * waits for. A key press closes it early, so typing is never withheld.
 */
export const RENDITION_WINDOW_MS = 600;

/** Is this change event the editor displaying an applied remote version? */
export function isRemoteRendition({
  now,
  renditionUntil,
  sameText,
}: {
  now: number;
  renditionUntil: number;
  /** `sameWords(emitted, handed)`: a redraw never changes the words. */
  sameText: boolean;
}): boolean {
  return now < renditionUntil && sameText;
}

/**
 * Do two bodies say the same thing, ignoring how they are marked up?
 *
 * THE TEST FOR "REDRAW, NOT TYPING". Android's on-screen keyboard reports no
 * key press when it inserts text (measured on the emulator: Gboard text, no
 * onKeyPress; Gboard's backspace and adb key events, yes). So a key press can't
 * tell typing from the editor redrawing what it was handed -- typing inside the
 * window was adopted and never saved. A redraw changes markup, not words, so
 * the words decide. Decisions Log, 2026-12-05: a redraw is judged by its text.
 *
 * Whitespace is compared STRICTLY, except that a non-breaking space (however
 * written: `&nbsp;`, `&#160;`, `&#xA0;`, the character) is a space -- that is
 * where the platforms differ; formatting newlines between blocks are already
 * dropped by toPlainText. Strict on purpose: comparing loosely let a typed
 * space pass as a redraw, and a remote edit applied next erased it before
 * anything saved it (tests/syncSim.test.ts, 5,000 orderings). The price: a
 * redraw that changes other whitespace is saved as an edit.
 */
export function sameWords(a: string, b: string): boolean {
  return wordsOf(a) === wordsOf(b);
}

/**
 * The text `sameWords` compares: every character reference decoded. Android's
 * editor writes some characters as numeric references and iPhone's writes the
 * characters themselves -- measured: `&#128512;` vs 😀, `&#160;` vs a
 * non-breaking space. Decoding only some of them made every redraw of the
 * other phone's edit look like typing, and both phones re-saved each other's
 * versions back and forth (two-phone run, 2026-12-05).
 */
export function wordsOf(html: string): string {
  const fromCode = (m: string, code: number) =>
    Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
  return toPlainText(html)
    .replace(/&#(\d+);/g, (m, n) => fromCode(m, Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => fromCode(m, parseInt(n, 16)))
    .replace(/&apos;/g, "'")
    .replace(/\u00a0/g, ' ');
}

/**
 * Is this incoming body an open editor's own save coming back, to be ignored?
 *
 * TEXT ALONE IS NOT ENOUGH. The editor's ledger of everything it has produced
 * or shown catches its own saves however stale and in whatever order they
 * return -- but another device reverting the note (an undo) also arrives as
 * text the editor has seen, and was ignored: the two phones then disagreed
 * until the next edit (Decisions Log, 2026-12-08). So the WRITE must be ours
 * too: written by this device (`writtenHere`), or one this editor already
 * handled (`seenRevs`). The text test stays because a write of ours can still
 * be news to the editor -- the merge write-back carries the other device's
 * words, and its text is new.
 *
 * `rev` is null for a body that isn't encrypted: no write identity, so the
 * text-only rule it had before.
 */
export function isOwnEcho(
  incoming: { text: string; rev: string | null | undefined },
  ledger: { has(text: string): boolean },
  seenRevs: { has(rev: string): boolean },
  writtenHere: (rev: string) => boolean
): boolean {
  if (!ledger.has(incoming.text)) return false;
  const rev = incoming.rev;
  if (rev === null || rev === undefined) return true;
  return seenRevs.has(rev) || writtenHere(rev);
}

/**
 * Is `a` the same document as `b`, only with some characters written
 * differently?
 *
 * WHY. Android's editor re-emits the whole note when Gboard's spelling popup
 * opens on a tapped word (measured 2026-12-08): no typing, long after any
 * window, in Android's spelling -- `&#128512;` for 😀, `&#160;` for `&nbsp;`.
 * Saving it uploaded the note, moved "last edited", and made the other phone
 * redraw it, for no change. Decisions Log, 2026-12-08.
 *
 * Only character references that cannot be markup are decoded: never one that
 * makes `<`, `>`, `&`, `"` or `'`, so text reading `&lt;b&gt;` never equals a
 * real `<b>`. Everything else -- a tag, an attribute such as a ticked
 * checkbox, a space -- is compared exactly and counts as a change.
 */
export function sameDocument(a: string, b: string | undefined): boolean {
  if (b === undefined) return false;
  return canonicalHtml(a) === canonicalHtml(b);
}

const MARKUP_CODES = new Set([0x22, 0x26, 0x27, 0x3c, 0x3e]);

function canonicalHtml(html: string): string {
  const fromCode = (m: string, code: number) =>
    Number.isInteger(code) && code > 0 && code <= 0x10ffff && !MARKUP_CODES.has(code)
      ? String.fromCodePoint(code)
      : m;
  return html
    .replace(/&#(\d+);/g, (m, n) => fromCode(m, Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => fromCode(m, parseInt(n, 16)))
    .replace(/&nbsp;/g, '\u00a0');
}

/**
 * Is this change event Android rendering the note it was just opened with?
 *
 * Android's editor emits the note once as it mounts, in ITS serialisation. For
 * a note last written on iPhone (or web) that differs from what is stored, so
 * saving it rewrote the note -- new "last edited" time, an upload, and the
 * other device then re-rendered it -- merely by opening it. Measured: an
 * iPhone-written "Undo test" moved from 11:03 to 11:04 on an untouched Android
 * open. iOS emits nothing at mount, so this never matches there.
 *
 * Only the FIRST event, only before a key press, and only if its words are
 * the ones the editor was handed (`sameWords`) -- the key press alone is not
 * enough, because Android's on-screen keyboard does not report one when it
 * inserts text.
 *
 * NO TIME LIMIT. It had one (1 s) while a key press was the only guard; on a
 * cold start Android emitted 4,084 ms after opening (measured), so the note
 * was saved. With the words compared, a first event that changes nothing the
 * person can read loses nothing by not being saved, however late it comes.
 */
export function isOpeningRendition({
  personActed,
  eventsSoFar,
  sameText,
}: {
  personActed: boolean;
  eventsSoFar: number;
  /** `sameWords(emitted, handed)`. */
  sameText: boolean;
}): boolean {
  return !personActed && eventsSoFar === 0 && sameText;
}
