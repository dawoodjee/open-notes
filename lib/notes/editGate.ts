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
}: {
  now: number;
  renditionUntil: number;
}): boolean {
  return now < renditionUntil;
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
 * Only the FIRST event, only inside the opening window, and only before a key
 * press. Bounded on purpose: Android's soft keyboard does not reliably report
 * key presses, so if this ever caught real typing, the next change event
 * (which carries the whole document) saves it anyway.
 */
export const OPENING_RENDITION_MS = 1000;

export function isOpeningRendition({
  now,
  openedAt,
  personActed,
  eventsSoFar,
}: {
  now: number;
  openedAt: number;
  personActed: boolean;
  eventsSoFar: number;
}): boolean {
  return !personActed && eventsSoFar === 0 && now - openedAt < OPENING_RENDITION_MS;
}
