# Iteration 3 build plan: an editor that feels like Apple Notes

**Governs:** iteration 3 only. Iteration 2 is closed; its plan and Decisions Log
(`iteration-2-build-plan.md`) are history but still explain the code they built.

**Status: closed 2026-12-10.** Stages 17–21 and 20b merged, then a run of
sync and polish fixes (below), then releases 0.2.1–0.2.3 to live. The devices
are on 0.2.3 (`main` @ `a7e9975`, 542/542 tests). The device checks still
outstanding are grouped in the iteration-4 plan, "Pending device tests", to be
run together (Adam, 2026-12-10). Everything else open moved to iteration 4.

**What landed after Stage 21** (each has a Decisions Log entry dated 12-04 to
12-08):
- two-device sync: the merge ancestor fix, check-then-replace for remote edits
  in an open editor, edits merged at their exact place, re-emissions and late
  redraws not saved, echoes told apart by the encryption nonce;
- Android: caret restore after a remote edit, no rewrite on open;
- titles and previews decode character codes (`&amp;` shows as `&`);
- every escaping error goes to Settings → Advanced → Issues; a failed first
  sync connect retries with backoff;
- launch doesn't reopen a note in Recently Deleted;
- search matches a note's text, not its HTML.

**Carried forward, not done** (beyond "Out of scope" below):
- the `app:sync` Issues row hasn't been seen on a device yet, only in tests;
- supabase-js prints "Network request failed" with `console.error` from inside
  the library; left alone, since LogBox is silenced and it's not ours to catch;
- in development, the duplicate-view guard triggers React Native's "deep
  imports are deprecated" warning. Dev only; release builds never load it;
- the live stack is on `live-stack` (worktree `notes-device`), last updated
  2026-08-19. It predates iteration 3 entirely.

**The goal, in Adam's words:** "we want to copy the apple notes editing
experience." Concretely: the first line is automatically a Title, Enter on an
empty list item leaves the list, lists, checklists and the formatting bar behave
like Apple Notes. Then highlight and colour, nesting, and undo.

**Working practices:** unchanged. One branch per stage, Plan Mode before
non-trivial work, verify rather than assert, escalate expensive or user-visible
decisions and log them below.

---

## Where it starts (audit, 2026-12-02)

- **Six controls are permanently dimmed** as "Not available in this editor yet":
  - indent and outdent;
  - highlight and text colour;
  - table;
  - dashed list.

  `UNSUPPORTED` in `lib/notes/toolbarContext.ts` is the source of truth. Attach
  on the desktop bar and Undo on the phone's nav bar are dimmed too.
