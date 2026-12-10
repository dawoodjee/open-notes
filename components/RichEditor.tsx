import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform, View } from 'react-native';
import {
  EnrichedTextInput,
  type EnrichedTextInputInstance,
  type OnChangeStateEvent,
} from 'react-native-enriched-html';

import { Box } from '@/components/ui/box';

import { useTheme } from '@/contexts/ThemeContext';
import { toEnrichedHtml } from '@/lib/notes/htmlMigrate';
import {
  INTERACTION_EVENTS,
  RENDITION_WINDOW_MS,
  isEdit,
  isOpeningRendition,
  isOwnEcho,
  isRemoteRendition,
  sameDocument,
  sameWords,
} from '@/lib/notes/editGate';
import { wasWrittenHere } from '@/lib/notes/writtenHere';
import { FormatBar } from './FormatBar';
import { TextStylePanel } from './TextStylePanel';
import { PadStylePanel } from './PadStylePanel';
import { BLOCK_STYLES, paragraphStyleToggles } from '@/lib/notes/paragraphStyle';
import { LIST_SHORTCUTS, needsTitle } from '@/lib/notes/editingRules';
import {
  adoptRendition,
  canRedo,
  canUndo,
  markBoundary,
  recordEdit,
  recordSelection,
  redo as redoStep,
  resetTo,
  resumeOrReset,
  undo as undoStep,
  type Snapshot,
  type UndoHistory,
} from '@/lib/notes/undoHistory';
import { getStoredHistory, storeHistory } from '@/lib/notes/undoStore';
import { mapCaretThroughEdit } from '@/lib/notes/caretMap';
import Animated, { useAnimatedKeyboard, useAnimatedStyle } from 'react-native-reanimated';
import { Directions, Gesture, GestureDetector } from 'react-native-gesture-handler';
import { EDGE_RESERVED, hasCoarsePointer, swipeIndentEnabled } from '@/lib/notes/swipeIndent';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  DEFAULT_HUE,
  highlightStyle,
  highlighterAction,
  hueOf,
  type HueKey,
} from '@/lib/notes/colourPalette';
import { useKeyboardShown } from '@/hooks/useKeyboardShown';
import type { ToolKey } from '@/lib/notes/toolbarContext';
import { logIssue } from '@/lib/errors/issueLog';

/**
 * The note editor. Native, no WebView.
 *
 * ONE FILE FOR BOTH PLATFORMS. There used to be three: a TenTap `.native`, a
 * Tiptap `.web`, and a `.tsx` that Metro never resolved because the other two
 * always won -- dead code that still had to be maintained. The replacement
 * library ships its own web implementation, so the platform split has nothing
 * left to do. Web itself is still blocked on the Stage 13 boot failure; this
 * does not fix that and does not pretend to.
 *
 * Replaced @10play/tentap-editor, which was a ProseMirror instance inside a
 * WebView -- slow to start, slow to type in, and a bridge between two
 * JavaScript worlds for every keystroke. This is
 * `react-native-enriched-html`'s `EnrichedTextInput`, which is a real
 * UITextView/EditText underneath.
 *
 * WHAT CARRIED OVER UNCHANGED, and matters more than the editor swap: the echo
 * ledger and the remote-edit hold below. Those solve a sync problem, not an
 * editor problem -- two devices editing one note used to trade the document
 * back and forth forever -- and they are reproduced here exactly, with only the
 * two lines that actually touch the editor changed.
 *
 * STORED FORMAT. Bodies are the editor's own dialect, wrapped in
 * `<html>…</html>`. `toEnrichedHtml` migrates a legacy TenTap body on the way
 * in and is idempotent, so this runs on every open without the document
 * drifting. See lib/notes/htmlMigrate.ts for the two undocumented parser rules
 * it exists to satisfy.
 */

export interface RichEditorProps {
  initialContent?: string;
  /**
   * Which write produced `initialContent` (Note.bodyRev): lets the echo check
   * tell this editor's own save coming back from another device's write of
   * the same text. See isOwnEcho in lib/notes/editGate.ts.
   */
  contentRev?: string | null;
  onChange?: (html: string) => void;
  autoFocus?: boolean;
  initialScrollOffset?: number;
  /**
   * Space to leave clear at the top of the document.
   *
   * The phone's nav bar FLOATS over the note, so the first line has to start
   * below it or the title is hidden behind the controls before you have typed
   * a character. Content then scrolls UNDER the bar, which is the behaviour the
   * reference shows -- same rule as the desktop bar's own inset.
   */
  contentInsetTop?: number;
  onScrollOffsetChange?: (offset: number) => void;
  /**
   * The document as PLAIN TEXT, whenever it changes.
   *
   * Find searches this rather than the HTML, because it is the string the user
   * can see and — importantly — the one `setSelection` counts in. Searching the
   * HTML would count tags as characters and put every highlight in the wrong
   * place.
   */
  onPlainTextChange?: (text: string) => void;
  /** Hide the formatting bar. The find bar wants the same slot, and while it is
   *  open it wins -- see NoteEditorPane. */
  suppressFormatBar?: boolean;
  /**
   * Desktop only: whether the top bar's `Aa` popover is open.
   *
   * The BAR owns this boolean because the bar owns the button; the editor owns
   * everything the panel actually renders. See TextStylePanel for why the split
   * falls there.
   */
  textStyleOpen?: boolean;
  onCloseTextStyle?: () => void;
  /** Distance from the top of this pane to the underside of a floating bar,
   *  so the panel hangs from it rather than from the window edge. */
  textStyleTop?: number;
  /** Which shape of `Aa` panel this platform's chrome wants. */
  stylePanel?: 'desktop' | 'pad';
  /** Whether Undo and Redo have anything to do, whenever that changes. */
  onHistoryChange?: (state: { canUndo: boolean; canRedo: boolean }) => void;
  /**
   * The editor is now showing a stored version of the note (on opening, or
   * after another device's edit was applied): `raw` as stored, `rendition` as
   * this editor writes it. The save path merges against it so the editor's
   * typing never overwrites an edit that reached the database while it was
   * held back -- see lib/notes/editorWrite.ts.
   */
  onVersionAdopted?: (version: { raw: string; rendition: string }) => void;
  /** Which note this is: its undo history is kept per note until the app
   *  closes (lib/notes/undoStore.ts). */
  noteId?: string;
}

/**
 * How long the user must have stopped typing before a remote edit is allowed
 * to replace the document.
 *
 * Long enough to sit clear of the 200ms save debounce and ordinary pauses
 * between words, short enough that putting the phone down for a moment is all
 * it takes for the other device's text to appear.
 */
const REMOTE_APPLY_IDLE_MS = 1500;

