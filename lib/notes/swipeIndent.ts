/**
 * Swipe to indent: a quick sideways swipe on a list item nests it (right) or
 * un-nests it (left) -- the item UNDER THE FINGER, as in Apple Notes, not the
 * one with the caret (Adam, 2026-12-10).
 *
 * WHERE IT IS RECOGNISED. On iOS and Android, inside the editor's native view
 * (`listSwipeNesting`, vendored patch 0008). A gesture handler above the
 * editor cannot work on Android: the text field claims every touch on it,
 * which cancels any gesture higher up before it recognises anything --
 * measured on the emulator, the fling began and was cancelled at once. On web
 * the editor is plain DOM, so RichEditor's gesture handler does it, as a
 * fling: a pan would also claim the slow drag that extends a selection.
 */

/** Room at the left edge left to the system: the iOS back swipe and Android's
 *  back gesture both start there. Used as a negative left hitSlop. */
export const EDGE_RESERVED = 24;

/**
 * Whether the gesture is offered at all.
 *
 * Native: always. Web: only where the main pointer is a finger. On a desktop a
 * fast mouse drag that selects text would read as a fling and nest the line
 * under it; desktop has Tab and Shift-Tab for this already.
 */
export function swipeIndentEnabled(os: string, coarsePointer: boolean): boolean {
  if (os === 'ios' || os === 'android') return true;
  return coarsePointer;
}

/** True where the device's main pointer is a finger. False outside a browser. */
export function hasCoarsePointer(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(pointer: coarse)').matches
    : false;
}