- **The editor library is behind, and blocked.** `react-native-enriched-html` is
  on 1.1.1.
  - 1.2.0 (2026-10-28) adds background and foreground colour on iOS, Android and
    web (PR #817), plus about 30 iOS typing fixes.
  - 1.3.0 (2026-12-01) exits a list on Enter in an empty item on all three
    platforms (PR #859), plus parser and normaliser changes.
  - Both declare `react-native >= 0.82.0`. We are on Expo SDK 54 (RN 0.81.5);
    SDK 55 ships RN 0.83.
- **The title is derived, not styled.** `parseNoteContent` in `types/note.ts`
  takes the first visible line in any style. New notes are seeded `<h1></h1>`
  by `lib/notes/htmlMigrate.ts`, but nothing keeps the first line a Title once
  it is edited.
- **Not in the library at all:**
  - nested lists (upstream PR #814 is open and iOS-only);
  - undo/redo on native. Web gets it from Tiptap; there is no public API on any
    platform.
- **No font is set anywhere.** Each platform uses its system font.

---

## Stage order & why

| Stage | What | Branch |
|---|---|---|
| 17 | Expo SDK 55 + editor 1.3 | `stage-17-sdk-55` |
| 18 | Apple Notes editing behaviours | `stage-18-apple-notes-editing` |
| 19 | Highlight and text colour | `stage-19-colour` |
| 20 | Nested lists / indent: spike, then build | `spike/nested-lists` |
| 21 | Undo / redo: spike, then build | `spike/undo` |

Stage 17 goes first because everything after it wants editor 1.3. Stage 18 goes
before colour, because behaviour is what Adam feels on every keystroke and
colour is an occasional act.

---

## Stage 17: Expo SDK 55 + editor 1.3

**What an SDK upgrade is.** An Expo SDK is a matched set: one React Native
version, plus the `expo-*` modules and popular native libraries known to work
with it. `npx expo install expo@^55 --fix` moves the whole set at once. Then
`npx expo prebuild --clean` regenerates `ios/` and `android/`. Libraries outside
the set are where the risk is, and only a build on each platform tells.

1. **Round-trip baseline, before anything changes.**
   - Add `app/dev-roundtrip.tsx`: it loads every dev-stack note into a real
     `EnrichedTextInput` and records what `getHTML()` returns for it.
   - Run it on iOS, Android and web, and keep the output.
   - The reason: native's edit gate treats every change as an edit
     (`lib/notes/editGate.ts` is armed only on web). If 1.3 renders a stored
     note differently, merely opening it on a phone would re-save and re-sync
     it.
2. **Upgrade to SDK 55.**
   - Work through its breaking changes, then prebuild.
   - Check each out-of-set library:
     - `@swmansion/react-native-bottom-sheet`
     - `@op-engineering/op-sqlite`
     - `@powersync/*`
     - the `nativewind` preview
     - `react-native-pulsar`
     - `react-native-otp-entry`
     - the vendored `components/vendor/ReanimatedSwipeable`
3. **Editor to 1.3.0.**
   - Re-run the round trip and diff it against the baseline.
   - If anything differs, arm the edit gate on native too before shipping.
4. **Checkpoint.**
   - tsc, tests and lint pass.
   - iOS, Android and web boot.
   - Sign-in, sync, unlock and export work.
   - Android sheets are tappable.
   - Swipes work under a real finger.
   - The round-trip diff is empty or explained.

### Stage 17: findings from the 1.1.1 baseline (2026-12-02)

The harness is `app/dev-roundtrip.tsx`. Its 15 fixtures plus every dev note ran
on each platform, and the outputs are in `dev-docs/roundtrip/<platform>-enriched-1.1.1.jsonl`.
Each run was written to file by a local collector (POST to `127.0.0.1:8765`;
Android needs `adb reverse tcp:8765 tcp:8765`), never copied from a log. A hand
copy taken from the Metro log was compared against it: 21 of 22 lines matched,
and the one mismatch was a real change explained below.

**Existing renditions, before any upgrade.** Each of these is what a note turns
into the moment it is opened on that platform. Native saves it, because its
edit gate is unarmed.

- **Web:**
  - empty paragraphs become runs of `<br>`;
  - plain-text line breaks collapse to spaces;
  - a legacy TenTap list grows an extra empty `<li>`;
  - double spaces collapse.
- **iOS:**
  - **entities are double-encoded.** `&quot;` becomes `&amp;quot;`, and
    `&nbsp;` (which web emits) becomes visible `&nbsp;` text;
  - a plain-text legacy body loses **every space**
    ("Plaintextfrombeforetheeditor…");
  - a body written on Android re-serialises with different line breaks.
- **Android:**
  - **an empty note's `<h1></h1>` is dropped entirely**, so the first line
    typed in a new note on Android is Body, not Title. This is a direct cause of
    "the title isn't automatically H1", and Stage 18 must cover it;
  - accents and emoji become numeric entities (`caf&#233;`, `&#127859;`), and a
    non-breaking space becomes `&#160;`;
  - `<b><i>` is reordered to `<i><b>`;
  - double spaces collapse.

**A false alarm, recorded so it isn't re-raised.** Between two runs, note
`d0aa…` changed from `<li></li>` to `<li> </li>` without any typing. The server's
`updated_at` was 2026-10-13, so it was not a local rewrite. The simulator had
been off since October and synced the server's newer copy down on launch, along
with a note imported on Android (`b832…`). Opening the "Title" note in the real
editor without typing did NOT change it.

**What this means for the rest of Stage 17:** even before 1.3, the three
platforms serialise the same note differently. The native edit gate should
probably be armed regardless of the 1.3 diff. That decision is taken with the
diff in hand.

### Stage 17 checkpoint (2026-12-02): what was run, and what it showed

- **Static checks:** `npx tsc --noEmit` is clean, `npm test` passes 346/346, and `npx expo lint` reports 0 errors (the same 8 warnings as before).
- **Round trip.** Each platform ran `app/dev-roundtrip.tsx` three times: on 1.1.1 under SDK 54, on 1.1.1 under SDK 55, and on 1.3.0 under SDK 55. Every run is in `dev-docs/roundtrip/`.
  - **SDK 55 changed nothing:** iOS 23/23, Android 23/23 and web 16/16 match byte for byte.
  - **Editor 1.3 changed no real note** on any platform. It changed only fixtures, and only for the better:
    - iOS no longer double-encodes `&quot;` or `&nbsp;`;
    - web keeps double spaces;
    - web and iOS stop adding a phantom empty `<li>` to legacy TenTap lists.

    One legacy plain-text body gained a trailing space on web.
  - **So the native edit gate is not forced by this upgrade.** Whether to arm it anyway, because the three platforms still serialise the same note differently, is a sync-behaviour question for Adam in Stage 18.
- **iOS Simulator (iPhone 17 Pro, `xcodebuild` + `simctl install`):**
  - it boots and opens the last note;
  - in a new note, the first line is H1, and `- ` starts a list;
  - **Enter on an empty item leaves the list (1.3);**
  - the note reached the server within seconds as `enc:v1:` ciphertext;
  - a note made on Android arrived and decrypted;
  - Settings → Data opens.
- **Android emulator (`notes_b`, debug build with the patched 1.3):**
  - `- ` lists work, and Enter on an empty item leaves the list;
  - the note reached the server encrypted, and the iOS note arrived and decrypted;
  - the Settings sheet is tappable;
  - Export built `Notes export 2026-12-02.zip` and opened the share sheet (closed with Back, not shared);
  - an `adb` swipe revealed Share / Move / Delete. That is real touch input on Android, so the vendored swipeable works on Reanimated 4.2 and Gesture Handler 2.30.
- **Web (`localhost:8102`):** the full desktop layout renders, signed in, with the editor open.
- **One SDK 55 regression, found and fixed (4822982).**
  - Every Settings sub-view crashed with "Cannot convert null value to object".
  - Cause: a `rotate-180` class on the back chevron reached react-native-svg 15.15's transform parser, which returned null.
  - Fix: `ChevronLeft` instead of a rotated `ChevronRight`. Verified on Android and iOS.
  - It was the only transform class on an SVG in the app.
- **Not a bug, recorded so it isn't chased:** after `npm install` rewrote `node_modules` mid-session, hot reload re-ran the editor's modules ("Tried to register two views with the same name EnrichedTextInputView"). A running app then reported stale errors. Restart the app after any `npm install`.

### In-app issues found during Stage 17 (inputs to Stage 18 unless noted)

1. ✅ **Fixed in Stage 18** (`needsTitle`). Was: **Android: a new note's first line is Body, not Title.** Android 1.3 still drops the `<h1></h1>` seed (seen in the round trip and when typing on the emulator). iOS gets it right. This is Adam's "title isn't automatically H1".
2. **iOS: Bold is dimmed while the caret is in the H1 title** (the editor reports it as blocked). Check against Apple Notes in Stage 18 Phase 0.
3. ✅ **Fixed as a side effect of the Title rule** (the editor reports state once H1 is set). Was: **Android: no formatting bar in a new, empty note** until the first keystroke, because the editor reports no style state yet. iOS shows it at once.
4. ✅ **Fixed in Stage 18** (sheets take `onRequestClose`: Android Back closes them, stepping out of a Settings sub-view first; Escape does the same on web). Was: **Android: Back with a sheet open (Settings) exits the app** instead of closing the sheet. `NotesLayout`'s Back handler covers an open note and the folder pane, but not sheets. This predates the upgrade; it's an in-app fix, not editor work.
5. **Web: React 19.2 logs "Unknown event handler property `onStartShouldSetResponder`"** and similar warnings. They come from react-native-svg's web helper (`web/utils/prepare.js`) passing touch-responder props to a DOM `<svg>`. Development-only noise; React drops the props. Left alone.

### Android Title: why the library parser is not patched (tried, reverted, 2026-12-02)

- **Root cause.** In `EnrichedParser.java`, headings never set `isEmptyTag = true`, unlike `<p>`, `<li>`, `<blockquote>` and `<codeblock>`. So an empty `<h1></h1>` gets no zero-width-space anchor for its span, and it vanishes.
- **Tried:** setting the flag in `startHeading`. The round trip then kept `<h1> </h1>`. But in the live editor the first line was displayed as Body with a visible leading space, while the stored note had the `<h1>`. That makes things worse: what you see differs from what is saved.
- **It also lost data.** With the trial build, a note typed as "body line" saved as "Body lin". The extra anchor character shifted the serialised text by one and dropped the last character. On the clean build the same steps save in full (re-checked twice). So this is not an app bug, but it is a warning against patching the parser's offsets.
- **Reverted.** The Title rule goes in the app instead, in Stage 18's rules layer: on an empty note, switch the caret's line to H1 through the editor's own `toggleH1`, exactly as tapping the H1 button does.

## Stage 18: Apple Notes editing behaviours

### Phase 0 findings so far (macOS Notes, folder `open-notes reference`)

Recorded on macOS Notes, 2026-12-02, with real key presses. Background control inserts Return as pasted text, which skips Notes' own Enter logic, so full-screen control was used. Captures are in `dev-docs/design/iteration-3/apple-notes-editing/`. The structure of each note was read back over AppleScript; that export is lossy (checklists and numbered lists come back as `<ul>`).

| Behaviour | Apple Notes (macOS) |
|---|---|
| New note, first line | **Title**, stored as `<h1>`. Enter after it gives **Body**. |
| Note cleared (select all, delete), then typing | **Title** again. |
| `- ` at the start of a line | **Dashed list** (– markers; `<ul class="Apple-dash-list">`), not a bulleted one. |
| `* ` | Bulleted list (•). |
| `1. ` | Numbered list. |
| Enter on an empty list or checklist item | Leaves the list; the line becomes Body. |
| Backspace on an empty item | The item is removed and the cursor goes to the end of the item above. |
| Backspace at the start of an item with text | It **merges into the item above** ("Alpha" + "beta" gave "Alphabeta"). There is no "remove the bullet first" step. |
| Shortcut typed mid-list (`- ` inside a numbered list) | Stays literal text. Shortcuts only work on a plain line. |
| Tab on a list item | **Nests it** (a real nested list). This is Stage 20. |
| Ticking a checklist item | With Adam's Notes settings, the ticked item **moves to the bottom** of its checklist (`macos-checklist-ticked-item-moves-to-bottom.jpg`). |
| `Aa` panel | B / I / U / S, highlighter, colour; Title, Heading, Subheading, Body, Monostyled, Bulleted, Dashed and Numbered List, Block Quote (`macos-aa-panel-on-body-line.jpg`). This matches the iteration-2 desktop panel reference. |

**Our app against that spec (2026-12-02, Android emulator and iOS Simulator):**

| Behaviour | Status |
|---|---|
| New note's first line is Title | ✅ All three platforms. Android needed the rule (`needsTitle`, run on first focus), 0d30fcc. |
| Cleared note, first line Title again | ✅ Same rule, also run when the text goes from something to nothing. Verified on Android, f6935b4. |
| Enter after Title gives Body | ✅ Already worked. |
| `* ` bulleted, `1. ` numbered | ✅ `* ` added via `LIST_SHORTCUTS` (e3b0535); `1. ` already worked. |
| `- ` dashed list | ✅ Since the Stage 20 follow-up (patch 0005): `- ` gives a dashed list, `<ul data-type="dash">`. Lists made with `- ` before then stay dotted. |
| Enter on an empty item leaves the list | ✅ Editor 1.3. |
| Backspace at the start of an item | Kept as is, by decision: ours removes the bullet first, and a second Backspace merges. Apple (Mac and iPhone) merges in one. See the Decisions Log, 2026-12-02. |
| Ticked checklist item moves to the bottom | Not copied, by decision: ticked items stay where they are. |
| Tab nests a list item | Stage 20. |

**The iOS keyboard bar is still to confirm on Adam's iPhone.** Backspace may behave differently on iOS than on macOS.

**Phase 0: the spec comes from Apple Notes itself.**
- Drive macOS Notes through each behaviour, using throwaway notes in an
  `open-notes reference` folder that is deleted afterwards.
- Save screenshots to `dev-docs/design/iteration-3/apple-notes-editing/`.
- Adam confirms the iOS keyboard bar on his phone.

To capture:
- **Title:**
  - the first line is a Title;
  - Enter after it starts Body;
  - clearing the note restores Title;
  - pasting into an empty note.
- **Lists:**
  - Enter on an empty item exits;
  - Backspace at the start of an item drops the bullet first;
  - `- `, `* ` and `1. ` start a list.
- **Checklists:**
  - tapping ticks an item;
  - Enter on an empty item exits;
  - what happens to ticked items (ask before copying anything that reorders
    text).
- **Formatting bar and `Aa` panel:** layout, order and what the caret's context
  brings forward.

**Build:**
- A pure, tested rules module, `lib/notes/editingRules.ts`. From the editor's
  state and the key pressed, it decides which toggles to run.
- `RichEditor.tsx` executes those decisions through `RUN` / `runTool`. This is
  the same pattern as `paragraphStyle.ts`.
- Every change still flows through the echo ledger.

## Stage 19: Highlight and text colour

- Remove `highlight` and `textColor` from `UNSUPPORTED`, wire them into `RUN`,
  and add a palette like Apple's.
- **Escalation at the start (stored data shape):** show Adam the exact markup
  1.3 emits on each platform. Then he decides two things:
  - that markup goes into the stored format;
  - what Markdown export does with colour: drop it, or keep inline HTML.

  Both are decided; see the Decisions Log, 2026-12-02.

### Phase 0: Apple's colour spec (macOS Notes, 2026-12-02)

| Behaviour | Apple Notes |
|---|---|
| Controls | The Aa panel's top row: a highlighter, then a dot showing the current hue (`macos-aa-panel-on-body-line.jpg`). The dot is a **"Highlight color"** menu. Apple has **no separate text colour**. |
| Hues | Five: Purple, Pink, Orange, Mint, Blue (`macos-highlight-colour-menu.jpg`). There is no "none"; you remove a highlight with the highlighter. |
| What a highlight looks like | The text is drawn in the hue, with a translucent tint of the same hue behind it (`macos-highlight-pink-and-mint.jpg`). |
| Picking a hue | Applies it to the selection straight away, and makes it the current hue. |
| Highlighter on text already in the current hue | Removes the highlight. |
| Highlighter on text in another hue | Switches it to the current hue. A second press then removes it. |

### Stage 19 checkpoint (2026-12-02)

**Built:**
- `lib/notes/colourPalette.ts`: the five hues, `highlightStyle`, `hueOf`, and `highlighterAction` (Apple's rule).
- `components/HueSwatches.tsx`: the swatch row, and the dot glyph in the current hue.
- `RichEditor.tsx`: the highlighter and `pickHue`, both through `setStyle`. The current hue is remembered while the app runs.
- `FormatBar`: the swatch row replaces the bar's buttons, with a back chevron.
- `TextStylePanel` and `PadStylePanel`: the swatch row expands under the marks.
- `highlight` and `textColor` (now labelled "Highlight colour") have left `UNSUPPORTED`.

**Hues** (each passes ≥ 3:1 on its own tint, on #FBFBFD and on #0A0A0C, enforced by the test): Purple `#A740DB`, Pink `#DD002A`, Orange `#A96300`, Mint `#00817B`, Blue `#006EE7`, with the tint at `33` (20%). Orange and Mint are darker than Apple's, because Apple's light-mode values don't reach 3:1 on our light page.

**Alpha.** All three platforms write `#RRGGBBAA` (`EnrichedColorParser.colorToHex`, `UIColor hexString`, `normalizeColorToHex`), so Phase 1 was folded into the device checks below.

**Run:**
- `npx tsc --noEmit` is clean. `npm test` passes 363/363: 10 new palette tests and 1 Markdown export test. `npx expo lint` reports 0 errors.
- **Web (light):**
  - Mint on "star" was stored as `<span style="color: #00817B; background-color: #00817B33">`.
  - After a page reload it was still Mint, and the highlighter read as on.
  - With the current hue Purple, the highlighter switched the selected letter to `#A740DB`; pressed again, the span was removed.
- **iOS Simulator (dark):**
  - The bar showed the highlighter and the dot. The dot swapped the bar for the 5 swatches, and Pink applied to "hello".
  - After `simctl terminate` and a relaunch, the note reopened with pink text on a translucent tint, so the alpha survived iOS's own save and parse.
- **Android emulator `notes_b` (dark):**
  - The highlighter applied Purple to "start".
  - After `am force-stop` and a relaunch, it reopened purple on a translucent tint.
- The stored bodies are encrypted (`enc:v1:`), so the markup on iOS and Android was checked by re-rendering it, not by reading the database.

**Not run:**
- iPad `PadStylePanel` on a device. It typechecks and shares `HueSwatches`, but wasn't opened.
- The highlighter's remove path on native. It's the same JS rule as web, which was exercised.

## Stage 20: Nested lists / indent (spike first)

Measure three options and escalate with costs:
1. upstream PR #814;
2. patching the library on all three platforms;
3. paragraph-margin indent. This looks nested but is not a nested list in the
   stored HTML or in the export.

**Also in Stage 20: dashed lists** (Decisions Log, 2026-12-02). `- ` makes a
dashed list and `* ` a dotted one, stored per list as `<ul data-type="dash">`.
This patches the same native list code as nesting:
- parser on all three platforms keeps the marker;
- iOS and Android draw a dash where they now draw a circle;
- web gets a matching style;
- `LIST_SHORTCUTS` points `- ` at it; `dashedList` leaves `UNSUPPORTED`.

It also has to settle the Settings → Bullets (Dash/Dot) control, which a per-list
style makes redundant.

### Stage 20 checkpoint (2026-12-02)

**Built:**
- `vendor/react-native-enriched-html/`: v1.3.0, merged three-way with PRs #814 and #836, plus our patches. See its `VENDORED.md`. That covers web nesting, the JS and C normalisers keeping lists inside their item, the Android RN 0.83 fix, regenerated codegen, and declaration files.
- **App:**
  - indent and outdent are live (`RUN`), and outdent is unavailable at depth 0;
  - Markdown import keeps nesting;
  - titles and previews split nested items (`types/note.ts`);
  - Android synchronous events are off (see Decisions Log).

**Fixed along the way:**
- **Upstream's normaliser (on by default) flattened every nested list on load.** The PRs left it alone, so their nesting never survived reopening a note. Fixed in JS and C.
- **Lazy `(.*?)` in the web output regex** could merge two list items into one. It's now tempered, so text can't cross `</p>`.
- **Nested-item previews read "FruitApples".** Fixed, and tested.
- **Gradle wrote 811 build files into the vendored package**, and they were committed. Amended out before any push; `vendor/.../.gitignore` now ignores them.

**Run:**
- **Library clone:** `yarn typecheck:lib` is clean. jest passes 484/484, including the 9 new tests in `nestedLists.test.tsx` (six nested shapes round-trip, indent/outdent, first-item and top-level limits). The C normaliser passes 211/211 checks, built with clang against a stand-in `gtest.h`, including `NestedListsStayInsideTheirItem`.
- **App:** `npx tsc --noEmit` is clean. `npm test` passes 367/367: nested Markdown import/export round-trips and nested previews. `npx expo lint` reports 0 errors.
- **Round trip** (`app/dev-roundtrip.tsx`, collector into `dev-docs/roundtrip/*-sdk55-vendored-nested.jsonl`):
  - iOS: 23/23 byte-identical to `*-sdk55-enriched-1.3.0.jsonl`;
  - Android: 23/23 byte-identical;
  - web: 16/16 byte-identical.

  The extra entries are notes created since the baseline. **Opening an existing note can't rewrite it.**
- **Web:** the toolbar's Bulleted list, then Indent on "Apples" stored `<ul><li>Fruit<ul><li>Apples</li></ul></li></ul>`, and that survived save and reload (it's in the round-trip log).
- **iOS Simulator:**
  - Indent nested "hello" under "xxx", and Outdent became available (depth 1 reported).
  - Return made a nested item. **Return on the empty nested item outdented it one level, as in Apple Notes.** Return again left the list.
  - After `simctl terminate` and a relaunch, the structure was intact.
- **Android `notes_b`:**
  - The note nested on iOS synced and rendered nested.
  - Outdent, then Indent, on "hello" both work, and the bar shows the list controls.

**Not run:**
- Tab and Shift-Tab on web. They're wired (`listTabShortcuts`), but automated typing doesn't trigger editor key handlers.
- A nested checklist on a device. It's covered by web jest and the C tests only.
- iPad hardware-keyboard Tab.
- Watching Android for flicker by eye. The editor is `flex: 1` and doesn't resize as you type.


### Stage 20, after review: "indent puts text on the wrong line, and drops letters" (2026-12-02)

Adam reported this from iOS and web while typing. There were three causes, and only one was about nesting itself.

- **Web: a nested list sat beside its item, not below it.** "Fruit · Apples" on one row made Indent look like it moved the wrong line. Each item is a flex row, and the nested list now wraps onto its own line (`EnrichedText.css`).
- **Web: native HTML left a trailing space on the parent item.** Pretty-printed `<li>xxx\n<ul>` read as "xxx ", and would have been saved that way on the first web edit. Fixed in `trimNestedListWhitespace` (htmlNormalizer, used by the editor input and the read-only view), with jest tests. Both web fixes are patch `0004`.
- **iOS and Android: two devices with the same note open corrupted it.** This is the real cause of the wrong lines and lost letters.
  - The native edit gate was unarmed, so a phone saved every remote version its editor displayed as if it had been typed there.
  - The upload merge (`mergeBody`) then replayed the other device's edits onto a server copy that already held them, producing spliced HTML (`</ul>\n<</literifgh</p>` was caught in the log).
  - Each echo reloaded the other editor mid-typing: the caret jumped to the end, so the next Outdent hit the last line, and text was trimmed. Adam's stray `asas>` and `/li>` lines are leftovers of this.
  - Fixed in `RichEditor` with `isRemoteRendition` (`lib/notes/editGate.ts`): change events within 600 ms of applying a remote version aren't saved. A key press or toolbar button ends the window early. See the Decisions Log.

**Run:**
- **Before the fix, logged on both sides:** an iOS keystroke led to "SAVE on android", then an iOS reload and "SAVE on ios", every time.
- **After the fix, both apps relaunched clean with the note open on both:** a 7-step iOS burst (Return, type, Indent, Return, type, Outdent, type) gave 21 saves, all from iOS and none from Android. Android showed the same structure ("Oranges" nested, "Limetree" outdented). The only Android save was the existing save that happens when a phone opens a note.
- **Round trip with the new nested fixtures `fx-16`–`fx-19`** (`dev-docs/roundtrip/*-sdk55-vendored-echo-fix.jsonl`):
  - iOS and Android: all four byte-identical to their seed, and every note matches the checkpoint logs except the test note edited during this work;
  - web: all four clean, with no stray space.
- **Library clone:** jest 487/487, typecheck clean.
- **App:** tsc clean, 371/371 tests (4 new `isRemoteRendition` tests), lint 0 errors.
- **Web, real keystrokes:** Tab and Shift-Tab nest and un-nest. That closes the "not run" item above.

**Left as is:**
- The note "iOS rule check" (dev stack) still holds damage from before the fix: `asas>`, `/li>`, "xx", and lost nesting.
- `mergeBody` still splices HTML as text when two devices *genuinely* edit at once. That's a known MVP limit, now much rarer because devices no longer echo. It's not scheduled.
- An item whose text is only a space, followed by a nested list, is flattened on web load. This is pre-existing and rare.

### Dashed lists, and Settings → Bullets removed (2026-12-03) · branch `stage-20b-dashed-lists`

**Built:**
- **Vendored editor, patch `0005`:** a fourth list kind, `dashedList`, stored as `<ul data-type="dash">`, on iOS, Android, web and the C normaliser. See `VENDORED.md`.
- **App:**
  - `- ` makes a dashed list (`LIST_SHORTCUTS`) and `* ` a dotted one;
  - Dashed List is live in the desktop and web `Aa` panel and the iPad panel (it was `UNSUPPORTED`);
  - Markdown maps `- ` to dashed and `* ` to dotted, both ways;
  - Settings → Appearance → Bullets is gone.

**Run, and what it showed:**
- **Library clone:**
  - `yarn typecheck:lib` exits 0;
  - jest 498/498, including 11 new tests in `dashedLists.test.tsx`;
  - the C parser tests pass 214/214 checks, including `DashedListsKeepTheirKind`.
- **App:** `npx tsc --noEmit` is clean; `npm test` 378/378; `npx expo lint` 0 errors (8 warnings, unchanged).
- **Native builds:** `pod install`, then `xcodebuild` BUILD SUCCEEDED; `gradlew :app:assembleDebug` exits 0. Both installed over the existing apps; no wipe.
- **Round trip against the Stage 20 baselines (`*-sdk55-vendored-echo-fix.jsonl`):**
  - iOS: 35/35 identical.
  - Android: 34/35. The exception is "iOS rule check", edited after the baseline, which comes back identical to its own stored HTML.
  - Web: 23/23.
  - New fixture `fx-20-dashed`: returns byte for byte on both phones, with the same structure on web.
  - Logs: `dev-docs/roundtrip/*-sdk55-vendored-dashed.jsonl`.
- **iOS Simulator, typing:**
  - `- ` makes dashes; Enter continues; Enter on an empty item leaves the list; `* ` then gives dots.
  - Indent works. Relaunching shows the same structure.
  - Android opened the same note with the dashes, lined up with the dots, and didn't rewrite it (its "modified" time stayed 09:24).
- **Web:**
  - `- ` and `* ` were driven through ProseMirror's own text-input hook. The pane's injected typing bypasses shortcuts entirely: `* `, which shipped in Stage 18, fails the same way.
  - Tab nests a dashed item.
  - The `Aa` panel's Dashed List switches a dotted item to dashed, and it joins the adjacent dashed list.
- **Settings → Appearance (iOS):** no Bullets row; Dark Mode and Theme unchanged.

**Found, not fixed:**
- **Words lost after the editor rewrites a line, iOS only (investigated 2026-12-03, not fixed).**
  - **When:** words typed within about half a second of a keystroke that the editor handles itself are lost. Seen after the `- `/`* ` shortcut ("red one two three" became "red three") and after Return out of the title ("plain one two" became "plain"). Typing with pauses of about half a second or more lost nothing, and neither did a plain line with no style change. Android, given the same `adb` burst, kept every word.
  - **Mechanism:** native log of `shouldChangeTextInRange`. After the shortcut, iOS autocorrect believes the word being typed started at the beginning of the line. At each later space, instead of inserting it, the keyboard sent "replace `red one` (16,7) with `red`". The cause is the handler chain in `EnrichedTextInputView.mm` (`shouldChangeTextInRange`). Each handler rewrites `textStorage` itself and returns `NO`, so the keyboard's word bookmark goes stale. A slow typist gives the keyboard time to resync; a burst doesn't.
  - **Ruled out by measurement:**
    - our JS: freezing style-state re-renders, or pinning the bar order, still lost words;
    - `applyRemote`/`setValue`: "red two" was never a saved state, so it can't be a revert;
    - calling `inputDelegate textWillChange/DidChange` after the handlers: no change.
  - **Open:** whether human typing speed on a real iPhone hits the window. Every reproduction so far used the simulator's injected typing.
  - The no-phone-dashed-button question is settled: Adam decided no button.
- **Return on an empty list item, right after reopening a note and tapping into it, did nothing** (seen twice on iOS). **Not reproduced (2026-12-04, `editor-polish`)** in 5 variants: an item just made; reopen then tap; restored by Undo; an item made on Android and synced; the on-screen keyboard. Return left the list every time. A tap made the instant a note opens can fail to focus the editor, and Return then does nothing, which matches the report. Closed unless it's seen again with the caret visibly in the item.
- **The cursor line can sit behind the format bar** once the note is longer than the space above the keyboard ("lime one two" was hidden under the bar). **Fixed (2026-12-04, `editor-polish`):** the editor floats under the bar, and a text view only keeps the caret inside its own frame. A spacer as tall as the keyboard plus the bar now ends the editor at the bar's top edge (`RichEditor`, with `FormatBar` reporting its height). Checked on the iOS Simulator with the on-screen keyboard: Return Return x stays above the bar; with the bar expanded, typing brings the line above the panel; with the keyboard down, the editor is full height again. Android emulator (floating keyboard, which reports a height of 0 while counted as shown): Enter Enter m stays above the bar, and text is clipped at the bar's edge. That case first showed text running under the bar, because the inset subtraction keyed off the keyboard height; it now keys off `keyboardShown`, the signal NoteEditorPane pads by.

**Not run:**
- Markdown export and import from the app UI. It's covered by unit tests in both directions.
- Theme sync after the settings change.

## Stage 21: Undo / redo (spike first)

Measure two routes and escalate with a recommendation:
1. the native text view's own undo: iOS `UITextView` has one, Android
   `EditText` does not;
2. a JS stack of (HTML, selection) snapshots, restored with `setValue` and
   `setSelection`.

### Spike results (2026-12-04, branch `spike/undo`)

**Prototype on the branch:**
- `lib/notes/undoHistory.ts`, a pure snapshot stack with 8 tests.
- `RichEditor.tsx`: change events record, toolbar actions mark steps, and the handle gains `undo`/`redo`.
- `NoteEditorPane.tsx`: the phone's Undo is live, and Redo appears once something has been undone.

**A. iOS system undo is already live** (⌘Z on a hardware keyboard, shake, three-finger swipe).
- **Safe:** in 2 scenarios, no crash and no wrong text. UIKit empties its stack whenever the editor rewrites text itself, instead of keeping stale positions.
- **Shallow:** it undoes only the last run of typing. It never goes past a `- ` shortcut, a Return the list code handles, or a toolbar action, and Redo came back empty.
- Undoing *was* saved: it survived a relaunch.

**B. Route 1 (a native undo command):** not built. A button would call the same `undoManager` that ⌘Z drove in A, so it would inherit the same shallowness. Android has no equivalent, so this route always needs route 2 as well.

**C. Route 2 (snapshot stack), measured:**

| Check | iOS sim | Android emu | Web |
|---|---|---|---|
| Undo text / bold / list shortcut, one step each | ✅ | ✅ (text) | not wired, see D |
| Caret or selection restored | ✅ (the "item" selection came back exactly) | ✅ | — |
| Redo, and Redo hidden until needed | ✅ | ✅ | — |
| Undone or redone state saved (relaunch) | ✅ | not checked | — |
| 40-line note: no scroll jump, no visible delay | ✅ | not checked | — |
| Undo dimmed at the first version | ✅ | ❌ one phantom step: the editor's opening emission is recorded as an edit (native has no gate); undoing it re-applies the opening version | — |

**D. Web:** Tiptap's History extension already gives ⌘Z/⇧⌘Z there.
- Measured in the page: `setContent`, which our `setValue` uses, **is recorded in Tiptap's history**.
- **Bug that exists today:** on web, ⌘Z right after a remote edit is applied undoes the other device's edit, and the result is saved.
- A snapshot stack on web would also fight Tiptap's history.

**Not measured:**
- a held remote edit arriving during an undo;
- timing beyond "no visible delay";
- iPad, desktop, and Android persistence.

**Recommendation (escalated to Adam):**
- the snapshot stack on iOS and Android;
- Tiptap's own history on web, with the library's web handle exposing `undo`/`redo` for the buttons and `setValue` marked "not undoable";
- history per open note, cleared when a remote edit is applied.


### Build checkpoint (2026-12-04): undo/redo on every platform

**Built** (decisions: Decisions Log, 2026-12-04):
- **Phones:**
  - `lib/notes/undoStore.ts` keeps each note's snapshot history in a module-level map (50 most recent notes), so it survives leaving and reopening a note until the app closes.
  - `resumeOrReset` drops the history if the note changed while you were away.
  - The opening window adopts the editor's mount emissions instead of recording them, which fixes the Android phantom step.
- **Web:**
  - Vendored patch `0006`: the instance gains `undo`/`redo`/`canUndo`/`canRedo` over Tiptap's history.
  - The opening content and `setValue` are kept out of that history (`addToHistory: false`). This fixes the live bug where ⌘Z undid another device's edit.
  - The app routes the Undo/Redo buttons there on web.

**Run:**
- `tsc` clean; 394/394 app tests (16 for undo); lint 0 errors; library jest 501/501 (3 new web undo tests).
- **iOS Simulator:**
  - Undo dimmed on open and after focusing.
  - Edit, leave the note, open another, come back: Undo still lit and reverts the edit; Redo appears.
  - Relaunch: Undo dimmed.
- **Android emulator:**
  - Undo dimmed after opening and focusing.
  - One edit, then one undo, then Undo dims: the phantom step is gone.
- **Two devices** (Android edits "Undo test" while iOS has an undoable edit there): iOS applied "Y Z" and its Undo dimmed. The remote edit can't be undone away.
- **Web** (browser pane, phone width):
  - opening isn't undoable (`can().undo()` false, where the spike found true);
  - an edit, then the nav Undo button, reverts it; Undo dims and Redo appears.
- **Web round trip:** all 20 fixtures identical to `web-sdk55-vendored-dashed.jsonl`, and all 5 account notes rendered equal to stored.

**Not run:**
- **iOS/Android round trips.** No native content-path change: the native library gained only no-op methods, and the app changes touch history, not saving.
- iPad and desktop width: ⌘Z there is Tiptap's or the OS's; no buttons.

**Known:**
- iOS's own shake/⌘Z undo stays live alongside ours. It's safe (spike, part A), and its result is recorded as a normal edit.
- On web, undo after a remote edit can still reach your own earlier steps, mapped through it; it can never remove the remote edit. Phones clear the history outright. Kept by decision (Decisions Log, 2026-12-04 follow-up).
- A remote edit being applied scrolls iOS to the end (`setValue` places the cursor there). This predates Stage 21. **Fixed on iPhone (2026-12-04, `editor-polish`):** the caret goes back where it was, and a typed letter lands there. The view scrolls only as far as needed to show the caret, so the caret line can end up at the top edge. Android is unchanged by decision; see the Decisions Log (caret after a remote edit).
---

## Release 0.2 to live (2026-12-08 / 09)

**Outcome:** live runs 0.2.0. The Galaxy S21 and the iPad are both signed into Adam's account, with the same 23 notes. The account has a new recovery code, saved to 1Password. Branches: `release-0.2` → `ios27-scene-lifecycle` → `recovery-options` (each stacked on the one before).

**What ran, in order:**
1. **Server.**
   - `supabase db push` for stage 15b: account deletion.
   - The `account-deletion` function deployed, the purge secret set, and the Vault entries checked against it with a test call (`200 {"purged":0}`).
   - Cron set to run daily at 03:17 UTC.
   - PowerSync sync streams v8, with `user_account_deletion`.
2. **Snapshot of live** before any device connected: `~/React/notes-apk/backups/live-2026-12-08.sql`, outside the repo. Delete it once this settles.
3. **Rehearsal on live**, with the throwaway account on the iPhone 17 simulator: signed in by link, created and edited a note, requested deletion, cancelled, requested again. The account purges on 2027-01-07.
4. **Link sign-in**: live's stock email is a link, and the app now accepts it (Decisions Log).
5. **Phone, 0.2.0 APK.** It had been signed out, and at sign-in asked for a recovery code that was lost.
6. **iPad.**
   - First revived by reinstalling over the old app.
   - The iOS 27 build crashed at launch until the app adopted the scene lifecycle (Decisions Log).
   - It came back signed in, with the key still on it.
7. **Recovery options** (Decisions Log): migration `20261208120000_recovery_options.sql`, then `db push` to live.
   - The phone linked to the account by scanning the iPad's QR code.
   - The iPad then issued a new recovery code; the server accepted it (`POST /rest/v1/rpc/replace_recovery_wrap 204`, 10:59:45).
8. **The phone's first sync took about 45 minutes**, 09:37 to 10:23. Read off the logs:
   - PowerSync downloaded 50 operations at 09:37:56, but held them back until the phone's upload queue had emptied.
   - That queue held two months of offline edits. Saving as you type queues every change, and adoption re-encrypted every note on top.
   - Each queued change re-uploaded the whole current note: one read, then a conditional write. The rate was about 1.4 per second (Supabase API log).
   - There was no error at any point. Issues showed nothing because nothing failed.

**Verified:**
- **Every build** was checked for the live address present and the dev addresses absent:
  - simulator build at `acf3245`;
  - APKs at `acf3245`, `6742203` and `01fb198`;
  - iPad builds at `8a83482` and `6742203`.
- **Phone signing certificate** unchanged (`f07d7219…a120`), and the first-install date kept on every upgrade.
- **Both devices** show 23 notes, and Issues is empty on the phone.
- **Live:**
  - the API log shows a `42501` for signed-out callers on `device_links` and on `reset_account_encryption`;
  - Postgres logs show the one expected `23505` on `folders_one_skills_per_user` (the phone's own Skills folder);
  - the PowerSync log shows `write` checkpoints 17, 18 and 19 for the phone once its queue drained.

**Fixed along the way** (all committed):
- An account switch now clears pending key steps.
- Adoption re-encrypts folder names.
- Every upload failure reaches Issues (`01fb198`): before, failures on folders, settings or `complete()` retried silently.

**Deferred, with the stage that picks each up:**
- **Coalesce queued uploads per note: done 2026-12-09** (Decisions Log, "Uploads coalesce"). Measured on the iOS 27.2 simulator against dev, 10 offline saves to one note, uploaded once Kong (dev's API gateway) came back: 10 `GET` + 10 `PATCH` before (`6742203`), 1 + 1 after.
- **Expo SDK 58 upgrade** → next iteration. It removes `plugins/withSceneLifecycle.js`.
- **Custom SMTP** → before live is opened to anyone else (the link sign-in entry).
- **Not yet exercised:**
  - Google sign-in under the scene lifecycle;
  - the parked "Check your email" screen reappearing over the recovery-code screen. It wasn't seen again on 0.2.0 at `6742203` and later, but wasn't retested on purpose.

## Web: the email sign-in link must land in the web app (added 2026-12-09) · done, branch `web-email-link`

**Problem (found in the sign-in polish, `dev-docs/design/sign-in-2026-12/README.md`, "For you to decide" #3):**
- On web, `app/enable-sync.tsx` calls `signInWithOtp` with no `emailRedirectTo`.
  - This is deliberate (commit `acf3245`): "Web has no hosted app on live, so it keeps the project default".
- GoTrue therefore falls back to `site_url`, which is `notes://` on dev (`supabase/config.toml`) and on live.
- So a link requested from the browser opens the native app, or nothing on a desktop. The web app never receives the session.
- Measured on dev 2026-12-09: the Mailpit link for a web request had `redirect_to=notes://`.
  - Opening the same token fragment on `http://localhost:8081/` by hand signed the web app in and reached the unlock screen.
  - So the web side already consumes the session; only the redirect is wrong.

**Fix:**
1. **Web sends its own origin.** `emailRedirectTo` is the web `REDIRECT_TO` (`lib/auth/oauth.web.ts`), as Google sign-in on web already does.
   - The `Platform.OS === 'web' ? undefined` branch goes; `enable-sync.tsx` imports one `REDIRECT_TO` per platform.
   - Resend uses the same call, so it follows.
2. **Every stack allows that origin.** GoTrue silently swaps a redirect it doesn't trust for `site_url`.
   - So each web origin must be in the stack's redirect allow-list, with a `/**` wildcard so the web base path matches.
   - **Dev** (`supabase/config.toml` `additional_redirect_urls`): add `http://localhost:8081/**` (Metro web). 8102 and 8130 are already there. Restart the dev stack's auth container.
   - **Self-host** (`selfhost/`): its auth env's redirect allow-list gets the self-host web origin. Read `docs/two-stacks.md` first.
   - **Live:** the dashboard's Auth → URL Configuration → Redirect URLs gets the live web origin, if and when web is hosted for live.
     - Until then live web keeps today's behaviour, and the plan says so.
3. **Test:** a pure function that picks the redirect per platform, so nobody reintroduces the `undefined` branch unnoticed.
4. **The code path on web:** `EXPO_PUBLIC_EMAIL_CODE` already covers it; nothing changes there.

**Checkpoint (dev, web build at phone width in the browser pane):**
- Request a link from the web app.
- The Mailpit email's `redirect_to` is the web origin.
- Opening the link in the browser lands signed in on the new-device unlock screen, or on "Save your recovery code" for a new account.
- iOS still gets `redirect_to=notes://`: request on the simulator and check its email too.
- Tests, `tsc` and lint clean.

**Needs Adam:**
- Only for live: the dashboard Redirect URLs edit, and the decision whether live web is hosted at all.
- Dev and self-host need nothing from you.

**Localhost and live:** never add `localhost` to live's allow-list to make a local rehearsal work.
- An emailed link carries the account's session tokens. Allowing localhost would hand them to whatever runs on that port on any machine that opens the link.
- A web build pointed at live but served from localhost therefore gets `notes://` links. That is expected, not a regression.
- Rehearse live web from its real domain.

**Done (2026-12-09):**
- **Code:**
  - `lib/auth/webRedirect.ts` builds the web return address; Google (`oauth.web.ts`) and the email request share it.
  - `enable-sync.tsx` now always sends `emailRedirectTo: REDIRECT_TO`, the per-platform constant.
- **Dev:** added `http://localhost:8081/**` to `supabase/config.toml`. It applies at the next `supabase start`; 8102 was already allowed.
- **Self-host:** `.env.example` spells out the origin-with-wildcard entry. The compose file already reads `ADDITIONAL_REDIRECT_URLS`.
- **Verified:**
  - 529/529 tests, 4 of them new in `tests/webRedirect.test.ts`.
  - `tsc` clean.
  - Web build on `localhost:8102`: a request for `web-link@example.test` produced a Mailpit link with `redirect_to=http://localhost:8102/`.
  - Opening that link in the browser landed in the web app, with the hash consumed, on "Save your recovery code".
- **Not run:**
  - A fresh iOS request. The signed-in simulator can't reach the sign-in sheet without the menu, which takes a gesture-handler tap the simulator can't send.
  - Native builds send the same `{ emailRedirectTo: REDIRECT_TO }` as before, with `REDIRECT_TO = 'notes://'` (`lib/auth/oauth.ts`).
- **Live:** unchanged until web is hosted there. Then its origin goes into the dashboard's Redirect URLs.

## Release 0.2.1: close iteration 3 (2026-12-09) · branch `release-0.2.1` · phone installed; iPad goes straight to 0.2.2

**Why:** the devices are on 0.2.0. Main has since gained upload coalescing, the sign-in polish and the web link fix. Installing also settles the two checks the 0.2 release left unexercised:
- Google sign-in under the scene lifecycle;
- the double "Check your email" screen, fixed on dev and never seen on a live build.

**What changes for the devices:** `app.json` version 0.2.0 → 0.2.1. No migration and no sync-config change, so live's server is untouched.

**Builds (prepared in advance, both against live):**
- **APK:** `eas build --platform android --profile live --local`, with brew `openjdk@17` and `ANDROID_HOME` set. Output: `~/React/notes-apk/open-notes-live-<sha>.apk`.
- **iPad:** `npm run ios:live` at install time. The compile is warmed beforehand with the same live env, so the run with the iPad plugged in only signs and installs.
- **Checked in each build:**
  - the live Supabase and PowerSync addresses are present;
  - no `127.0.0.1` or `localhost:54321`;
  - `EXPO_PUBLIC_EMAIL_CODE` compiles to false.

**Install (needs Adam's hands):**
1. **Phone:** plugged in and unlocked.
   - `adb install -r` over 0.2.0. It keeps sign-in and data, and the signing certificate must match `f07d7219…a120`.
   - Check: notes still there, Issues empty, the menu shows the new account row.
2. **iPad:** plugged in and trusted. `npm run ios:live` re-signs and installs, which also resets the 7-day clock.
   - Check: it opens; notes still there.
3. **Google under the scene lifecycle:** on the iPad, sign out, then sign in with Google (Adam picks the account). Any device that needs a fresh sign-in then needs the recovery code from 1Password, or a link from the phone (QR).
4. **The double screen on a live build:** covered by step 3's sign-in. After the redirect, only the key screen or the note list should show, never the sign-in sheet again.

**Release:** a GitHub release `v0.2.1` with the APK, as for 0.2.0, only on Adam's go.

**Builds made (2026-12-09, at `0726874`):**
- **APK** `~/React/notes-apk/open-notes-live-0726874.apk`:
  - versionName 0.2.1;
  - certificate `f07d7219…a120`, unchanged;
  - bundle has the live Supabase and PowerSync addresses and no `127.0.0.1:54321` / `:8080`;
  - the build loaded `EXPO_PUBLIC_EMAIL_CODE` from the live profile.
- **iPad** `ios/build/Build/Products/Release-iphoneos/Notes.app`, compiled for a generic device, team `CSQF3NV289`: version 0.2.1, live address present, dev absent.
  - **Gotcha:** `ios/` is generated and gitignored, and `scripts/ios-live.sh` only re-runs prebuild when the scheme name changes. So a version bump in `app.json` did not reach `ios/Notes/Info.plist`, and the first build said 0.2.0.
  - Fixed by setting `CFBundleShortVersionString` to 0.2.1, which is what prebuild writes.
  - Next time, run `npx expo prebuild --platform ios` after a version bump.

**Installed (2026-12-10):**
- **Phone (Galaxy S21):** `adb install -r` over 0.2.0 succeeded, and Android reports versionName 0.2.1. Notes opened on the last note, with its content intact and no crash in logcat. Adam checks the menu row and Issues.
- **iPad:** not installed. Adam asked for swipe to indent and more the same morning, and those need new native builds, so the iPad goes straight to 0.2.2. That saves one re-sign.

## Release 0.2.2: swipe to indent, smaller bullets, "Account & Devices" (2026-12-10) · branch `lists-swipe-and-account` (off `release-0.2.1`) · installed on both devices; Adam's on-device checks pending

**What's in it:** see the Decisions Log, 2026-12-10. It includes vendored editor patch `0008`, which is native, so this needs new builds; a JavaScript update over 0.2.1 isn't enough.

**What changes for the devices:** `app.json` 0.2.1 → 0.2.2. No migration and no sync-config change, so live's server is untouched.

**Builds (both against live, the same way as 0.2.1):**
- **iPad:** `npx expo prebuild --platform ios` first, so the version reaches `Info.plist`, then a warm Release compile. `npm run ios:live` with the iPad plugged in only signs and installs.
- **APK:** `eas build --platform android --profile live --local`.
- **Checks:** the same as 0.2.1, plus versionName/CFBundleShortVersionString 0.2.2 and an unchanged signing certificate.

**Install (needs Adam's hands):**
1. **Phone:** `adb install -r` over 0.2.1. Check:
   - a swipe right on a list item nests it, and left un-nests it;
   - the dots are smaller;
   - — sits next to • in the format bar;
   - the menu says "Account & Devices".
2. **iPad:** plugged in and trusted, then `npm run ios:live`. **The iPad is the first real-finger test on iOS**: swipe a list item while reading, then while editing.
3. **Google under the scene lifecycle, and the double screen:** carried over from 0.2.1. On the iPad, sign out, then sign in with Google, with the recovery code or the phone's QR ready.

**Release:** GitHub `v0.2.2` with the APK, only on Adam's go.

**Builds made (2026-12-10, at `283991c`):**
- **APK** `~/React/notes-apk/open-notes-live-283991c.apk`:
  - versionName 0.2.2;
  - certificate `f07d7219…a120`, unchanged, so `adb install -r` over 0.2.1 works;
  - live Supabase and PowerSync addresses present, no `127.0.0.1:54321` / `:8080`;
  - the live profile's env loaded, including `EXPO_PUBLIC_EMAIL_CODE`;
  - the native swipe (`listSwipeNesting`, `nestListAt`) is in the dex.
- **iPad** `ios/build/Build/Products/Release-iphoneos/Notes.app`: CFBundleShortVersionString 0.2.2 (prebuild ran first, so the 0.2.1 gotcha didn't recur), team `CSQF3NV289`, live address present, dev absent.
**Installed (2026-12-10):**
- **Phone:** `adb install -r` succeeded, and Android reports versionName 0.2.2. The phone was locked, so I didn't launch the app; Adam checks it.
- **iPad:** `npm run ios:live` signed and installed it, and `devicectl` reports version 0.2.2. That restarts the 7-day signing clock.
- **Still Adam's to check:**
  - a real-finger swipe on both devices, while reading and while editing;
  - the bullets, the dashed list in the bar, and "Account & Devices";
  - Google sign-in and the double-screen check on the iPad.
- **GitHub release `v0.2.2`:** published with the APK (Adam, "do 3").
- **Disk:** the Mac was down to 4.9 GB free before these builds. Adam approved clearing old Xcode device symbols, two unused emulators, old APKs and download caches, which brought it to 32 GB.

## Release 0.2.3: the flattened-note fix (2026-12-10) · branch `merge-guard`

**Why:** 0.2.2 flattened Adam's to-do note. The cause and the three fixes are in the Decisions Log, 2026-12-10.

**Builds at `7916b2b`, both against live:**
- **APK:** versionName 0.2.3, certificate `f07d7219…` unchanged, live addresses only. The new merge's Issues message is in the bundle, and no debug logging.
- **iPad:** CFBundleShortVersionString 0.2.3, with the same checks.

**Installed:**
- phone: versionName 0.2.3;
- iPad: `devicectl` reports 0.2.3.

**Release:** GitHub `v0.2.3` with the APK (Adam: "yes"). It replaces 0.2.2, which has the bug.

## Release 0.2.4: today's look (2026-12-11) · branch `release-0.2.4`

**What's in it:**
- lime as a light tint with normal text;
- the stronger lime-400 at 50% on the sign-in buttons;
- the signed-out menu row "Sync", with a red crossed-out cloud.

All are in the Decisions Log, 2026-12-10 and 2026-12-11. JavaScript and styles only; no native change.

**Builds at `b6d24dc`, both against live:**
- **APK:** versionName 0.2.4, certificate `f07d7219…` unchanged, live addresses only. `bg-lime-400/50` and `CloudOff` are in the bundle, and no debug logging.
- **iPad:** CFBundleShortVersionString 0.2.4, with the same checks.

**Installed:**
- phone: versionName 0.2.4;
- iPad: `devicectl` reports 0.2.4.

**Release:** GitHub `v0.2.4` with the APK (Adam: "release").

**Next:** the device checklist (iteration-4 plan, "Pending device tests").

## Out of scope for iteration 3

Listed so these don't evaporate:
- tables and attachments;
- a font selector in Settings (only open-licence fonts, never SF Pro);
- the three "Coming soon" themes (Glass, Cosmic, Horizon);
- Apple sign-in, which needs credentials;
- notes.casa hosting, paused on the server question. Branch
  `notes-casa-subdomains` stays unmerged until the site is live.

### Investigation (2026-12-04, branch `android-remote-ime`): duplicated and lost words between two devices

**Started as:** "Android types a word twice after a remote edit" (Decisions Log, 2026-12-04, caret after a remote edit). **The cause is not Android's keyboard or the caret fix.** It's the three-way merge's ancestor (`note_sync_base`) falling out of step with the open editor, and it affects both platforms.

**Measured** (iOS Simulator + `notes_b` emulator, dev stack, note "Undo test"; temporary `console.log`s in `uploadNoteEntry` and `refreshSyncBaseIfSettled`, since removed):
- **With the Android caret restore OFF** (today's main): Android typed " zz", iOS typed elsewhere, and the result was "zz zz". The duplicate happens without the caret fix.
- **With fresh app processes on both devices:** three runs of remote edit then local edit merged cleanly. Every upload logged `clean`, with the ancestor equal to the server.
- **Alternating edits 1–2 s apart:** iOS uploaded `{"base":"…xx ww","local":"…xx","server":"…xx ww"}`, outcome `clean`. iOS's text didn't contain Android's " ww"; because base equalled server, `mergeBody` returned local, and **Android's edit was overwritten**. A later Android keystroke happened to restore it.

**Mechanism:** `refreshSyncBaseIfSettled` (`lib/powersync/db.ts`) sets the ancestor to the note's database row whenever the upload queue is empty. The open editor can be on a different version from that row: `RichEditor` holds remote edits back while you type (`pendingRemoteRef`), and it saves its own in-memory text.
- **Ancestor newer than the editor's text** (the hold case): the editor's next save reverts the other device's edit silently, because base equals server, so the merge is "clean".
- **Ancestor older than the editor's text** (a refresh skipped because the queue wasn't empty when the remote edit arrived): the diff from base to local contains the other device's edit, and it's replayed onto a server that already has it, duplicating the text. This is exactly the risk the comment on `refreshSyncBaseIfSettled` describes.

**Consequence for the Android caret decision:** its stated reason (the caret restore made the keyboard type a word twice) is not supported. The duplicate reproduced with the restore off. Whether to turn the caret restore on for Android is reopened.

**Not fixed.** The fix changes sync and conflict behaviour, so it's Adam's call.

**First fix attempt (2026-12-04, work in progress on `android-remote-ime`, not merged):** two changes.
- The editor merges at save time against the version it is showing (`lib/notes/editorWrite.ts`; `RichEditor` `onVersionAdopted` → `NotesLayout` → `updateNoteInDB(id, body, known)`).
- The upload ancestor is set at the first local write, in the same transaction.
- Unit tests pass (412/412).

Two-device run (5 alternating rounds about 1 s apart, logged):
- **iPhone:** every one of i1–i5 is present once.
- **Android:** the Alpha line ended as "wwva5 a5". a1–a4 are lost and a5 is doubled. The logs show two further causes the plan didn't cover:
  1. **The upload's read-merge-write is not atomic.** `uploadNoteEntry` SELECTs the server body, merges, then UPSERTs. Android and iPhone both read "…wwv" at almost the same moment. Android wrote "…wwv a1 a2"; iPhone's merge saw base == server and wrote its version without a1/a2 (`clean`). Two concurrent uploads, last write wins. A fix has to make the merge-and-write one server-side step (for example, a Postgres function that locks the row or checks a version). That's a schema/migration change.
  2. **Android's local row went backwards while it had unsent writes.** A save logged `row: "…wwv a1 a2"` after Android itself had written a3 and a4, with no upload in between. The editor merge then merged against that older row and dropped a3/a4. What rewrote the row isn't known yet. PowerSync is not supposed to apply downloads over pending writes.

  Also seen: a5 was typed before a4, because the test's Ctrl+Home / Down / End keys raced the caret restore on Android. That's a test artifact.

**Follow-up investigation (same day):**
- **PowerSync is ruled out as what rewrote Android's row.** Android's log shows `[PowerSync]: Could not apply checkpoint due to local data. Will retry at completed upload or next checkpoint.` It never applies downloads over unsent writes.
- **The suspect is the app's own upload write-back** (`connector.ts`, after `mergeBody`). When the upload's merge changes the text, it writes the merged body into the local row. That merge was computed from the local text read *before* the network round-trip, so anything typed during the upload is overwritten. This is from the code; a targeted log didn't fire in two attempts.
- **The WIP editor merge duplicated iPhone's own typing** ("j1 j2 j2"). The per-save bookkeeping of "which version is the editor's text built on" is fragile enough to get wrong on the first try.
- **Conclusion:** four interacting problems (the stale ancestor, the editor holding back a remote edit, the non-atomic server write, the non-atomic local write-back). Testing fixes one at a time on two devices isn't converging. Next: a deterministic two-device simulation in the unit tests that reproduces each failure, then a design that passes it, then devices.

**Simulation-first fix (same day, `android-remote-ime`, still not merged):**
- **`tests/syncSim.test.ts`:** two phones and a server. Downloads apply only with an empty queue. The model includes RichEditor's held snapshot, echo check and rendition timing.
  - Rule: every word ends up exactly once, everywhere.
  - Main's logic fails 4,802 of 5,000 random orderings, plus four named scripts, one per measured failure.
  - The fix fails 0 of 5,000. Removing any one part of it brings failures back (each part is load-bearing). The background refresh is harmless with the fix, so it stays.
- **Fixes in place:**
  - The server write is conditional on `updated_at` and retried; no migration (`connector.ts`).
  - The write-back replays typing done during the upload (`writeBackLocal`, `lib/sync/noteMerge.ts`).
  - The ancestor is set on the first local write (`updateNoteInDB`).
  - The editor merges on save (`editorWrite.ts`).
  - RichEditor reports the version it shows **when it applies it**. Waiting for the rendition lost the report if the person typed first, which duplicated the other phone's words. The simulation reproduced this: 859/5,000 with the old timing.
  - The caret restore is on for Android.
- **Device run** (5 alternating rounds, iPhone + Android, dev stack):
  - iPhone's words g1–g5: once each, on both phones.
  - The conditional write was seen working on the real server: Android's log has `cas 0 → 0 rows`, then `cas 1 → 1 row`.
  - **Not yet right:** Android duplicated some of its own words in the title ("f1 f2 f5 f4 f31 f2 f5 f4 f3"). Android's words also landed out of order, because the test's Ctrl+Home / End keys race the caret restore.
  - Not reproduced in the simulation, even with typing at random positions and bare repetitive words (0/3,000).
  - Remaining suspects: the editor's own serialisation differing from the stored HTML (the base for the editor merge), or that key/caret race. Open.

**Checkpoint (2026-12-04, `android-remote-ime`):** device verification after the fixes, with temporary logging on every merge decision (removed afterwards).
- **Three two-phone runs, all exact.** Every word appeared exactly once on both phones (UI dump on Android, screenshots on iPhone):
  - 5 rounds with Android's cursor placed once (h1–h5 / k1–k5);
  - 4 rounds with Android moving its cursor every round (m1–m4 / n1–n4);
  - 5 rounds started immediately after relaunching both apps, cursor keys every round (p1–p5 / r1–r5).
- **Merge paths exercised in those runs:** Android made merged saves and merged uploads; iPhone made plain saves and clean uploads. The upload write-back was a no-op in each case.
- **Earlier in this checkpoint:**
  - The conditional write was seen retrying on the real server (`cas 0 → 0 rows`, then `cas 1 → 1`).
  - A write-back replayed typing done during an upload (`typedDuringUpload: true, merged`).
- **Android cursor:** after remote edits, Android's next words landed at its cursor (in order, without moving it), confirming the restore on Android.
- **Single device:**
  - iPhone: opening "Fix check" made no save. Typing one letter made exactly one plain save and one clean upload, with no write-back.
  - Web: typing saved (the list time updated) with no new console errors.
  - The 21 `Unknown event handler property onResponder*` errors on web come from `NoteEditorPane`'s `panResponder.panHandlers`, which predates this branch.
- **Not explained:** the one earlier run where Android duplicated some of its own words ("f1 f2 f5 f4 f31 f2 f5 f4 f3"). Its logs weren't kept. It hasn't recurred in 3 runs, and the simulation shows 0 failures in 5,000 runs (plus 3,000 with bare repetitive words at random positions). It happened in the only run with server-write conflicts and mid-line insertions into very repetitive text. The remaining theory is diff-match-patch's fuzzy matching placing a hunk at a similar-looking spot. If it is seen again, the next step is to log the full merge inputs on that path.
- `npx tsc --noEmit` clean; `npm test` 424/424; lint 0 errors on the changed files. No server or schema change, so the live stack is untouched; `docs/two-stacks.md` needs no change.

**Android duplicate explained in the simulation (2026-12-05, branch `sim-char-typing`, tests only):**
- **The merge that produced it.** The run's logs survived in the session transcript. Feeding every typing state into `mergeBody` gives the observed title (`… d4 f1 f2 f5 f4 f31 f2 f5 f4 f3`) from one input shape only: a base holding round 1 **half-typed** (`… d4 f`), with both other sides already having all five rounds. The old model typed whole words in one step, so it could never produce that base.
- **Three behaviours added to `tests/syncSim.test.ts`**, each behind a switch:
  - typing a character per step;
  - key presses the keyboard doesn't report (typing inside the 600 ms rendition window is then adopted, not saved);
  - `refreshSyncBaseIfSettled` as it really runs: it reads the queue and the rows, then writes the ancestor in a **later** transaction with no re-check.
- **Results, 5,000 orderings each:**
  - character typing with an atomic refresh: 0 failures (now a test);
  - adding the split refresh: 1,270 failures, including duplicated words and fragments;
  - adding unreported key presses: 2,167, all lost typing, none duplicated.
- **Cause of the duplicates:** the refresh's late write puts the ancestor back to a row read before a local upload or a download. The next upload then replays the words in between. Pinned as `refreshRaceOwnWords` (a phone duplicates its own word: the Android shape) and `refreshRaceOtherWords`.
- **Second defect found:** a key press Android doesn't report, inside the window after a remote edit is applied, is never saved (`unreportedKeyPress`). Whether Android's keyboard reports key presses to `onKeyPress` is not yet measured on device. The 2026-12-05 save-on-open fix relies on the same signal.
- The known-bug tests assert that the bugs exist, and flip when the fixes land. `npm test` 437/437.
- **Fix (same branch):** the refresh is removed (Decisions Log, 2026-12-05). The race scripts stay as proof of the cause. The shipped model, with no refresh, passes 5,000 character-level orderings.
- **Measured on the Android emulator (Gboard, temporary logging, removed afterwards):**
  - `adb shell input text` / `keyevent`: `onKeyPress` fires ~5 ms before each change event.
  - Gboard inserting text (an emoticon, committed by the keyboard app): a change event with **no** `onKeyPress`.
  - Gboard's own backspace key: `onKeyPress` fires.

  So on Android, text typed on the on-screen keyboard closes neither the rendition window nor sets `personActed`. `unreportedKeyPress` is a real path: typing within 600 ms of a remote edit being applied is adopted and not saved. Gboard's letter keys weren't tested directly: the emulator's Gboard shows only its toolbar while a hardware keyboard is attached, and they would use the same text-insertion path as the emoticon. Every earlier two-phone run typed through `adb`, so none of them could see this.
- **Fix (same branch): redraws judged by their words** (Decisions Log, 2026-12-05). `sameWords` in `lib/notes/editGate.ts` decides both the remote-edit window and the opening rule. The simulation with no key presses reported passes 5,000 character-level orderings. With the window that ignored words, the scripted case loses the typing.
- **Two-phone check (dev stack, temporary logging removed afterwards):**
  - **Opening an iPhone-written note on Android, cold start:** the first save happened. The mount emission came 4,084 ms after opening on one cold start and 2,552 ms on another (872 ms warm), outside the 1 s opening window. With the words compared, the time limit had no job left, so it was removed. Re-checked: a cold restore at 2,552 ms made no save.
  - **First rounds in "Undo test": a regression of mine, found and fixed.** Android writes some characters as numeric references (`&#128512;` for 😀, `&#160;`) where iPhone writes the characters, and `sameWords` first decoded only `&#160;`. Every redraw of the other phone's edit then looked like typing, so both phones re-saved each other's versions. The constant concurrent writes made many merges, and the merge placed hunks on look-alike lines ("line 04 of filler text" for "line 06 …"). The result was duplicated words spread over lines 02–06. **"Undo test" on the dev stack is scrambled**; it is test data. Fixed by decoding every character reference, with tests for the measured cases. After the fix, both directions: the typing phone saved once, and the other logged only redraws.
  - **Five rounds in "Fix check" after the fix:** iPhone typed v1–v5 and Android inserted 😀 from Gboard. Both phones end with "plain😀 / red three a v1 v2 v3 v4 v5", each token once. Android's later emoji taps missed, because the panel closed after the first insert, so only one Android insert was exercised. No re-save loop. One Android save with no input of its own (17:26:56), probably a redraw arriving after its 600 ms window, was saved as an edit. It did not bounce back.
- **Still open:**
  - ~~The merge can place a hunk on a similar-looking line in repetitive text. This predates today; the re-save loop only made it frequent.~~ Resolved 2026-12-08: see the Decisions Log, "Edits merge at their exact place".
  - ~~A redraw that arrives after the 600 ms window is saved as an edit. It is harmless once (same words), but it uploads.~~ Resolved 2026-12-08: it was not a late redraw. See the Decisions Log, "A re-emission of the same document is not saved".
- **Android re-run, typing inside the window (2026-12-05, Gboard's full keyboard switched on for the test, then back off):**
  - **The window path was still not exercised on device.** Gboard's emoji panel closes when a remote edit is applied. Timing letter taps from the host missed the 600 ms window: three applies, and no change event inside a window in Android's log. That path stays covered by the simulation (5,000 orderings with no key presses reported) and the scripted test.
  - **New bug found: a remote edit applied while Gboard is composing a word garbles it.** Gboard keeps the word being typed as an open composition until a space or punctuation.
    - Android tapped q w e r t y u i, 1.7 s apart, while three iPhone edits were applied. Only "Sr" (on another line) and "IY" (before "red") survived, and an "S" was never typed.
    - Both phones show the same text, so sync agreed: the letters were lost or changed in Android's editor, before saving.
    - The same keyboard with no incoming edits: x z c v all appeared and saved, four saves.
    - The new window rule never ran (no `window` log line), so this does not come from it. `applyRemote` (`setValue`, then the caret restore) runs after 1.5 s without a saved edit. A paused, half-typed word is still an open composition, which `setValue` replaces under the keyboard.
    - Every earlier device run typed through `adb` (key events, no composition), so none of them could see it. Likely on main too. Not yet fixed or simulated.

**Investigation: typing lost when a remote edit is applied (2026-12-05, branch `android-composition`, temporary logging removed afterwards)**
- **Correction to the keyboard measurement above.** The vendored editor's `EnrichedTextInputConnectionWrapper` reports a key press for every `setComposingText`, and for a `commitText` of up to 2 characters. Gboard's letter keys therefore DO fire `onKeyPress`. The earlier test inserted `:-)` (3 characters), which is why none fired. Multi-character inserts still report nothing: swipe-typed words, autocorrect, voice, emoticons, paste. So the words-based redraw rule stays needed; its stated reason was too broad.
- **Traced on the emulator with Gboard's full keyboard.** Android typed "g h", paused while the iPhone typed " y1", then typed "j f" and a space.
  - The iPhone's edit was held while Android typed. The app applied it 1.7 s after "f" (`apply`).
  - 64 ms later the space arrived: the editor showed the OLD text + " " ("…ghjf ").
  - About 860 ms after `apply`, the native `setValue` landed with the iPhone's version ("…ghjf" + " y1"). **The space was overwritten and is lost on both phones.**
- **Cause.** `applyRemote` replaces the whole document (`setValue` → `setText`) with a version built before the person's latest keystroke. JS → native is asynchronous, so anything typed between the decision to apply and the native replace is wiped (here a 0.86 s gap). The 1.5 s idle check only makes that gap less likely; it cannot close it. The earlier garbling ("S", letters on the wrong line) fits the same race plus Gboard re-reading the replaced text. A full-text replace also drops Gboard's composition and closes its panels.
- **Not done:** a fix (this changes how remote edits reach an open editor), and the same check on iPhone, where `setValue` is also asynchronous.

**Fix: check-then-replace (2026-12-05, branch `android-composition`; Decisions Log, 2026-12-05)**
- **Built:**
  - vendored editor: `setValueIfText(value, expected, onResult)` on Android, iOS and web, plus the `onSetValueResult` event (patch `0007`, `VENDORED.md`);
  - `RichEditor.applyRemote` sends it on phones and does its bookkeeping only on `applied`. On refusal it holds the note's latest version and retries at the next pause.
- **Simulation:**
  - an unconditional late replace loses typing (scripted and random runs);
  - check-then-replace keeps every character in 5,000 orderings, with no key presses reported.
- **Found during device verification, and fixed:** a held edit was applied as the copy taken when it arrived. That copy predates the person's own later saves, so applying it briefly reverted their last letter ("zxcv" → "zxc", for about 2 s). The caret restore, diffing old against new, then jumped to the other device's insert (42 → 97). Phones now apply the note's live version when a held edit falls due; it already merges both sides.
- **Device runs:** Gboard's full keyboard on the emulator (setting switched on for the test, then back off), Android typing mid-word while the iPhone's edits arrive.
  - Round 1: every letter survived, with the brief revert above (before the live-version fix).
  - Round 2: invalid as a test; the keyboard had moved and my taps hit other keys. Even so, all five taps and the iPhone's word landed once.
  - Round 3: traced the stale held copy (above).
  - Round 4, with the fix: the first replace was **REFUSED**, because a space was typed between send and landing. The retry applied the live note ("uiop " plus the iPhone's "z4"), and the caret stayed put (48 → 48).
- **iPhone:** applied Android's " n9" by check-then-replace while typing "z5 z6 z7". The caret moved by exactly the inserted length (117 → 120). Both phones end identical, every token once.
- **Web:** typing saves ("Dash test" moved to Today); no new console errors.
- **Builds:** `pod install` and `xcodebuild` BUILD SUCCEEDED; `gradlew :app:assembleDebug` exits 0 with Homebrew's OpenJDK 17. Both installed over the existing apps; no wipe. `npx tsc --noEmit` clean, `npm test` 450/450, lint 0 errors on the changed files.


---

### Stage 18 checkpoint (2026-12-02)

- **Static checks:** `npx tsc --noEmit` clean; `npm test` 352/352 (the new `tests/editingRules.test.ts` adds 6); `npx expo lint` 0 errors.
- **Verified on devices:**
  - First line is a Title in a new note: Android, iOS and web.
  - Title again after clearing: Android.
  - `* ` starts a bulleted list: Android and iOS.
  - Enter on an empty item leaves the list: Android and iOS.
  - Android Back steps out of Settings → Data, then closes Settings, and the app stays open.
  - Escape closes Settings on web.
- **Not verifiable by automation:** list shortcuts on **web**. The web editor runs them on ProseMirror's `handleTextInput`, which automated text insertion does not trigger; even `- `, which works for a person, didn't convert. Our list does reach the plugin (`getTextShortcuts`). This needs one real keystroke check by Adam.
- **Apple Notes test folder** deleted after the spec was recorded; its 8 notes are in Notes' Recently Deleted.

## Decisions Log

### 2026-12-02 — Expo SDK 55 first, then editor 1.3

- **Decision:** upgrade Expo SDK 54 → 55 (RN 0.81 → 0.83) as its own stage,
  then move the editor from 1.1.1 to 1.3.0.
- **Reasoning:** editor 1.2+ requires RN ≥ 0.82. SDK 55 is the smallest hop
  that satisfies that. Going straight to SDK 58 (RN 0.88) means four SDKs of
  breaking changes at once.
- **Consequence accepted:** a stage that delivers no visible feature, plus a
  full device pass on every platform. Later SDKs remain a separate, optional
  step.

### 2026-12-02 — Apple Notes is the reference for editing behaviour

- **Decision:** where the editor's behaviour is in question, Apple Notes'
  behaviour is the answer. It is captured from macOS Notes, and from Adam's
  phone for the iOS keyboard bar, never from memory.
- **Consequence accepted:** behaviours that reorder or restyle text (for
  example ticked checklist items moving down) are still asked about before they
  are copied.

### 2026-12-02 — The editor keeps system fonts

- **Decision:** no bundled font. iPhone, iPad and Mac show SF Pro, the same as
  Apple Notes; Android shows Roboto; other browsers show the OS default.
- **Reasoning:** Apple's SF Pro licence covers Apple platforms only, so it
  cannot be bundled for Android or web. That would also redistribute it through
  a public MIT repo. Inter, the closest open alternative, was offered and
  declined for now.
- **Consequence accepted:** Android does not look like Apple Notes
  typographically. A font selector, bundling only open-licence fonts, is a later
  item.

### 2026-12-02 — iOS minimum raised to 16.0 (decided without Adam; reversible)

- **Decision:** the app's minimum iOS version goes from 15.1 (SDK 55's default) to 16.0. It is set by `plugins/withIosDeploymentTarget.js` in three places: Podfile properties, the app target, and every pod.
- **Why:**
  - expo-router 55.0.18, the newest SDK 55 release, sets `UIAction.subtitle` with no availability check (`ios/LinkPreview/LinkPreviewNativeActionView.swift:141`). Xcode 27.2's SDK marks that API iOS 16+, so building for 15.1 fails with "error: 'subtitle' is only available in iOS 16.0 or newer".
  - Xcode 27.2 also refuses any target below 15.0, and some pod resource bundles still declare 9.0, 12.4 and 13.4. The same plugin raises those.
- **Alternatives rejected:**
  - patching expo-router's Swift, which needs a new patch dependency and has to be re-done on every update;
  - compiling only that pod for 16, which produces a binary that can crash on iOS 15.
- **Consequence:** iOS 15 devices (iPhone 6s/7 era) can't install the app. Nothing runs there today: the app isn't on the App Store, and SDK 56 raises the floor to 16.4 anyway. To undo, set `MINIMUM` back to `'15.1'` once expo-router guards the call.

### 2026-12-02 — Editor 1.3.0 carried with a one-line patch (patch-package)

- **Decision (Adam):** patch-package. The fix is `patches/react-native-enriched-html+1.3.0.patch`, and `"postinstall": "patch-package"` re-applies it on every install. Chosen over staying on editor 1.2.0 and over jumping to SDK 56.
- **The bug:** 1.3.0 declares `react-native >= 0.82`, but its new scroll-event code (`EnrichedTextInputView.kt:381`) calls `UIManagerHelper.getEventDispatcher(reactContext)`, a one-argument overload React Native 0.83 doesn't have. The Kotlin compile fails: "No value passed for parameter 'uiManagerType'". The patch passes `UIManagerType.FABRIC`, which is valid on 0.83 and later. iOS and web are unaffected.
- **Why not 1.2.0:** it lacks two 1.3 fixes this iteration depends on: Enter on an empty list item exiting the list (#859), and iOS no longer double-encoding `&quot;` and `&nbsp;` (#849).
- **Consequence accepted:** a new dev dependency (patch-package), plus a patch to re-check on every editor update. patch-package fails loudly if the patched line has moved, so an update can't silently drop it. **Remove the patch** when the library fixes the call or the app reaches an RN that has the overload (likely SDK 56, RN 0.85).
- **Upstream, not yet filed.** Adam to post if he wants it:
  > **[Android] 1.3.0 fails to compile on React Native 0.83: `getEventDispatcher(reactContext)` needs `uiManagerType`.** `peerDependencies` says `react-native >= 0.82.0`, but `EnrichedTextInputView.onScrollChanged` (android/.../textinput/EnrichedTextInputView.kt:381, added with the scroll-position feature) calls the one-argument `UIManagerHelper.getEventDispatcher(context)`, which doesn't exist in RN 0.83 (Expo SDK 55). `getEventDispatcher(reactContext, UIManagerType.FABRIC)` compiles on 0.83 and later. Either use the two-argument form or raise the peer range.

### 2026-12-02 — Notes keep saving on open (native edit gate stays unarmed)

- **Decision (Adam):** "the note should save on-open". Phones keep treating the editor's rendition of an opened note as a save, as today. No "open is not an edit" gate is added on iOS or Android. Web's existing gate (`lib/notes/editGate.ts`) is unchanged.
- **Consequence accepted:** each platform serialises the same note slightly differently (see the Stage 17 round-trip findings). Opening a note on a phone can therefore re-save and re-sync it in that platform's dialect, even if nothing was typed.

### 2026-12-02 — List Backspace takes two presses; ticked items stay in place

- **Backspace at the start of a list item (Adam):** keep the editor's behaviour. One press removes the bullet, a second merges into the line above.
  - Apple merges in one press. Adam confirmed this on his iPhone.
  - Both of our platforms remove the bullet first: Android was checked with `adb`, and iOS on the Simulator (on an empty item).
  - Matching Apple would mean intercepting the key and rewriting the note's HTML through `setValue` and `setSelection` on that keypress, outside the editor's own editing path. That risks cursor jumps, fights with autocorrect, and races with incoming sync.
  - **Consequence accepted:** one extra keypress compared with Apple; the same as Google Docs and Notion.
- **Ticked checklist items (Adam):** stay in place. Apple, with Adam's settings, moves them to the bottom.
  - **Consequence accepted:** a long checklist keeps its ticked items mixed in among the unticked ones.

### 2026-12-02 — Dashed lists are a per-list style, built in Stage 20

- **Asked for (Adam):** `* ` makes dot bullets and `- ` makes dash bullets, as in Apple Notes.
- **Why it isn't just HTML and CSS:**
  - iOS and Android draw every bullet natively as a filled circle (Android `EnrichedUnorderedListSpan` calls `canvas.drawCircle`).
  - The editor's parsers recognise one marker on `<ul>`, `data-type="checkbox"`, so any other class or attribute is dropped the first time a phone saves the note.
- **Decision (Adam):** merge Stage 18 without it, and build dashed lists in Stage 20. That stage already patches the same native list code for nesting, so it's one patch and one round of three-device testing. The stored form will be `<ul data-type="dash">`.
- **Consequence accepted:**
  - Until Stage 20, `- ` and `* ` both make dotted lists.
  - After it, a phone on an older build turns a dashed list back into dots when it edits that note.

### 2026-12-02 — Colour: a fixed palette, stored as the editor writes it; export drops it

- **What 1.3 stores (read from its serializers):** the same markup on all three platforms, `<span style="color: #hex; background-color: #hex;">`.
  - Android: `EnrichedParser.java`, the `EnrichedCustomStyleSpan` branch.
  - iOS: `HtmlParser.mm`, `CustomStyle`.
  - Web: `EnrichedCustomStyle.ts`, normalised to hex by `tiptapHtmlNormalizer.ts`.
- **Decision (Adam):** a fixed Apple-style palette, each colour checked for contrast on both the light and dark backgrounds, stored exactly as the editor writes it.
  - Highlights are translucent if alpha survives the iOS and Android round trip; otherwise soft solid shades.
  - Rejected: swapping colours per theme at display time. Phones save a note when they open it, so the stored hex would change with each device's theme.
  - Rejected: a free colour picker, which lets text become unreadable in the other theme.
- **Markdown export (Adam):** drop colour. That's what `lib/dataio/htmlToMarkdown.ts` already does (`span` is in `TRANSPARENT`), so there's no change.
- **Consequence accepted:**
  - Colours don't adapt to the theme, so each palette entry is a compromise between light and dark.
  - Exported Markdown loses all colour and highlight.
  - The palette's hex values become stored data: changing one later leaves old notes in the old shade.

### 2026-12-02 — Colour copies Apple: one highlighter, five hues, no text colour

- **Decision (Adam):** copy Apple exactly (spec: Stage 19 Phase 0).
  - There is one highlighter plus a hue picker: Purple, Pink, Orange, Mint, Blue.
  - The dimmed "Text colour" button becomes the hue dot.
  - This replaces the approved plan's separate text-colour palette and its "none" swatch.
- **Stored form:** a highlight is `<span style="color: <hue>; background-color: <translucent hue>;">`. That's the library's own markup, as already decided.
- **Consequence accepted:**
  - No free text colour. Text can only be coloured as part of a highlight.
  - One palette of five hues has to read on both themes.

### 2026-12-02 — Nested lists: build them ourselves now, from the upstream PRs

- **Spike findings (Stage 20):**
  - **Upstream status.** The editor's team has iOS PR #814 (open, +1,604/−283 across 29 files) and Android PR #836 (a draft, "not officially finished", +659/−170 across 23 files). Neither has moved since October, and there's no web version.
  - **Doesn't apply to 1.3.0.** `git apply --check` fails on 7 iOS files and 6 Android files.
  - **Web blocks it too.** The web list item is `content: 'paragraph'`, so nesting isn't allowed there either.
  - **Option 3 (margins) is not possible without a patch.** No parser keeps `margin-left`, `padding-left` or `text-indent`.
  - **Stored form in both PRs:** standard nesting, `<li>a<ul><li>b</li></ul></li>`.
- **Decision (Adam):** build it ourselves now, rather than wait for upstream.
- **Consequence accepted:**
  - Days of work.
  - About 2,500 lines of library changes carried through every editor update until upstream lands, on code its authors call not yet stable.
  - When upstream ships nesting, the carried change is dropped in favour of theirs, and stored notes must already match their HTML. That's why the PRs' format is the target.
- **Dashed lists (Adam):** deferred until nesting is in, then built on top of the new list code, so there's one rewrite rather than two conflicting ones. Until then `- ` and `* ` both make dot lists, and Dashed List stays dimmed.

### 2026-12-02 — Android synchronous editor events turned off (decided without Adam; reversible)

- **Found:** on Android, a list item's formatting bar showed plain-text controls, with no indent or outdent.
  - Logs on both sides showed the library dispatching "list inactive" then "list active" 21 ms apart, and JS keeping the first. With `androidExperimentalSynchronousEvents`, state events overtake each other.
  - Upstream has an open PR for exactly this: #869, Android events batching & reordering overhaul.
- **Decision (mine):** `androidExperimentalSynchronousEvents={false}`. It had been on since Stage 11.5 with no recorded reason. The library offers it only against flicker when the input *resizes*, and this editor is `flex: 1`.
- **Consequence:** if any Android input flicker appears, this is the first suspect. To undo, set the prop back. That brings back the wrong formatting bar until #869 lands.

### 2026-12-02 — Phones no longer save a remote version they are only displaying (decided without Adam; reversible)

- **Found:** with one note open on two devices, each saved the other's edits back as its own. The upload merge then spliced them into broken HTML, which reloaded the typing device's editor mid-sentence. Details are in the Stage 20 section, "after review".
- **Decision (mine):** a 600 ms "rendition window" after `applyRemote`, in which change events aren't saved (`isRemoteRendition`). A key press or toolbar button ends it at once.
  - I didn't use `onKeyPress` as a full native gate, because dictation, autocorrect and paste may not fire it, and a missing event would silently drop an edit.
- **Consequence:** an edit made with no key press inside those 600 ms isn't saved on its own; the next keystroke saves the whole document. It's narrow, because a remote apply only happens after 1.5 s without typing. To undo, set `RENDITION_WINDOW_MS` to 0.

### 2026-12-03 — Markdown: `- ` is a dashed list, `* ` a dotted one, both ways

- **The problem:** Markdown has no dashed or dotted list. `-`, `*` and `+` all mean "bullet", so standard HTML keeps no trace of which was typed.
- **Decision (Adam):** match the typing shortcuts.
  - Export writes dashed lists as `- ` and dotted lists as `* `.
  - Import reads `- ` as dashed, and `* ` and `+ ` as dotted. The marker is read from `marked`'s list token (`raw`), the only place it survives.
- **Consequence accepted:**
  - Most Markdown from other apps uses `- `, so its lists import as dashed.
  - Dotted lists, including every list made before this change, now export as `* ` rather than `- `.
  - Export followed by import keeps both kinds.

### 2026-12-03 — Settings → Bullets (Dash/Dot) removed

- **Asked for (Adam):** remove the setting, now that each list carries its own style.
- **What it was:** an account setting (`bulletstyle.v1`) that was stored and synced but never wired to the editor, so removing it changes no note.
- **Decision (mine, cheap to reverse):** stop reading and writing the key, and take it out of `ALL_SETTING_KEYS` and the legacy map.
  - Rows already on the server and in each device's SecureStore mirror stay where they are, unread. Deleting them would need a migration and gain nothing.


### 2026-12-04 — Undo/redo: snapshots on phones, Tiptap history on web

- **Measured first** (Stage 21 spike, results above):
  - iOS's own undo is safe but stops at the last list shortcut, list Return or toolbar action.
  - Android has no undo.
  - A snapshot stack worked on both phones.
  - Tiptap's history is already correct on web.
- **Decision (Adam):**
  - **Route:** snapshot stack (`lib/notes/undoHistory.ts`) on iOS and Android. On web, the Undo/Redo buttons drive Tiptap's own history, and `setValue` is kept out of it.
  - **How long history lasts on phones:** per note, in memory, kept when you leave the note and reopen it, until the app process ends. Nothing new is stored on the device.
  - **A remote edit clears that note's history.** Only edits made after it can be undone. This also fixes the web bug where ⌘Z after a remote edit undid and overwrote the other device's change.
  - **One step** = a burst of typing with no pause over 1 s, or a toolbar action. Typing straight after a toolbar action joins its step.
- **Consequence accepted:**
  - After another device edits a note, you can't undo your own earlier edits to it.
  - After the app closes, nothing is undoable until you edit again.
  - Two mechanisms to maintain: native and web.
- **Follow-up (Adam, 2026-12-04, after Stage 21 merged):** web keeps Tiptap's built-in undo/redo as is. A remote edit does **not** clear web history, unlike phones.
  - **Why:** the bug that mattered (⌘Z undoing the other device's edit) is already fixed, since applying a remote edit stays out of the history. Matching phones exactly would mean fighting a history that already works.
  - **Consequence accepted:** on web, after another device edits a note, Undo can still reach your own earlier steps. They're replayed through the remote change, never removing it. Phones and web behave differently here.

### 2026-12-04 — Caret after a remote edit: kept on iPhone only

- **Found** (branch `editor-polish`): the editor library's `setValue` puts the caret at the end of the note on both platforms, so after another device's edit, the next keystroke landed at the bottom of the note and the view scrolled there.
- **Fix:** after applying a remote edit, put the caret back where it was, mapped through the change (`lib/notes/caretMap.ts`).
- **What Android did with the fix:** Android had an unfinished word ("remote", still underlined by the keyboard) when the edit arrived. Restoring the caret made the keyboard type the word again: "Alpha remote" became "Alpha remote remote", and that synced. It's unproven whether the old caret-to-the-end code avoids this, but the fix is the likely trigger.
- **Decision (Adam):** iPhone only. Android keeps the library's caret-to-the-end behaviour.
- **Correction (same day):** the duplicate reproduced with the restore OFF on Android, so the stated reason doesn't hold. The cause is the three-way merge's ancestor (see "Investigation: duplicated and lost words between two devices"). The iPhone-only scope stands until Adam decides again.
- **Consequence accepted:** on Android, after a remote edit lands while you're typing, your caret and scroll jump to the end of the note. The Android keyboard interaction is an open investigation; the fix would most likely clear its composing word before restoring the caret.

### 2026-12-04 — Merge ancestor fix, and the caret on Android

- **Context:** "Investigation: duplicated and lost words between two devices" (above). The merge's ancestor can be out of step with the open editor, so near-simultaneous edits on two devices can duplicate or overwrite text.
- **Decision (Adam):** plan and build the fix now, on branch `android-remote-ime`. Merges should replay only what this device actually typed, measured from the version its editor was showing.
- **Decision (Adam):** a remote edit keeps the caret where it was on **Android too**, reversing the iPhone-only scope above. Re-checked with the two-device test after the merge fix.
- **Consequence accepted:** sync and conflict behaviour changes; that is the point of the fix. It needs its own tests, plus two-device checks for both failure shapes before merging.

### 2026-12-05 — Background ancestor refresh removed

- **Context:** "Android duplicate explained in the simulation" (above). `refreshSyncBaseIfSettled` read the rows, then wrote the merge ancestor in a later transaction without re-checking. A save and upload, or a download, in that gap put the ancestor back in time, and the next upload replayed the words in between.
- **Options:** (A) remove the refresh; (B) make its read and write one transaction. The simulation passes 5,000 character-level orderings either way.
- **Decision (Adam):** A. The ancestor is already set by every confirmed upload and by the first local write while the note has nothing queued (`updateNoteInDB`), so the refresh added nothing but the race.
- **Consequence accepted:** a note deleted on another device leaves its one ancestor row on this device (the refresh used to sweep those). It is plaintext inside the encrypted database, and is cleared if the note id is ever written again.

### 2026-12-05 — A redraw is judged by its text, not by a key press

- **Context:** measured on the Android emulator, text typed on the on-screen keyboard fires no `onKeyPress`. So typing within 600 ms of a remote edit being applied was taken as the editor redrawing that edit: adopted as the shown version and **not saved**. The save-on-open rule (`isOpeningRendition`) leaned on the same signal.
- **Options:** (A) inside the window, a change is a redraw only if its plain text matches the version just handed to the editor, and anything else saves; (B) drop the window on Android.
- **Decision (Adam):** A, for both the remote-edit window and the opening rule.
- **Consequence accepted:** a redraw whose plain text differs from what was handed over is saved as an edit, re-uploading the note in this platform's serialisation.
- **Whitespace (decided while building it):** compared strictly, except that a non-breaking space counts as a space. A first version compared loosely, and the simulation showed a typed space passing as a redraw, then being erased by a remote edit applied before anything saved it.

### 2026-12-05 — Remote edits reach an open editor by check-then-replace

- **Context:** "Investigation: typing lost when a remote edit is applied" (above). A full-text `setValue` from JS lands on the native side up to ~0.9 s later and overwrites anything typed in between.
- **Options:** (A) check-then-replace in the editor's native code; the replace happens only if the editor still holds the text JS expected, otherwise it is refused and JS merges and retries; (B) apply only the changed range natively; (C) hold remote edits while the keyboard is open.
- **Decision (Adam):** A.
- **Consequence accepted:** changes to the vendored editor on Android and iOS, and a native rebuild of both apps. While the person types, an incoming edit may appear a beat later, because a refused replace waits for a merge and a retry.

### 2026-12-08 — Edits merge at their exact place; placing by surrounding text only when they overlap

- **Context:** `mergeBody` re-applied this device's edits to the server's copy with diff-match-patch, which places each edit where its surrounding text matches best, scored partly by its distance from the edit's old position. When the other device had added lines above, that position was stale, and in repetitive text (checklists, lists, logs) a look-alike line near it won. The edit landed on the wrong line and was still reported as 'merged'. Measured: 46 of 120 cases in `tests/mergeBody.test.ts` before the fix.
- **Options:** (A) correct each edit's position for what the other device changed; (B) stricter matching, so misplacements become dropped edits ('partial'); (C) a line- or word-based three-way merge library.
- **Decision (Adam):** A, extended once building it showed it wasn't enough. Position correction alone left both devices adding to the end of a note wrong: the text after the edit had the other line in between. So:
  - edits that don't touch the other device's edits are applied exactly at their place, with no search (`mergeApart`, a character-level three-way merge whose boundaries are moved to word and line edges by `diff_cleanupSemanticLossless`);
  - only edits that touch fall back to placing by surrounding text, with the corrected position.
- **Consequence accepted:** when both devices edit the same words, placement is still a best guess, and in repetitive text it can still pick a look-alike line (measured: " mine" against " theirs" on the same line, with lines added above, lands on line 05). Both devices inserting at exactly the same point counts as touching. Cost: one more diff per conflicting upload, 0.3 ms on a 45 KB note.

### 2026-12-08 — A re-emission of the same document is not saved

- **Investigation (devices, temporary logging):**
  - **Redraw timing is fine since check-then-replace.** 10 of 10 remote applies (5 each way) were redrawn 1–25 ms after the native side confirmed the replace, inside the 600 ms window, and none were saved. The window now opens when the replace is confirmed, not when JS decides to send it, which in the old setup could be 0.86 s earlier.
  - **The real cause of the untyped saves.** After another device's edit has been applied, Gboard underlines misspellings on Android. Tapping one opens the suggestion popup, and the editor re-emits the whole note: no key press, long after the window. Reproduced twice. The saved HTML was the same document in Android's spelling (`&#128512;` for 😀, `&#160;` for `&nbsp;`). It uploaded, moved "last edited", and made the other phone redraw it. The 2026-12-05 save at 17:26:56 matches this.
- **Options:** (A) don't save a change that is the current document written differently; (B) stop the native editor emitting when only the popup's spans change (native rebuild, narrower); (C) leave it.
- **Decision (Adam):** A.
  - `sameDocument` (`lib/notes/editGate.ts`) decodes only the character references that cannot be markup.
  - `RichEditor` compares each change with the last document the editor sent to be saved or adopted as shown (`lastHandledRef`). It does not compare with the stored row: typing still in a save debounce would be mistaken for a change back. Nor with the undo history: an undo sets that before the editor emits the restored version, which must still save.
- **Consequence accepted:** a change that differs only in how characters are written is not saved, so the stored note keeps the other platform's spelling until real content changes. A change in a tag, an attribute or a space still saves.
- **Verified on devices:**
  - two taps on misspelled words after a remote apply: skipped, no save;
  - Android typing: saved and reached the iPhone;
  - bold from the toolbar: saved and reached the iPhone;
  - undo: saved and reached the server (09:20:28).
- **Found while verifying, older than this work (Stage 11.5), not fixed:** a device ignores a remote version it has produced or shown before, because the echo ledger treats any earlier version as its own echo. So when another device reverts a note to an earlier version (here an Android undo of bold), the open editor keeps showing the newer one, and the two phones disagree until the next real edit. Needs its own fix: the ledger would have to tell "my save coming back" from "another device's revert" **Resolved** in the entry below.

### 2026-12-08 — An open editor tells its own saves from another device's writes by the encryption nonce

- **Problem:** RichEditor's echo ledger (Stage 11.5) ignores any incoming text the editor has produced or shown, so that its own saves coming back through the watch don't reset it (which looped). Another device's revert to an earlier version is also text it has shown, so it was ignored too. Measured: Android undid bold, and the iPhone kept showing **t1** bold while the server had it plain.
- **Options:**
  - A: use the encryption nonce as a write identity. Every `encryptField` draws a fresh random 12-byte nonce, so two writes of the same text differ.
  - B: add a `revision`/`written_by` column (schema change, migration on both stacks, sync rules).
  - C: leave it, accepting divergence until the next edit or reopen.
- **Decision: A.** An incoming body is the editor's own echo only if its text is in the ledger **and** its nonce was written by this device (`lib/notes/writtenHere.ts`) or already shown by this editor. Otherwise it is applied, even when the text matches an old version.
  - The text test stays, because a write of this device can still be news to the editor: the merge write-back carries the other device's words.
  - An unencrypted body has no nonce and keeps the text-only rule.
- **Implementation:**
  - `envelopeNonce` in `lib/crypto/envelope.ts`;
  - every body encryption records its nonce: import, create, `updateNoteInDB`, the connector's merged upload and write-back, and key re-encryption (six sites, one more than the plan counted);
  - `Note.bodyRev` is read off the stored value and passed to RichEditor as `contentRev`;
  - `isOwnEcho` in `lib/notes/editGate.ts` replaces the three text-only checks.
- **Consequence accepted:** correctness of the echo check now depends on a fresh nonce per encryption. Security already requires that (nonce reuse breaks AES-GCM), and it is documented in both places. The record of this device's writes lives in memory (500 entries): after a restart the editor mounts from the row, so there is no earlier save to recognise.
- **Verified:**
  - `tests/syncSim.test.ts` gives rows a write identity. A new scripted case (A types, both settle, A reverts) fails with the text-only rule and passes with the new one. The 5,000-ordering runs still keep every word once.
    - Limit: the simulator delivers a row the moment it is written, so it never produces a stale echo. Disabling the "written here" half passes it too. That half is covered by the `isOwnEcho` unit tests and on the devices.
  - Unit tests: `isOwnEcho` (`tests/editGate.test.ts`) and `envelopeNonce` (`tests/envelope.test.ts`, new). 474/474, tsc and eslint clean.
  - Devices (iPhone 17 Pro simulator plus emulator-5554, dev stack, temporary logs since removed):
    - Android bolds t1: the iPhone shows bold. Android's own save came back as `writtenHere true` and was skipped.
    - **Android undoes: the iPhone shows plain.** The row's text was in the iPhone's ledger (`ledgerHasText true`) but written elsewhere and unseen, so it was applied. This is the case that failed before.
    - The iPhone bolds and undoes: Android follows both.
    - Android types " q1": it reaches the iPhone, with one row event per device and no loop.


### 2026-12-08 — Note titles are plain text: character codes are decoded

- **Problem:** `parseNoteContent` (`types/note.ts`) built the title from the first line with tags stripped but character codes left as the editor writes them. "Eggs & bread" showed as `Eggs &amp; bread`, and likewise `&lt;`, `&#39;`, `&#160;`, `&#128512;`.
  - This showed on screen: list rows, Recently Deleted, the long-press menu, and the Move sheet.
  - It was also in the stored title, which feeds export filenames, the apps API, the sign-out warning, search, and import's duplicate check.
  - A comment kept it undecoded on purpose, because the title is stored.
- **Options:**
  - A: decode in `parseNoteContent`, so every save stores the decoded title;
  - A plus a one-time backfill of stored titles;
  - B: decode only where titles are displayed.
- **Decision: A, without backfill.**
  - Each visible line is decoded once (`decodeEntities`, the same function the preview and shared text already used) before the title and preview are chosen. So truncation counts real characters, and a line that is only `&#160;` is never the title.
  - `toVisibleLines` is unchanged, because `isBlankNote`, which decides deletion, reads it.
  - Import's duplicate check now indexes existing notes by the title worked out from the body, not the stored one, so it matches old and new notes alike.
- **Consequence accepted:** stored titles saved before today keep `&amp;` until each note's next save. Until then those notes' export filenames, API titles and sign-out-warning names show the codes. Nothing on screen reads the stored title.
- **Verified:**
  - `tests/note.test.ts`: decoded titles; decode-once (`&amp;amp;` stays `&amp;`); an nbsp-only first line; truncation by characters. 477/477, tsc clean.
  - Devices: a note created on the iPhone with the first line `Eggs & bread <b> Tom's` shows exactly that in the iPhone list and, after sync, in Android's.

### 2026-12-08 — Every escaping error goes to the in-app Issues log; a failed first sync connect retries

- **Problem:** there was no global safety net (no `ErrorUtils` handler, no rejection tracker), and about 25 places let an error escape unhandled: async button handlers and `void` calls in the security, lock, passcode, endpoints, sign-out, erase and recovery-code screens. About 40 caught failures went to `console.error`, which no one sees on a phone.
  - In logs: 34 PowerSync "JWT has expired" in three days on the iPhone, because `fetchCredentials` handed over the cached token even when it had expired, and one uncaught "Network request failed".
  - Found by the audit: if the first sync connect failed (for example, the app started offline), sync never connected for the rest of the process. The session was already recorded, so every later token refresh counted as "same user".
  - The duplicate-view error: hot reload re-runs the editor's native view spec and React Native refuses the second registration. Reproduced on the iPhone by changing the spec file with a note open.
- **Decisions (Adam):**
  - **Log, don't notify.** Failures go to the existing local `sync_issues` table, one row per key: the note id for notes, and `app:<what>` for everything else. A row is replaced when the same thing fails again and removed when it next succeeds. No schema change. Messages are a fixed sentence plus the error's own text, truncated to 200 characters and never containing note content. (`lib/errors/issueLog.ts`.)
  - **The caption is renamed "Issues"** (Settings → Advanced).
  - **A failed first connect is retried** after 5 s, 15 s and 60 s, then every 5 min, and again when the app returns to the foreground. It runs serialized with auth events and is cancelled on success, sign-out or account switch. (`lib/auth/connectRetry.ts`, `AuthContext`.)
  - **Fatal errors are logged and swallowed, not passed on.** React Native reports any error thrown in a timer or callback as fatal (measured on both devices), so passing fatals on would crash a release build on exactly these errors. **Consequence accepted:** an error while drawing can leave a blank or stuck screen until the app restarts, with no crash report; its `app:uncaught` row is what remains.
- **Also:**
  - PowerSync gets a `logger` (`lib/powersync/syncLogger.ts`): errors become one `app:sync` row, cleared when the connection is back; info goes to the dev console only.
  - `fetchCredentials` refreshes a token that expires within 60 s (with a timeout) before handing it over.
  - A development-only guard (`lib/errors/devViewRegistry.ts`) lets a re-run native-view spec reuse its registration. Release builds never re-run modules. Side effect: React Native prints a "deep imports are deprecated" warning in development.
  - The five direct `expo-haptics` calls got `.catch` instead of moving to the `haptics` wrapper, which has no medium-impact or error pattern; moving them would have changed how they feel.
- **Verified:**
  - 486/486 tests (new: `tests/issueLog.test.ts`, covering the log, guard, buffering while the database is closed, the retry schedule, token staleness and `syncLogger`). tsc clean; no new lint warnings.
  - Duplicate view: reproduced before the guard. After it, the spec module re-ran with no error (a probe log line proved the re-run).
  - Global net:
    - a rejected promise was logged as `app:uncaught` with no red screen;
    - a timer throw was logged, first passed on (red screen; this is how the fatal question came up), and after the decision logged with the app still running (Android, 11:59:21).
  - Offline, Android with the dev-stack tunnels removed:
    - editing kept working locally;
    - a cold start logged `app:account` and retried;
    - after the tunnels were restored it connected, the row cleared, and the offline edit "off1" reached the iPhone.
  - Issues screen: the caption is "Issues", rows show, and Clear empties the list.
  - **Not exercised on a device:** an `app:sync` row from a live connection dropping. Removing an adb tunnel doesn't close connections already open. That path is covered by the `syncLogger` unit test.
  - Supabase-js itself still `console.error`s "Network request failed" before throwing a retryable error, which our code catches. It's library-internal and left alone.

### 2026-12-08 — Release 0.2 to live: phone first, rehearse on a throwaway account, public GitHub release

- **Decisions (Adam):**
  - Only the phone's data matters; the iPad had sat idle since about August. The phone connects first and alone. Its offline edits upload with no merge ancestor, so its copy wins, which is the intent.
  - A rehearsal on live with a throwaway account before any real device connects.
  - Version 0.2.0, published as a GitHub release with the APK.
- **Consequence accepted:** a note edited on both devices while offline keeps the phone's copy. The live snapshot taken before anything connected (`~/React/notes-apk/backups/live-2026-12-08.sql`, outside the repo) is the way back.
- **Changed later the same day:** the iPad was going to be deleted and reinstalled, which throws away its queue. Instead it is **installed over**, because its device key is the only thing left that can read live's notes. The phone asked for the account's recovery code, which can't be found. The three recovery features that follow from this (start over, a new code or a linked device by QR, saving to a password manager) are the next piece of work. Its old queue therefore uploads. Accepted: as far as known, every live change came from the iPad itself, and the snapshot covers it.

### 2026-12-08 — Sign in by emailed link, the default; the code stays as a fallback

- **Problem:** a hosted Supabase project cannot edit its email templates without custom SMTP, so live sends the stock email, which is only a link. The app used to ignore that link.
- **Decision (Adam):** the link is the default on every stack. "Enter a code instead" stays as a fallback (`app/enable-sync.tsx`, `lib/auth/emailLink.ts`, `lib/auth/emailLinkSignIn.ts`).
- **Tradeoffs accepted:**
  - **Same device only:** the link signs in the app on the device where it is opened.
  - **Implicit flow:** the tokens travel in the `notes://` URL, the same as Google sign-in. PKCE is deferred.
  - **Supabase's built-in email is rate-limited** and not meant for production.
- **Deferred:** custom SMTP (which also unlocks the code template on live) lands **before live is opened to anyone else**, that is, before the website or a public release invites sign-ups.

### 2026-12-08 — iOS 27 requires the scene lifecycle; adopted with a config plugin

- **Problem:** the live build crashed on the iPad (iPadOS 27.2.1) right after the splash screen: `EXC_BREAKPOINT` in `_UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption`, before any JS ran.
  - iOS 27 kills an app built with the iOS 27 SDK that has not adopted UIKit scenes, and Xcode 27.2 is the only Xcode on this Mac.
  - Expo SDK 55's template creates its window in `didFinishLaunching`.
  - The August iPad build (Xcode 26) and the 26.5 simulators never showed it.
- **Decision (Adam), option A:** `plugins/withSceneLifecycle.js`. It declares one scene in Info.plist, writes `SceneDelegate.swift`, which makes the window and starts React Native, and removes the window code from AppDelegate.
  - Links are routed back into the AppDelegate's open-URL handler: a cold-start link also goes in as `launchOptions[.url]`, which `RCTLinkingManager.getInitialURL` reads.
  - **Rejected:** installing Xcode 26 (about 10 GB, only delays the problem); upgrading to Expo SDK 58 (days of work, mid-release).
- **Consequence accepted:** one window only (`UIApplicationSupportsMultipleScenes = false`). Split View and Slide Over still work, but a second Notes window does not.
- **Deferred:** **upgrade to Expo SDK 58** in the next iteration. SDK 57.0.23 ships `ExpoAppSceneDelegate` and SDK 58 makes it the default; delete the plugin then. What forces it: any further Expo or React Native update, and the plugin's guard throws at prebuild if the template changes.
- **Verified** (iPad Air 13-inch simulator, iOS 27.2, dev stack, Release):
  - The old build crashed with `SIGTRAP` after 6.6 s; the new one launches.
  - A sign-in link opened with the app **terminated** signed in a new account (first-time key setup appeared).
  - A second account's link opened **while the app ran** switched to that account.
  - 500/500 tests, tsc clean.
  - **Not exercised:** Google sign-in. `expo-web-browser` anchors to `UIApplication.shared.keyWindow`, which is the scene's window.

### 2026-12-08 — Recovery options: link a device by QR, new recovery code, start over, save to a password manager

- **Problem:** the phone, signed into live, stopped at "Unlock your notes here". The recovery code had been lost, and the only device still holding the key (the iPad) had no way to pass it on.
- **Decisions (Adam):**
  - **Link a device by QR.**
    - The *new* device shows a one-time X25519 public key as a QR code. The signed-in device scans it, seals the data key to that key (X25519, then HKDF-SHA256 with info `notes-device-link-v1`, then our AES-GCM envelope), and leaves the result in `device_links`.
    - The new device opens it and checks the fingerprint against `user_keys` before adopting.
    - **Why this direction:** the sender encrypts to the key it physically saw, so the server can't substitute one, and a photo of the code reveals only a public key. With the old device showing the code, the server *could* swap keys unnoticed, so no confirmation code is needed this way round.
    - New dependencies: `expo-camera`, `@noble/curves`, `qrcode-generator`, drawn with the existing `react-native-svg`.
  - **New recovery code** (Manage Account): the RPC `replace_recovery_wrap` updates the wrapping only when the fingerprint is unchanged, so the code can change and the key never can. Nothing is written locally until the new code is typed back.
  - **Start over** (unlock screen, typed ERASE): the RPC `reset_account_encryption` deletes the account's notes, folders, key and link requests. This device's notes become the account's, with a new code. **Consequence accepted:** other devices still signed in lose their copies at their next sync. Without the code those notes can't be decrypted anyway.
  - **Save to password manager:** the system share sheet, beside Copy. **Emailing the code was rejected:** the email inbox is also the sign-in, so it would hold both halves.
  - **Schema on dev only for now** (`20261208120000_recovery_options.sql`). Live gets `supabase db push` on Adam's word, before the builds that use it connect.
- **Also fixed:** adoption re-encrypted notes but not folder names (`lib/crypto/reEncrypt.ts`), so an adopting device uploaded folders nobody else could name.
- **Also fixed:** an account switch now clears any pending key step. Without that, a previous account's half-finished setup surfaced over the new account once its own step finished. Found testing links on the simulator.
- **Verified:**
  - 507/507 tests;
  - `scripts/verify-device-link.ts`, 20/20 on dev (link, RLS isolation, new code, refused key swap, start over, signed-out refusal);
  - iOS 27.2 iPad simulator, dev:
    - the unlock screen shows a QR code that Apple's QR detector decodes to the stored request;
    - a script answering as the signed-in device unlocked the account, and its note "Linked by QR" was readable after relaunch;
    - start over with ERASE left 0 notes and no key on the server, claimed a new fingerprint and issued a new code;
    - the share sheet opened with the code.
  - **Not exercised on the simulator:** the camera scanner (no camera) and Manage Account → New recovery code (the ⋯ menu ignores injected taps). Both get their first run on the iPad.
- **Not built:** scanning in the browser. A browser can be the new device (it shows a code); `LinkScannerView.web.tsx` says to scan from the app instead.

### 2026-12-09 — Uploads coalesce: one upload per changed row, not one per queued save

- **Problem:** the Galaxy's first sync after linking took 45 minutes (see "Release 0.2 to live").
  - `uploadData` took one queued transaction per call and uploaded that row's *current* state: a `GET`, then a conditional `PATCH`.
  - Weeks of saves made while **live Supabase was paused** had all failed to upload and stayed queued, about a thousand of them.
  - PowerSync applies no downloads until the queue is empty.
- **Decision:** `uploadData` takes a batch (`getCrudBatch(1000)`) and uploads each changed row once (`lib/sync/coalesceCrud.ts`).
  - **Safe because:** every handler already sends the row's current state, so the dropped entries carried nothing the kept one doesn't.
  - **Order, needed because a batch spans many transactions:** folder upserts shallowest first, then notes, then settings, then deletes. That way a row never references one the server lacks yet.
  - The merge, the conditional write, `note_sync_base` and the error handling are unchanged.
- **Corrected while verifying:**
  - A backlog builds up when **Supabase's API** is unreachable, not PowerSync: uploads go straight to Supabase and carry on while PowerSync is down (measured: `PATCH`es at 09:16:34 and 09:17:00 with dev PowerSync stopped).
  - The editor already batches typing into saves: 30 typed bursts made about 3 writes.
  - So the faithful reproduction stops Kong, dev's API gateway.
- **Verified:**
  - 518/518 tests, 11 of them new in `tests/coalesceCrud.test.ts`.
  - tsc and lint clean.
  - iOS 27.2 iPad simulator, dev stack, one note, Kong stopped for 10 separate saves, then restarted:
    - **before** (`6742203`): 10 `PATCH` + 10 `GET`;
    - **after:** 1 `PATCH` + 1 `GET`.
  - The server copy grew by the ten saves' worth (284 → 364 bytes of ciphertext over both runs).
  - **Not exercised on a device:** the order of folders and notes created offline together. Folder creation needs a gesture-handler tap the simulator can't send, so it's covered by the unit tests only.

### 2026-12-09 — Sign-in polish: account row in the menu, code entry per stack, one button style

- **Menu account row (Adam: "one row, two lines"):**
  - Signed in: lime initials badge, then the full name (or the email when no name is set), then "User Devices" underneath. Tapping it opens Manage Account.
  - Signed out: the same shape with a red badge, "Sign in" as the name, and "Sync notes across devices" underneath. Tapping it opens `/enable-sync`.
  - The row moved to the **top** of the menu, as the Apple ID card leads iOS Settings. It replaces the bottom "Manage Account" / red "Sync" item.
  - **Accepted:** "Manage Account" is no longer a menu label. The sheet keeps that title, and `LinkRequestView`'s instructions now say "open the menu, tap your name, then Link a device".
- **User Devices (Adam: "the two actions now"):**
  - Manage Account's "Your other devices" section is renamed "User Devices" and still holds just Link a device and New recovery code.
  - **Deferred:** a real list of signed-in devices waits for iteration 4's sync-hardening stage. It needs a server-side devices table, which doesn't exist yet.
- **Code entry per stack (Adam: "per-stack build setting"):**
  - `EXPO_PUBLIC_EMAIL_CODE` (`lib/auth/emailCode.ts`). It's on unless set to `"false"`, and only `eas.json`'s `live` profile sets it.
  - Live's email template has no code, so "Enter a code instead" would be a dead end there.
  - **Accepted:**
    - The flag is fixed at build time. Adding a code to live's email template later means changing `eas.json` and rebuilding; the app can't discover it.
    - A mismatch (flag on, template without a code) shows a path that can't succeed.
  - **Proven:** a web export with the flag off compiles it to `const t=!1`. Dev shows the option.
- **One button component, `components/auth/AuthButton.tsx`:**
  - Variants: primary (lime), secondary (outlined), quiet (text) and destructive (red); 48pt tall with 17pt text.
  - The sign-in sheet and every key screen now use it. Before, those screens drew black `bg-primary` buttons while the sheet drew lime ones.
- **Fixed on the way:**
  - The sign-in sheet came back on top of "Save your recovery code" after the link opened. Cause: the router pushed the auth redirect as a duplicate screen. Fix: `app/+native-intent.tsx` drops auth redirects. Proven before and after on the iOS 27.2 simulator.
  - The editor's keyboard covered the recovery code. Fix: `KeyStepOverlay` dismisses the keyboard.
  - The number pad covered Verify and the wrong-code error. Fix: the sheet scrolls with the keyboard.
- **Verified:**
  - 525/525 tests, `tsc` and `expo lint` clean (8 warnings, the same as main).
  - Gallery: `dev-docs/design/sign-in-2026-12/README.md`.

### 2026-12-10 — Swipe to indent acts on the item under the finger; smaller bullets; "Account & Devices"

- **Swipe target (Adam: "item under finger"):**
  - A quick sideways flick nests the list item **under the finger** (right) or un-nests it (left), as in Apple Notes. It is not the item with the caret.
  - **Accepted:**
    - It needed a new native command in the vendored editor (patch `0008`, `nestListAt`), so it ships in new builds (0.2.2), not as a JavaScript update over 0.2.1.
    - The swipe does nothing on a line that isn't a list item; it doesn't make one.
  - **Recognised inside the native editor on phones (Adam: "detect it in the editor"):** a gesture handler above the editor never gets the touch on Android. The text field claims every touch (`requestDisallowInterceptTouchEvent` on touch-down), and that cancels the gesture as it begins, which I measured on the emulator.
    - **iOS:** `UISwipeGestureRecognizer`s on the text view.
    - **Android:** judged at the lift by distance and time (≥ 48dp sideways, at least twice the vertical, under 500 ms, not from the left 24dp edge). Not by velocity: with the keyboard up, the emulator's moves arrived 107 ms apart and Android's velocity tracker read zero.
    - **Web:** a gesture-handler fling, under a finger only. Desktop web keeps Tab and Shift-Tab.
  - **A swipe changes nothing but the nesting:** it doesn't raise the keyboard, and it leaves the caret where it was.
- **Bullets (Adam picked "C" from a three-way preview):**
  - 5pt dots, down from 8.
  - The dash, drawn 1.5× the dot, shrinks with them to 7.5pt.
  - The text column doesn't move: the gap grows by 3 on Android and web, which count the dot in the indent; iOS doesn't count it.
  - **Accepted:** the dashes are shorter than before, on every platform.
- **Dashed list in the phone format bar,** right after Bulleted list. It was only in the iPad and desktop `Aa` panel.
- **"Account & Devices" (Adam):**
  - The menu row's second line, and Manage Account's sheet title, both read "Account & Devices".
  - The sheet's device section is now just "Devices" (my call), so the sheet doesn't say "devices" twice.
- **Verified (dev stack):**
  - App: 532/532 tests, `tsc` clean, lint 0 errors (the same 8 warnings as main).
  - Editor library: 508/508 jest tests (7 new in `nestListAt.test.tsx`), and its typecheck is clean.
  - **Web**, in the browser pane at phone size with a touch pointer: a synthetic flick nested "Bananas" under "Apples", and a left flick brought it back. The first item didn't nest, a plain line was left alone, a dashed item nested as a dashed child, and the editor never took focus.
    - Chrome won't capture a synthetic pointer, so that test stubs `setPointerCapture`; a real finger doesn't need it.
    - RNGH's default `touch-action: none` would have stopped a finger scrolling the note on phone web. The detector now sets `pan-y` and `userSelect="auto"`.
  - **Android emulator** (`notes_a`, debug build), using `adb input swipe`, which is real touch input:
    - Reading: nest and un-nest work, and the keyboard stays down.
    - Editing: the same works, and the caret stays where it was.
    - The first item, the title, and nesting two levels below the parent are all no-ops.
    - A nest survives relaunch.
    - A vertical drag on a short note raises the keyboard. That's Android focusing the field on a lift, not the swipe, and I didn't compare it with 0.2.1.
  - **iOS simulator** (iPhone 17 Pro, debug build), with injected swipes, which do reach a plain `UISwipeGestureRecognizer`:
    - A dashed item nested under a bullet and came back.
    - A plain line was left alone, and the keyboard stayed down.
    - Not tested: the left-edge case, which would trigger the back gesture.
  - **Not seen on a device:** the "Account & Devices" text. The emulator and web are signed out on dev, and the simulator can't open the menu.

### 2026-12-10 — A note flattened to plain text on live: three fixes; "this device wins" when a merge can't be clean

**What happened:** after Adam swiped list items on the phone and the iPad (0.2.2), his to-do note lost all its formatting on both devices. Only the line breaks survived. Undo was empty on both, and nothing showed in Issues. Adam chose not to recover the formatting; the 2026-12-08 backup could have restored it.

**Reproduced on dev,** with the iPhone 17 Pro simulator and the `notes_b` emulator on one account, and temporary logging of every change, save and incoming version. Three faults lined up:
1. **iOS emitted a plain copy of an incoming note** (vendored patch `0009`).
   - Loading a version from another device sets the plain text, then the styles.
   - Setting the text moved the selection, and the selection handler emitted `onChangeHtml` with no styles applied.
   - Fixed by holding `blockEmitting` through the replace. Verified: one formatted emission where there were two.
2. **The save guard let that copy through** (`lib/notes/plainTextBody.ts`).
   - It compares words, and its plain-text conversion ran a nested list into its parent's text ("n9IYred"), so iOS's plain copy looked like different words, an edit, and was saved.
   - It only bit once a note had a nested list, which swipe-to-indent makes.
   - Fixed: a nested list starts a new line. Tests in `tests/editGate.test.ts`.
3. **The merge applied the same change twice** (`lib/powersync/mergeBody.ts`).
   - Both devices un-nesting the same item made the same change, spelled differently (iOS `😀`/`&nbsp;`, Android `&#128512;`/`&#160;`).
   - The merge only treated identical strings as identical, so it saw two edits to one spot, patched it in twice and saved broken HTML (stray `</li></ul>`, a list never closed). It reported `merged`, so nothing reached Issues.
   - Fixed: versions are compared and merged after spelling out character codes (`lib/notes/canonicalHtml.ts`, shared with the edit gate).

**Safety net (Adam: "this device should win in both cases"):**
- **Same document in two spellings:** this device's version is kept, with no merge.
- **Merge would be broken HTML** (`isWellFormedHtml`: one `<html>` element, every tag closed in order): this device's version is saved instead, as the new outcome `'overwrote'`. It's logged in Issues at all three merge sites: upload, write-back and editor save.
- **Accepted:** when both devices really change the same spot at the same time and the merge can't be made whole, the other device's change to that note is lost. Issues says so.

**Verified:**
- `tests/mergeGuard.test.ts`: on the old merge, the logged inputs reproduce byte for byte the broken HTML live saved. All 72 two-device structural edit pairs now save well-formed HTML.
- 542/542 tests.
- **On the dev rig,** after the fixes: four rounds of near-simultaneous swipes on both clients. Every logged change, save and incoming version was well-formed and kept its H1 and lists, with no plain emission on iOS, and both clients ended identical.

**Also found:** the dev PowerSync container had exited (code 0) about an hour earlier, around when the Mac's disk filled. It was restarted with `docker compose up -d`. Until then the two-device results were taken without downloads.

### 2026-12-10 — Lime fills get dark labels (Adam: "A: dark text on lime") — superseded the same day, see "Lime becomes a light tint" below
- **What changed:** white on lime-500 was 1.9:1, under the 4.5:1 readability line. Labels and icons on every lime fill are now near-black `#1d1d1f` (8.5:1), and the lime itself is unchanged.
- **Where:**
  - the primary button (`AuthButton`) and the other lime buttons;
  - the ✓ and new-note circles, and selected icon buttons (`IconButton`);
  - the selected folder and selected format chips;
  - the Pin swipe capsule and the checked note circle;
  - the passcode, lock and suspended screens, and the account field's confirm.
- **How:** a new token, `--on-lime` / `ON_LIME`. Red and other dark fills (Delete, Log Out, destructive buttons, the Share/Move/Delete capsules) keep the near-white `--on-accent`.
- **Rejected:** a darker lime (lime-700, 4.8:1). It passed, but it would have turned the accent olive everywhere it's a fill.
- **Verified:** web build, dark mode. The selected folder's label computes to `rgb(29, 29, 31)` on lime, and the sign-in button reads dark on lime. 542/542 tests, `tsc` clean.
- **Ships:** in the next release build.
- **Then (Adam: neutral text, red icon at the same size as the others, "Sync"):** the signed-out row is an ordinary menu item: an 18px red user icon, then "Sync" in the same label style as Select Notes and Settings, with no badge circle and no second line. This supersedes the "Enable sync" wording below. The icon is a red crossed-out cloud (`CloudOff`, Adam: "pick an appropriate icon", my call): it shows the state, not syncing, the way iCloud draws it. Circular arrows would read as "syncing now".
- **Same day, the signed-out menu row (Adam: "change sign in text color to normal, and just say 'Enable sync'"):**
  - one line, "Enable sync", in the normal text colour, where there were a red "Sign in" and "Sync notes across devices" under it;
  - the red badge stays as the only sign something is off;
  - signed in, the row is unchanged (name, then "Account & Devices").
  - Checked in the web build's menu.

### 2026-12-10 — Lime becomes a light tint, with normal text, everywhere (supersedes "dark labels")
- **Adam:** "text changing color looks inconsistent, best to use the lighter lime shade around the selected item". He then asked for the tint without a border, "everywhere, including the selected Note".
- **The rule:** lime never sits solid behind text or an icon. It's a borderless 20% tint (`bg-lime-500/20`, pressed `/30`), and text and icons keep their normal colours (`text-foreground`, the folder icon its usual lime).
- **Where:**
  - the selected folder and the open note card (which loses its lime border);
  - toggled format chips and selected icon buttons, plus the ✓ and new-note circles;
  - the checked note row, and its circle (`/30`);
  - every lime button: `AuthButton` primary, Unlock, Use a passkey, OK, Try again, Import, and the account field's confirm.
- **Left solid** (no text on them): the passcode dots and the progress bar.
- **Pin swipe capsule (my call):** it stays solid, like the blue, indigo and red capsules beside it, but moves to lime-600→lime-700 so its white icon reaches 3.0→4.8:1. Icons need 3:1.
- **Removed:** the `--on-lime` / `ON_LIME` token from the morning's change.
- **Accepted:** the main button stands out less than a solid fill; it reads as Apple's "tinted" style.
- **Verified:**
  - web, light and dark: the selected folder, the open note and the sign-in button all show the borderless tint with normal text;
  - flat rows keep a transparent border, so selecting a note doesn't shift the list;
  - 542/542 tests, `tsc` clean.
- **2026-12-11, dark mode on sign-in (Adam: "dark mode needs a brighter lime, at least for sign in"):**
  - **Previews:** the current 20% tint, lime-500 at 45%, lime-400 at 50% and 65%, and the original solid lime. Adam picked lime-400 at 50%, for sign-in only.
  - **Where:** in dark mode only, `AuthButton` primary is `dark:bg-lime-400/50` (pressed `/60`), with white text at 4.7:1. That covers the sign-in sheet and its key screens.
  - **Unchanged:** light mode, and every other lime surface in both modes, keep the 20% tint.
  - **Verified:** in the web build, dark mode computes lime-400 at 0.5 alpha, and light mode still shows the pale tint.
- **Then, light mode too (Adam: "yes, sign in button only"):** `AuthButton` primary is `bg-lime-400/50` (pressed `/60`) in both modes. Normal text: 13.3:1 in light, 4.7:1 in dark. All other lime surfaces keep the 20% tint. Checked in the web build in both modes.