/** How many of this editor's own document versions to remember. */
const MAX_ECHO_HISTORY = 50;

/** Debounce before a keystroke becomes a save. */
const CHANGE_DEBOUNCE_MS = 200;

/** How long after an undo the editor's change events are its rendering of the
 *  restored version, not new typing. Generous: a person cannot type that fast
 *  after tapping Undo, and a miss here would silently clear Redo. */
const RESTORE_ADOPT_MS = 400;

/** How long after opening a note its change events may still be the editor
 *  rendering it, if no one has touched it yet. See `openedAtRef`. */
const OPENING_ADOPT_MS = 1000;

const IS_WEB = Platform.OS === 'web';

function applySnapshot(editor: EnrichedTextInputInstance, snap: Snapshot) {
  editor.setValue(snap.html);
  editor.setSelection(snap.start, snap.end);
}

/**
 * Only the keys whose value is a {isActive} record. OnChangeStateEvent also
 * carries at least one plain string member, so `keyof` alone is not safe to
 * index with -- TypeScript is right to object.
 */
type ToggleState = { isActive: boolean; isConflicting: boolean; isBlocking: boolean };
type StyleKey = {
  [K in keyof OnChangeStateEvent]: OnChangeStateEvent[K] extends ToggleState ? K : never;
}[keyof OnChangeStateEvent];

function isActive(state: OnChangeStateEvent | null, key: StyleKey): boolean {
  const entry = state?.[key] as ToggleState | undefined;
  return entry?.isActive === true;
}

/**
 * ToolKey -> what the editor actually does for it.
 *
 * Only the supported keys appear. `lib/notes/toolbarContext.ts` owns which
 * keys EXIST and in what order; this owns what pressing one does, and a key
 * missing from here is a key the editor cannot perform -- which is the same
 * list `isSupported` reports, kept honest by the test that pins it.
 */
const RUN: Partial<Record<ToolKey, (r: EnrichedTextInputInstance) => void>> = {
  bold: (r) => r.toggleBold(),
  italic: (r) => r.toggleItalic(),
  underline: (r) => r.toggleUnderline(),
  strikethrough: (r) => r.toggleStrikeThrough(),
  heading: (r) => r.toggleH1(),
  heading2: (r) => r.toggleH2(),
  heading3: (r) => r.toggleH3(),
  // Body is the ABSENCE of a block style, so there is nothing to "turn on".
  // Running it turns OFF whichever block style is currently active -- the
  // library's toggles are their own inverse, so re-toggling the active one is
  // the whole implementation. Which one that is comes from the caller's state,
  // so this needs the caret's state and is handled in `runTool`, not here.
  bulletList: (r) => r.toggleUnorderedList(),
  // Apple's "Dashed List": its own list kind, stored as <ul data-type="dash">.
  dashedList: (r) => r.toggleDashedList(),
  numberedList: (r) => r.toggleOrderedList(),
  // `checked` is required, and false is the only sensible default: a fresh
  // checklist whose items arrive pre-ticked is a to-do list already done.
  checklist: (r) => r.toggleCheckboxList(false),
  blockquote: (r) => r.toggleBlockQuote(),
  code: (r) => r.toggleInlineCode(),
  codeBlock: (r) => r.toggleCodeBlock(),
  // Nested lists (Stage 20, the vendored editor -- vendor/react-native-enriched-html).
  indent: (r) => r.indentList(),
  outdent: (r) => r.outdentList(),
};

/**
 * The current highlight hue, remembered across notes for as long as the app
 * runs -- Apple's highlighter keeps the last hue you picked. Not persisted:
 * that would be a new setting, and a fresh launch on purple is harmless.
 */
let rememberedHue: HueKey = DEFAULT_HUE;

/** ToolKey -> the editor's own state key, for the selected/blocked flags. */
const STATE_KEY: Partial<Record<ToolKey, StyleKey>> = {
  bold: 'bold',
  italic: 'italic',
  underline: 'underline',
  strikethrough: 'strikeThrough',
  heading: 'h1',
  heading2: 'h2',
  heading3: 'h3',
  bulletList: 'unorderedList',
  dashedList: 'dashedList',
  numberedList: 'orderedList',
  checklist: 'checkboxList',
  blockquote: 'blockQuote',
  code: 'inlineCode',
  codeBlock: 'codeBlock',
  link: 'link',
  image: 'image',
};

/**
 * What a parent can ask the editor to do.
 *
 * Exactly one thing so far, and it exists because `Keyboard.dismiss()` does not
 * work here. That RN helper blurs the focused *RN* TextInput; this editor is a
 * real UITextView behind a Fabric component and never sees it, so the phone's
 * Done button was inert on iOS from the moment it shipped -- it rendered, it
 * pressed, and the keyboard stayed up. The library exposes `blur()` on its own
 * instance for precisely this, so the parent needs a way to reach it.
 */
/**
 * Whether the editor this platform got can apply formatting at all.
 *
 * A module constant rather than a prop or a handle method, because it is a
 * build-time fact: Metro resolves `RichEditor.web.tsx` on web, where the editor
 * is plain text and this is `false`. Chrome around the editor reads it to
 * decide whether its formatting controls are live or dimmed -- the same
 * standing rule that dims Table and Attach, applied to a whole editor.
 */
export const EDITOR_SUPPORTS_FORMATTING = true;

export interface RichEditorHandle {
  /** Removes focus and dismisses the software keyboard. */
  blur: () => void;
  /** Apply a formatting action. Used by the desktop bar, whose Checklist
   *  button sits outside this component. */
  run: (key: ToolKey) => void;
  /**
   * Select a range of the document, in the same plain-text offsets
   * `onPlainTextChange` reports.
   *
   * This is how Find highlights a match: there is no highlight API, but a
   * native selection already draws the right thing, scrolls it into view and
   * survives the keyboard moving. Reusing it is better than painting our own
   * overlay that would have to track the editor's layout.
   */
  selectRange: (start: number, end: number) => void;
  /** The document's current HTML, for Replace to rewrite. */
  getHtml: () => Promise<string>;
  /** Replace the whole document. Used by Replace, which rewrites text nodes in
   *  the HTML and hands the result back. */
  setHtml: (html: string) => void;
  /** Step back / forward through this session's edits. See lib/notes/undoHistory.ts. */
  undo: () => void;
  redo: () => void;
}

const RichEditor = forwardRef<RichEditorHandle, RichEditorProps>(function RichEditor(
  {
    initialContent = '',
    contentRev = null,
    onChange,
    autoFocus = false,
    contentInsetTop = 0,
    textStyleOpen = false,
    onCloseTextStyle,
    textStyleTop = 0,
    stylePanel = 'desktop',
    onPlainTextChange,
    suppressFormatBar = false,
    onHistoryChange,
    onVersionAdopted,
    noteId,
  },
  handle
) {
  const ref = useRef<EnrichedTextInputInstance>(null);

  /**
   * UNDO HISTORY (Stage 21 spike, route 2): whole-document snapshots.
   *
   * `restoringUntilRef` covers the change event(s) the editor emits after an
   * undo's `setValue`: that output is the restored version in the editor's
   * own serialisation, so it is adopted as current rather than recorded as a
   * new step -- recording it would wipe the redo stack on every undo.
   */
  // Reopening a note picks its history back up -- unless the note changed
  // while you were away, which counts as a remote edit and starts clean.
  const [openingHistory] = useState(() =>
    resumeOrReset(noteId ? getStoredHistory(noteId) : undefined, [
      initialContent,
      toEnrichedHtml(initialContent),
    ])
  );
  const historyRef = useRef<UndoHistory>(openingHistory);
  const restoringUntilRef = useRef(0);
  /**
   * THE OPENING WINDOW. Until a person does something, change events are the
   * editor rendering the note it was handed, not edits. Native has no armed
   * gate to say so (see editGate.ts), and Android emits the note once on
   * mount -- which the spike recorded as a phantom undo step that re-applied
   * the opening version.
   */
  const openedAtRef = useRef(Date.now());
  const personActedRef = useRef(false);
  /** Change events seen so far -- the opening rendition is only ever the first. */
  const changeEventsRef = useRef(0);
  const onHistoryChangeRef = useRef(onHistoryChange);
  onHistoryChangeRef.current = onHistoryChange;
  const noteIdRef = useRef(noteId);
  const lastHistoryFlagsRef = useRef('');
  /** Every history write goes through here: kept in the per-note store, and
   *  the buttons told when Undo/Redo availability changes. */
  const reportFlags = useCallback((flags: { canUndo: boolean; canRedo: boolean }) => {
    const key = `${flags.canUndo}|${flags.canRedo}`;
    if (key === lastHistoryFlagsRef.current) return;
    lastHistoryFlagsRef.current = key;
    onHistoryChangeRef.current?.(flags);
  }, []);
  const setHistory = useCallback(
    (next: UndoHistory) => {
      historyRef.current = next;
      // Web uses Tiptap's own history instead (Decisions Log, 2026-12-04):
      // the snapshot stack is phones only, so it neither stores nor reports.
      if (IS_WEB) return;
      if (noteIdRef.current) storeHistory(noteIdRef.current, next);
      reportFlags({ canUndo: canUndo(next), canRedo: canRedo(next) });
    },
    [reportFlags]
  );
  /** Web: Undo/Redo availability is Tiptap's, read after anything changes. */
  const reportWebFlags = useCallback(() => {
    if (!IS_WEB || !ref.current) return;
    reportFlags({ canUndo: ref.current.canUndo(), canRedo: ref.current.canRedo() });
  }, [reportFlags]);
  // A reopened note may already have something to undo: tell the buttons.
  useEffect(() => {
    setHistory(historyRef.current);
  }, [setHistory]);

  /**
   * Has a PERSON done anything since content was last set? See
   * lib/notes/editGate.ts for why the editor's change events cannot be trusted
   * to mean that on their own.
   *
   * `gateArmedRef` is the fail-safe: it is true only on web and only once the
   * listeners below are really attached. Until then -- and always on native --
   * every change is treated as an edit, exactly as before this existed.
   */
  const userActedRef = useRef(false);
  const gateArmedRef = useRef(false);
  /**
   * Until when change events are the editor DISPLAYING a version another
   * device wrote (set by `applyRemote`, closed early by a key press). The
   * native counterpart of the web gate -- see `isRemoteRendition`.
   */
  const renditionUntilRef = useRef(0);
  /**
   * The document this editor last sent to be saved or adopted as shown -- what
   * a re-emission is compared with (sameDocument). Starts as the note opened.
   */
  const lastHandledRef = useRef<string | null>(null);
  if (lastHandledRef.current === null) lastHandledRef.current = toEnrichedHtml(initialContent);
  const editorWrapRef = useRef<View>(null);

  // A LAYOUT effect, and it has to be. React runs a child's passive effects
  // before its parent's, and the library fires its mount-time change event from
  // one -- so a plain useEffect here would arm the gate just AFTER the very
  // event it exists to catch. Layout effects all run before any passive effect.
  useLayoutEffect(() => {
    if (Platform.OS !== 'web') return;
    // On web a View's ref IS its DOM element.
    const element = editorWrapRef.current as unknown as HTMLElement | null;
    if (!element || typeof element.addEventListener !== 'function') return;

    const markActed = () => {
      userActedRef.current = true;
    };
    // CAPTURE phase: this has to run before the editor turns the same key press
    // into a change event, or the first keystroke would be judged a rendition.
    for (const name of INTERACTION_EVENTS) element.addEventListener(name, markActed, true);
    gateArmedRef.current = true;
    return () => {
      gateArmedRef.current = false;
      for (const name of INTERACTION_EVENTS) element.removeEventListener(name, markActed, true);
    };
  }, []);

  useImperativeHandle(
    handle,
    () => ({
      blur: () => ref.current?.blur(),
      run: (key: ToolKey) => runToolRef.current(key),
      selectRange: (start: number, end: number) => {
        // Focus first: a selection set on an unfocused editor is not shown, so
        // Find would report "3 of 7" while the note looked untouched.
        ref.current?.focus();
        ref.current?.setSelection(start, end);
      },
      getHtml: async () => (await ref.current?.getHTML()) ?? '',
      setHtml: (html: string) => {
        // Find & Replace: the person asked for this, so what the editor emits
        // next is an edit. Its button is outside the editor element, where the
        // interaction listeners cannot see it.
        userActedRef.current = true;
        personActedRef.current = true;
        renditionUntilRef.current = 0;
        ref.current?.setValue(html);
      },
      undo: () => applyHistoryStepRef.current('undo'),
      redo: () => applyHistoryStepRef.current('redo'),
    }),
    []
  );

  /**
   * `run` is reached through a ref rather than closed over directly.
   *
   * `runTool` depends on `styleState` (Body needs it), so it is a NEW function
   * on every keystroke. Listing it in the handle's deps would rebuild the
   * handle just as often, and a parent holding `editorRef.current` would be
   * holding a stale object between renders. The ref is stable; what it points
   * at is current.
   */
  const runToolRef = useRef<(key: ToolKey) => void>(() => {});
  const { scheme } = useTheme();

  const migrated = useMemo(() => toEnrichedHtml(initialContent), [initialContent]);

  /**
   * The seed document, FROZEN AT MOUNT. Do not pass `migrated` here directly.
   *
   * ── WHY, AND IT IS A WEB-ONLY CRASH WITH A NATIVE-LOOKING CAUSE ───────────
   *
   * `defaultValue` reads like a default, and on native it behaves like one --
   * the native view takes it at mount and later changes are inert. The WEB
   * build is a tiptap editor created with
   * `useEditor({...}, [tiptapContent, extensions])`, so a change to this prop
   * DESTROYS AND RECREATES the whole editor.
   *
   * That turns every keystroke into a teardown. Typing saves, the save
   * round-trips through SQLite and the watch, `initialContent` comes back
   * changed, this prop changes, tiptap rebuilds -- and `ref.current` is left
   * pointing at a destroyed instance whose `commandManager` is null. The next
   * `setValue` from the echo ledger throws
   * `Cannot read properties of null (reading 'commands')` and takes the app
   * down. Observed on the first keystroke, every time.
   *
   * Freezing is not a workaround, it is what the prop already means. The parent
   * mounts this component with `key={selectedNote.id}` (see NoteEditorPane), so
   * a different note is a different mount and gets a fresh seed; within one
   * note, genuine remote edits arrive through `applyRemote` -> `setValue`,
   * which is the path built for exactly that and which does not tear anything
   * down.
   *
   * Native is unaffected: it ignored later changes to this prop anyway.
   */
  const seedRef = useRef(migrated);

  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);
  const onVersionAdoptedRef = useRef(onVersionAdopted);
  useEffect(() => {
    onVersionAdoptedRef.current = onVersionAdopted;
  }, [onVersionAdopted]);
  /** The stored body this editor was last handed (at mount, or by applyRemote). */
  const handedRawRef = useRef(initialContent);
  // The version shown at mount, reported immediately for the same reason
  // applyRemote reports its own (see there). Mount-only by design.
  useEffect(() => {
    onVersionAdoptedRef.current?.({ raw: handedRawRef.current, rendition: seedRef.current });
  }, []);

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * Every document version this editor has produced.
   *
   * WHY A LEDGER AND NOT "THE LAST ONE". A save round-trips through SQLite and
   * the watch, so our own text comes back to us. If that echo is mistaken for
   * a remote edit the editor resets its own document, which fires onChange,
   * which saves, which comes back -- and two versions trade places forever
   * until the app locks up. Anything we have said before is our echo, however
   * stale and in whatever order it returns.
   *
   * A Map, not a Set, because Maps keep insertion order and that makes
   * evicting the oldest a one-liner.
   */
  const echoesRef = useRef<Map<string, true>>(new Map([[initialContent, true], [migrated, true]]));

  const rememberEcho = useCallback((html: string) => {
    const ledger = echoesRef.current;
    // Delete-then-set moves an existing entry to the newest position, so a
    // version we keep re-emitting never ages out while it is still live.
    ledger.delete(html);
    ledger.set(html, true);
    if (ledger.size > MAX_ECHO_HISTORY) {
      ledger.delete(ledger.keys().next().value as string);
    }
  }, []);

  /**
   * The writes this editor has handled (shown at mount or applied), by rev.
   * With writtenHere, what makes an echo OURS: the ledger alone matches text,
   * and another device's revert is text we have seen (isOwnEcho).
   */
  const seenRevsRef = useRef<Set<string>>(new Set(contentRev ? [contentRev] : []));
  /** The rev of the live body, beside latestContentRef. */
  const latestRevRef = useRef(contentRev);
  latestRevRef.current = contentRev;
  const isEcho = useCallback(
    (text: string, rev: string | null | undefined) =>
      isOwnEcho({ text, rev }, echoesRef.current, seenRevsRef.current, wasWrittenHere),
    []
  );

  const lastTypedAtRef = useRef<number>(0);

  /**
   * Where the person's caret is, and the text it is counted in -- kept so a
   * remote edit can put the caret back. The library's `setValue` moves it to
   * the end of the note (and the view scrolls there), so without these an
   * edit from another device would throw the person's next keystroke to the
   * bottom of the note. See lib/notes/caretMap.ts.
   */
  const selectionRef = useRef({ start: 0, end: 0 });
  const plainTextRef = useRef<string | null>(null);
  /** Set by `applyRemote` until the editor reports the new text, when the
   *  caret is placed precisely. While set, selection reports are the
   *  library's, not the person's. */
  const caretPendingRef = useRef<{
    oldText: string;
    start: number;
    end: number;
    until: number;
  } | null>(null);

  const pendingRemoteRef = useRef<string | null>(null);
  const pendingRevRef = useRef<string | null | undefined>(null);
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** The live body of the open note, for re-queuing a refused apply. */
  const latestContentRef = useRef(initialContent);
  latestContentRef.current = initialContent;
  /** applyPendingRemote, reachable from applyRemote (defined after it). */
  const applyPendingRemoteRef = useRef<() => void>(() => {});
  /** adoptApplied (below), current every render -- applyRemote is memoised once. */
  const adoptAppliedRef = useRef<
    (rawHtml: string, rev: string | null | undefined, next: string, replace?: () => void) => void
  >(() => {});

  const applyRemote = useCallback((rawHtml: string, rev: string | null | undefined) => {
    pendingRemoteRef.current = null;
    if (pendingTimerRef.current) {
      clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
    const next = toEnrichedHtml(rawHtml);

    // CHECK-THEN-REPLACE on phones (Decisions Log, 2026-12-05). A plain
    // setValue reaches the native editor asynchronously -- measured 0.86 s
    // later on Android -- and overwrote anything typed meanwhile. Here the
    // native side replaces only if its text is still what we last saw, in one
    // step on the UI thread. Refused means the person typed: hold the note's
    // latest version and try again at the next pause; their typing saves and
    // merges with it (resolveEditorWrite) in the meantime. Bookkeeping runs
    // only once the replace is certain -- the answer arrives before the
    // replace's change events, so it is in place for them.
    const expected = plainTextRef.current;
    if (!IS_WEB && expected !== null && ref.current) {
      ref.current.setValueIfText(next, expected, (applied) => {
        if (applied) {
          adoptAppliedRef.current(rawHtml, rev, next);
          return;
        }
        const latest = latestContentRef.current;
        // Our own write already contains the remote edit (merged at save).
        if (isEcho(latest, latestRevRef.current)) return;
        pendingRemoteRef.current = latest;
        pendingRevRef.current = latestRevRef.current;
        if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = setTimeout(
          () => applyPendingRemoteRef.current(),
          REMOTE_APPLY_IDLE_MS
        );
      });
      return;
    }
    adoptAppliedRef.current(rawHtml, rev, next, () => ref.current?.setValue(next));
  }, [isEcho]);

  /**
   * The bookkeeping for a version the editor now shows (or is about to, via
   * `replace`). Order matters: the window and echoes must be in place before
   * the editor's change events for it are handled.
   */
  function adoptApplied(
    rawHtml: string,
    rev: string | null | undefined,
    next: string,
    replace?: () => void
  ) {
    // Applied content counts as ours too: the save it triggers will come back
    // through the watch, and without this that echo reads as another remote
    // edit.
    rememberEcho(rawHtml);
    if (rev) seenRevsRef.current.add(rev);
    handedRawRef.current = rawHtml;
    rememberEcho(next);
    // Another device's edit, not this person's: what the editor emits for it
    // is a rendition, and saving that back would re-upload their note in this
    // platform's serialisation. The next key press re-opens the gate before
    // its own change event (capture-phase listener).
    userActedRef.current = false;
    renditionUntilRef.current = Date.now() + RENDITION_WINDOW_MS;
    replace?.();
    // Report the version shown NOW, not when its rendition arrives: a
    // keystroke before the rendition turns it into an edit and the report
    // never comes -- the save then merged from a stale base and replayed
    // the other device's words ("e4 e5" twice on Android;
    // typedBeforeRendition in tests/syncSim.test.ts). The rendition, if it
    // is caught, refines `rendition` to the editor's exact serialisation.
    onVersionAdoptedRef.current?.({ raw: rawHtml, rendition: next });
    // Both phones (Decisions Log, 2026-12-04: merge ancestor fix, and the
    // caret on Android). It was briefly iOS-only on a wrong diagnosis -- the
    // duplicated words blamed on it came from the merge ancestor.
    if (!IS_WEB) {
      // Put the caret straight back -- same call order as undo's
      // applySnapshot, which lands before the view scrolls to the end. The
      // offsets are the old ones (the native side clamps them to the new
      // length); handleChangeText refines them once the new text is known.
      const { start, end } = selectionRef.current;
      ref.current?.setSelection(start, end);
      if (plainTextRef.current !== null) {
        caretPendingRef.current = {
          oldText: plainTextRef.current,
          start,
          end,
          until: Date.now() + RESTORE_ADOPT_MS,
        };
      }
    }
  }
  adoptAppliedRef.current = adoptApplied;

  /**
   * Apply a held remote edit once typing has actually stopped.
   *
   * Re-checks rather than trusting the delay it was scheduled with: the user
   * may have carried on typing since, and a timer that fired regardless would
   * reset the document mid-sentence -- the exact thing the hold prevents.
   */
  const applyPendingRemote = useCallback(() => {
    const pending = pendingRemoteRef.current;
    if (pending === null) return;

    const sinceTyping = Date.now() - lastTypedAtRef.current;
    if (sinceTyping >= REMOTE_APPLY_IDLE_MS) {
      if (IS_WEB) {
        applyRemote(pending, pendingRevRef.current);
        return;
      }
      // Phones: apply the note as it is NOW, not `pending` -- the copy held
      // when the other device's edit arrived. That copy predates this
      // person's own saves since, so applying it reverted their last letters
      // until the next apply, and the caret restore, diffing old against
      // new, then jumped to the other device's insert (measured on Android,
      // 2026-12-05). The live row already merges both (resolveEditorWrite at
      // each save). One this editor produced itself is not news.
      pendingRemoteRef.current = null;
      const latest = latestContentRef.current;
      if (!isEcho(latest, latestRevRef.current)) applyRemote(latest, latestRevRef.current);
      return;
    }
    pendingTimerRef.current = setTimeout(applyPendingRemote, REMOTE_APPLY_IDLE_MS - sinceTyping);
  }, [applyRemote, isEcho]);
  applyPendingRemoteRef.current = applyPendingRemote;

  /**
   * React to a changed `initialContent` -- which, despite the name, is the live
   * body of the open note. A remote edit does not change the note id, so
   * nothing remounts and this is the only thing that pushes new text in.
   */
  useEffect(() => {
    // Compared RAW, against every version this editor has produced, because
    // what it emitted is what got stored and what got stored is what comes
    // back.
    // And the write must be ours too, or another device's revert to text we
    // have shown before is mistaken for our echo (isOwnEcho). The rev is read
    // from its ref: a new rev with the same text has nothing to show.
    const rev = latestRevRef.current;
    if (isEcho(initialContent, rev)) return;

    const sinceTyping = Date.now() - lastTypedAtRef.current;
    if (sinceTyping > REMOTE_APPLY_IDLE_MS) {
      applyRemote(initialContent, rev);
      return;
    }

    // Held with its OWN timer, not the onChange debounce: onChange only fires
    // on a keystroke, so an edit arriving just as the user stopped typing would
    // sit here until they typed again -- and that pause is exactly when the
    // other device's text should appear.
    pendingRemoteRef.current = initialContent;
    pendingRevRef.current = rev;
    if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
    pendingTimerRef.current = setTimeout(applyPendingRemote, REMOTE_APPLY_IDLE_MS - sinceTyping);
  }, [initialContent, applyRemote, applyPendingRemote, isEcho]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
    };
  }, []);

  const handleChangeHtml = useCallback(
    (event: { nativeEvent: { value: string } }) => {
      const html = event.nativeEvent.value;
      const eventsSoFar = changeEventsRef.current++;
      reportWebFlags();
      // Remembered either way: a rendition is still a version this editor
      // produced, and must not later be mistaken for a remote edit.
      rememberEcho(html);

      // Not an edit: the editor showing what it was handed (at mount, or after
      // a remote edit was applied). Saving it rewrote every note just by
      // opening it -- see lib/notes/editGate.ts.
      // For undo, what the editor was handed is the floor: nothing before it.
      if (!isEdit({ armed: gateArmedRef.current, userActed: userActedRef.current })) {
        setHistory(resetTo(historyRef.current, html));
        onVersionAdoptedRef.current?.({ raw: handedRawRef.current, rendition: html });
        lastHandledRef.current = html;
        return;
      }
      // Native has no armed gate, so without this every remote version the
      // editor displays was saved back as this device's own edit.
      // The words are compared only while the window is open: toPlainText on
      // every keystroke of a long note would be wasted work.
      const inRemoteWindow = Date.now() < renditionUntilRef.current;
      if (
        isRemoteRendition({
          now: Date.now(),
          renditionUntil: renditionUntilRef.current,
          sameText: inRemoteWindow && sameWords(html, handedRawRef.current),
        })
      ) {
        setHistory(resetTo(historyRef.current, html));
        onVersionAdoptedRef.current?.({ raw: handedRawRef.current, rendition: html });
        lastHandledRef.current = html;
        return;
      }

      // Android rendering the note it was opened with: not an edit. Saving it
      // rewrote iPhone-written notes on every open -- see isOpeningRendition.
      if (
        !IS_WEB &&
        isOpeningRendition({
          personActed: personActedRef.current,
          eventsSoFar,
          sameText: eventsSoFar === 0 && sameWords(html, handedRawRef.current),
        })
      ) {
        setHistory(resetTo(historyRef.current, html));
        onVersionAdoptedRef.current?.({ raw: handedRawRef.current, rendition: html });
        lastHandledRef.current = html;
        return;
      }

      // The document this editor last saved or showed, re-emitted in another
      // spelling of its characters (Android, when Gboard's spelling popup opens
      // on a tapped word): nothing to save -- see sameDocument. Compared with
      // what this editor last handled, not the stored row: typing still in the
      // save debounce must not be mistaken for a change back, and the pending
      // save, if any, holds this same content. Not the undo history either: an
      // undo sets that BEFORE the editor emits the restored version, which
      // must still be saved.
      if (sameDocument(html, lastHandledRef.current ?? undefined)) {
        setHistory(adoptRendition(historyRef.current, html));
        lastHandledRef.current = html;
        return;
      }

      // An undo/redo just replaced the document: adopt the editor's rendering
      // of it, but still SAVE it below -- undoing is an edit to the note.
      const now = Date.now();
      const opening = !personActedRef.current && now - openedAtRef.current < OPENING_ADOPT_MS;
      setHistory(
        now < restoringUntilRef.current || opening
          ? adoptRendition(historyRef.current, html)
          : recordEdit(historyRef.current, html, now)
      );

      lastTypedAtRef.current = Date.now();
      lastHandledRef.current = html;

      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        onChangeRef.current?.(html);
      }, CHANGE_DEBOUNCE_MS);
    },
    [rememberEcho, setHistory, reportWebFlags]
  );

  /**
   * Undo / redo: put a stored version back with `setValue`, then the caret.
   *
   * Counts as the person editing (so the result is saved and syncs), and opens
   * a short window in which the editor's re-emission of that version is
   * adopted rather than recorded -- see `restoringUntilRef`.
   */
  const applyHistoryStepRef = useRef<(dir: 'undo' | 'redo') => void>(() => {});
  applyHistoryStepRef.current = (dir) => {
    if (IS_WEB) {
      // Tiptap's history: exact, step-based, keeps the selection. The change
      // it makes is the person's edit, so it is saved like typing.
      if (!ref.current) return;
      userActedRef.current = true;
      personActedRef.current = true;
      renditionUntilRef.current = 0;
      if (dir === 'undo') ref.current.undo();
      else ref.current.redo();
      reportWebFlags();
      return;
    }
    const step = dir === 'undo' ? undoStep(historyRef.current) : redoStep(historyRef.current);
    if (!step || !ref.current) return;
    userActedRef.current = true;
    personActedRef.current = true;
    renditionUntilRef.current = 0;
    restoringUntilRef.current = Date.now() + RESTORE_ADOPT_MS;
    setHistory(step.history);
    applySnapshot(ref.current, step.apply);
  };

  const handleKeyPress = useCallback(() => {
    renditionUntilRef.current = 0;
    personActedRef.current = true;
  }, []);

  const [styleState, setStyleState] = useState<OnChangeStateEvent | null>(null);
  const [barExpanded, setBarExpanded] = useState(false);
  const handleChangeState = useCallback(
    (event: { nativeEvent: OnChangeStateEvent }) => setStyleState(event.nativeEvent),
    []
  );

  /**
   * What the bar needs, derived from the editor's own report.
   *
   * `onBlankBodyLine` is the one signal `onChangeState` does NOT provide -- it
   * says which FORMATS are active, never whether the line has any text. So it
   * is approximated as "no block format is active", which is true for an empty
   * paragraph and also true for a paragraph with text in it. That is a
   * deliberate over-reach rather than a bug: the consequence is that Heading
   * and Bulleted list come forward on ordinary body text too, which is exactly
   * where someone is most likely to want them. The alternative -- reading the
   * caret's line contents on every keystroke -- costs a round trip per
   * character to sharpen a rule that is already useful.
   */
  const onListItem =
    isActive(styleState, 'unorderedList') ||
    isActive(styleState, 'dashedList') ||
    isActive(styleState, 'orderedList') ||
    isActive(styleState, 'checkboxList');

  const onBlankBodyLine =
    !onListItem &&
    !isActive(styleState, 'h1') &&
    !isActive(styleState, 'h2') &&
    !isActive(styleState, 'h3') &&
    !isActive(styleState, 'blockQuote') &&
    !isActive(styleState, 'codeBlock');

  /** Which palette hue the selection is highlighted in, from the editor's own report. */
  const selectionHue = hueOf(styleState?.customStyle?.foregroundColor);
  const [hue, setHue] = useState<HueKey>(rememberedHue);

  const activeTools = useMemo(() => {
    const out: Partial<Record<ToolKey, boolean>> = {};
    for (const [tool, key] of Object.entries(STATE_KEY) as [ToolKey, StyleKey][]) {
      out[tool] = isActive(styleState, key);
    }
    // Highlight is not a toggle in the editor's state -- it is a custom style
    // whose colour happens to be one of ours.
    out.highlight = selectionHue !== null;
    return out;
  }, [styleState, selectionHue]);

  /** How deep the caret's list item is nested: 0 is top level. */
  const listDepth = Math.max(
    styleState?.unorderedList?.depth ?? 0,
    styleState?.dashedList?.depth ?? 0,
    styleState?.orderedList?.depth ?? 0,
    styleState?.checkboxList?.depth ?? 0
  );

  const blockedTools = useMemo(() => {
    const out: Partial<Record<ToolKey, boolean>> = {};
    for (const [tool, key] of Object.entries(STATE_KEY) as [ToolKey, StyleKey][]) {
      const entry = styleState?.[key] as ToggleState | undefined;
      out[tool] = entry?.isBlocking === true;
    }
    // Indent and outdent only mean something on a list item, and a top-level
    // item has nowhere further out to go -- Backspace is how it leaves the list.
    out.indent = !onListItem;
    out.outdent = !onListItem || listDepth === 0;
    return out;
  }, [styleState, onListItem, listDepth]);

  /**
   * Whether any text is actually SELECTED, as opposed to the caret merely
   * sitting somewhere.
   *
   * This is the second half of when the formatting bar is allowed on screen.
   * The keyboard covers the ordinary case -- you are typing, so you may want to
   * format -- but not the one where the keyboard is down and a range is
   * highlighted, which is exactly when someone reaches for bold. That happens
   * with an external keyboard, and on iPad after a long-press selection
   * dismisses the software keyboard.
   */
  const [hasSelection, setHasSelection] = useState(false);
  const handleChangeSelection = useCallback(
    (event: { nativeEvent: { start: number; end: number } }) => {
      const { start, end } = event.nativeEvent;
      setHasSelection(end > start);
      // After a remote apply the library reports the caret at the end of the
      // new text before ours lands; that is not where the person is.
      const pending = caretPendingRef.current;
      if (pending && Date.now() < pending.until) return;
      selectionRef.current = { start, end };
      // During a restore the editor reports the caret at the end of the new
      // text before our setSelection lands; that is not where the person is.
      if (Date.now() < restoringUntilRef.current) return;
      setHistory(recordSelection(historyRef.current, start, end));
    },
    [setHistory]
  );

  const keyboardShown = useKeyboardShown();

  const runTool = useCallback(
    (key: ToolKey) => {
      const instance = ref.current;
      if (!instance) return;

      // A toolbar button or shortcut is the person acting, and the bar sits
      // outside the editor element where the listeners cannot see the press.
      userActedRef.current = true;
      renditionUntilRef.current = 0;
      // One undo step per toolbar action, not merged into the typing before it.
      personActedRef.current = true;
      setHistory(markBoundary(historyRef.current));

      /**
       * BODY IS NOT A FORMAT, it is the absence of one, and the editor has no
       * "make this a paragraph" call. So it is implemented as: turn off
       * whatever block style is on. The library's toggles are their own
       * inverse, so re-running the active one clears it.
       *
       * This is why Body lives in `runTool` and not in the RUN map -- it is the
       * one action that needs to know the caret's current state, which a static
       * map of `(instance) => void` cannot see.
       */
      if (BLOCK_STYLES.includes(key) || key === 'body') {
        // Which toggles to fire is decided by lib/notes/paragraphStyle.ts, and
        // tested there. It matters that this is not written inline: "make this
        // Body" is "toggle off whatever is on", and the naive version -- toggle
        // every block style -- would turn six of them ON, because the editor's
        // block toggles are their own inverse.
        for (const style of paragraphStyleToggles(activeTools, key)) {
          RUN[style]?.(instance);
        }
        return;
      }

      /**
       * The highlighter, Apple's rule (lib/notes/colourPalette.ts): on text in
       * the current hue it removes the highlight, on anything else it applies
       * the current hue. `setStyle` with nulls is the editor's "remove".
       */
      if (key === 'highlight') {
        const action = highlighterAction(hue, selectionHue);
        instance.setStyle(
          action.kind === 'clear'
            ? { foregroundColor: null, backgroundColor: null }
            : highlightStyle(action.hue)
        );
        return;
      }

      const run = RUN[key];
      // Unsupported keys reach here only if a disabled button were ever
      // pressable. Ignored rather than thrown: a formatting bar is not the
      // place to crash an editor holding unsaved text.
      if (run) run(instance);
    },
    [activeTools, hue, selectionHue, setHistory]
  );

  runToolRef.current = runTool;

  /** Picking a hue applies it straight away and makes it current, as Apple does. */
  const pickHue = useCallback((key: HueKey) => {
    rememberedHue = key;
    setHue(key);
    const instance = ref.current;
    if (!instance) return;
    userActedRef.current = true;
    instance.setStyle(highlightStyle(key));
  }, []);

  /**
   * A note's first line is a Title, as in Apple Notes: in a new note, and again
   * after the note is cleared.
   *
   * The decision is lib/notes/editingRules.ts's; this only reads the document
   * and, when told to, presses H1 the way the toolbar does. On iOS and web a new
   * note's `<h1></h1>` seed survives and the check finds nothing to do; on
   * Android the parser drops an empty heading, and this puts it back.
   */
  const ensureTitle = useCallback(async () => {
    const instance = ref.current;
    if (!instance) return;
    // Called fire-and-forget; a native read that fails (the view already
    // gone) just means no title fix this time.
    try {
      const html = await instance.getHTML();
      if (needsTitle(html)) RUN.heading?.(instance);
    } catch (err) {
      logIssue('app:editor-title', "Couldn't check the note's title line", err);
    }
  }, []);

  /** Once per opened note, on its first focus -- the moment someone is about to type. */
  const titleCheckedRef = useRef(false);
  const handleFocus = useCallback(() => {
    if (titleCheckedRef.current) return;
    titleCheckedRef.current = true;
    void ensureTitle();
  }, [ensureTitle]);

  /**
   * And when the text goes from something to nothing (select all, delete).
   * Only on that transition: an empty note someone deliberately set to Body is
   * left alone until they type and clear it again.
   */
  const hadTextRef = useRef(false);
  const handleChangeText = useCallback(
    (event: { nativeEvent: { value: string } }) => {
      const value = event.nativeEvent.value;
      onPlainTextChange?.(value);
      plainTextRef.current = value;

      const pending = caretPendingRef.current;
      if (pending) {
        caretPendingRef.current = null;
        if (Date.now() < pending.until) {
          const mapped = mapCaretThroughEdit(pending.oldText, value, pending.start, pending.end);
          selectionRef.current = mapped;
          ref.current?.setSelection(mapped.start, mapped.end);
        }
      }
      const hasText = value.replace(/[\u200B\s]/g, '').length > 0;
      if (hadTextRef.current && !hasText) void ensureTitle();
      hadTextRef.current = hasText;
    },
    [onPlainTextChange, ensureTitle]
  );

  /**
   * THE EDITOR ENDS WHERE THE FORMAT BAR BEGINS.
   *
   * The bar floats over the bottom of the screen, riding the keyboard. A text
   * view keeps the caret inside its OWN frame and knows nothing about views
   * floating over it, so with the editor running full height a new line typed
   * just above the bar went underneath it. This spacer takes the keyboard's
   * height plus the bar's out of the column, so `flex: 1` shrinks the editor
   * to end at the bar's top edge. It reads the same `useAnimatedKeyboard`
   * value the bar rides, so the edge moves with the keyboard instead of
   * snapping after it.
   *
   * With the keyboard down the bar sits on the home indicator, which
   * NoteEditorPane already pads out -- hence subtracting the inset then. That
   * is decided by `keyboardShown`, the same signal NoteEditorPane pads by,
   * NOT by the keyboard's height: a floating Android keyboard is "shown" with
   * a height of 0, and keying off the height left the editor running under
   * the bar there.
   */
  const barVisible = !suppressFormatBar && styleState !== null && (keyboardShown || hasSelection);
  const [barHeight, setBarHeight] = useState(0);
  const keyboard = useAnimatedKeyboard();
  const insets = useSafeAreaInsets();
  const barSpacer = useAnimatedStyle(() => {
    if (!barVisible) return { height: 0 };
    const kb = keyboard.height.value;
    return { height: Math.max(0, kb + barHeight - (keyboardShown ? 0 : insets.bottom)) };
  });

  // Swipe to indent (lib/notes/swipeIndent.ts). On iOS and Android the
  // editor recognises it itself (`listSwipeNesting` below): a gesture handler
  // up here never gets the touches on Android, where the text field claims
  // every touch and cancels gestures above it. On web the editor is a plain
  // DOM tree, so a gesture handler here is the way: two flings, one per
  // direction, each asking the editor to nest the item at the point the flick
  // started. runOnJS: the editor ref lives on the JS thread.
  const swipeIndent = useMemo(() => {
    const enabled = Platform.OS === 'web' && swipeIndentEnabled(Platform.OS, hasCoarsePointer());
    const fling = (direction: number, increasing: boolean) =>
      Gesture.Fling()
        .direction(direction)
        .enabled(enabled)
        .hitSlop({ left: -EDGE_RESERVED })
        .runOnJS(true)
        .onStart((e) => ref.current?.nestListAt(e.x, e.y, increasing));
    return Gesture.Race(fling(Directions.RIGHT, true), fling(Directions.LEFT, false));
  }, []);

  const isDark = scheme === 'dark';
  const text = isDark ? '#fafafa' : '#111111';
  const muted = isDark ? '#8b8b8b' : '#6b6b6b';
  const surface = isDark ? '#1c1c1c' : '#f4f4f4';

  return (
    <Box className="flex-1 bg-background flex flex-col">
      {/* touchAction / userSelect are web-only. RNGH's defaults ('none' for
          both) would stop a finger scrolling the note and stop text selection
          in a phone browser; vertical panning stays the browser's, and a
          sideways flick still reaches the gesture. */}
      <GestureDetector gesture={swipeIndent} touchAction="pan-y" userSelect="auto">
      <View ref={editorWrapRef} style={{ flex: 1 }}>
        <EnrichedTextInput
          ref={ref}
          defaultValue={seedRef.current}
          autoFocus={autoFocus}
          onFocus={handleFocus}
          textShortcuts={LIST_SHORTCUTS}
          listSwipeNesting={Platform.OS !== 'web'}
          onChangeHtml={handleChangeHtml}
          // A key press is a person: it ends the remote-rendition window at
          // once, so the first keystroke after a remote apply still saves.
          onKeyPress={handleKeyPress}
          onChangeState={handleChangeState}
          onChangeSelection={handleChangeSelection}
          onChangeText={handleChangeText}
          // color MUST be set explicitly. The input is a real UITextView and
          // defaults to black, so in dark mode the note rendered as black text
          // on a black background -- invisible, and it looked like the editor
          // had failed to load rather than like a styling bug.
          style={{
            flex: 1,
            paddingHorizontal: 16,
            paddingTop: 12 + contentInsetTop,
            color: text,
            fontSize: 17,
            lineHeight: 24,
          }}
          // OFF (Stage 20). With synchronous events Android delivered the
          // editor's state events out of order: the library dispatched
          // "list inactive" then "list active" 21 ms apart and JS kept the
          // first, so on a list item the bar showed plain-text controls (no
          // indent/outdent). Measured with logs on both sides. The library
          // only offers it against flicker when the input RESIZES, and this
          // editor is flex:1 -- it never resizes as you type.
          androidExperimentalSynchronousEvents={false}
          cursorColor="#84cc16"
          selectionColor="#84cc1655"
          placeholderTextColor={muted}
          placeholder=""
          htmlStyle={{
            h1: { fontSize: 28, bold: true },
            h2: { fontSize: 22, bold: true },
            h3: { fontSize: 19, bold: true },
            blockquote: { borderColor: muted, borderWidth: 3, gapWidth: 12, color: muted },
            code: { color: text, backgroundColor: surface },
            codeblock: { color: text, backgroundColor: surface, borderRadius: 8 },
            a: { color: '#84cc16', textDecorationLine: 'underline' },
            // 5pt dots (were the library's 8), and the dash -- drawn 1.5x the
            // dot -- shrinks with them to 7.5 (Adam's pick "C", 2026-12-10).
            // The TEXT column must not move: Android and web count the dot's
            // width in the indent, so their gap grows by the 3pt the dot lost;
            // iOS indents by margin + gap alone, so its gap stays 8.
            ul: {
              bulletColor: muted,
              bulletSize: 5,
              marginLeft: 12,
              gapWidth: Platform.OS === 'ios' ? 8 : 11,
            },
            ol: { markerColor: muted, marginLeft: 12, gapWidth: 8 },
          }}
        />
      </View>
      </GestureDetector>
      <Animated.View style={barSpacer} pointerEvents="none" />

      {/* ON SCREEN ONLY WHEN THERE IS SOMETHING TO FORMAT, and it rides the
          keyboard the whole way (Adam, 2026-08-22).

          It used to stay put when the keyboard went down, sitting on the home
          indicator. The reasoning was that it is the only formatting affordance
          on a phone -- but the consequence was a bar permanently occupying the
          bottom of the screen while you were only READING a note, which is most
          of what anybody does with one. Dismissing the keyboard is how you say
          "I am done editing"; the bar has to hear that.

          `styleState !== null` is still required: before the editor has reported
          any state the bar would render every control in its resting, unselected
          look, which is a lie about a document it has not read yet. */}
      {stylePanel === 'pad' ? (
        <PadStylePanel
          open={textStyleOpen}
          onClose={() => onCloseTextStyle?.()}
          active={activeTools}
          blocked={blockedTools}
          onRun={runTool}
          hue={hue}
          onPickHue={pickHue}
          top={textStyleTop}
        />
      ) : (
        <TextStylePanel
          open={textStyleOpen}
          onClose={() => onCloseTextStyle?.()}
          active={activeTools}
          blocked={blockedTools}
          onRun={runTool}
          hue={hue}
          onPickHue={pickHue}
          top={textStyleTop}
        />
      )}

      <FormatBar
        active={activeTools}
        blocked={blockedTools}
        onListItem={onListItem}
        onBlankBodyLine={onBlankBodyLine}
        onRun={runTool}
        hue={hue}
        onPickHue={pickHue}
        expanded={barExpanded}
        onToggleExpanded={() => setBarExpanded((v) => !v)}
        visible={barVisible}
        onHeightChange={setBarHeight}
      />
    </Box>
  );
});

export default RichEditor;
