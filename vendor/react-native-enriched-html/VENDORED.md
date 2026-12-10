# Vendored: react-native-enriched-html

This is the editor library the notes app uses, copied into the repo so it can carry **nested lists** before upstream ships them. The decision and its tradeoff are in `dev-docs/iteration-3-build-plan.md`, Decisions Log, 2026-12-02.

## What it is

| Layer | Source |
|---|---|
| Base | upstream tag `v1.3.0` (`a49b8e7ab43772f03bbb572a4930041910ea89e8`) |
| iOS nesting | PR #814, head `dd32d6b90d82e262d421494e31df766c237b3461` |
| Android nesting | PR #836 (draft, stacked on #814), head `e72d6de8eca70fb6ab800d705e8432b6af114c69` |
| Ours | the patches in `../react-native-enriched-html.patches/` |

Ours, in order:

- `0000`: how the merge's 7 conflicting files were resolved. The rule was to keep 1.3.0's behaviour and take the PR only where it's about list depth. In particular, 1.3's Enter-on-an-empty-item-exits-the-list (#859) and colour (custom style) state both survive.
- `0001`: Android `getEventDispatcher(reactContext, UIManagerType.FABRIC)`. 1.3.0 doesn't compile on React Native 0.83 without it. This was `patches/react-native-enriched-html+1.3.0.patch`.
- `0002`: **web nesting**, which upstream doesn't have:
  - the list item schema is `paragraph (list)?`;
  - `indentList` and `outdentList`;
  - Tab and Shift-Tab;
  - `depth` in `onChangeState`;
  - HTML conversion in and out;
  - the JS normaliser keeps a list inside its `<li>`.
- `0003`: the same normaliser fix in C (`cpp/parser/GumboNormalizer.c`), used by iOS and Android.

  Upstream's normaliser, on by default (`useHtmlNormalizer`), pours a nested list's items into the parent list. That flattens every nested list on load, on all three platforms. The PRs say they don't cover the normaliser.
- `0004`: **web reads native nesting cleanly**:
  - the nested list wraps below its item's text instead of beside it (CSS);
  - `trimNestedListWhitespace` stops pretty-printed `<li>a\n<ul>` reading as "a ".
- `0005`: **dashed lists**, Apple Notes' "Dashed List", on every platform. A fourth list kind beside bulleted, numbered and checklist (not a flag on the bulleted list), so Enter, merging, toggling, conflicts and nesting all keep the kind. The stored form is `<ul data-type="dash">`.
- `0006`: **web undo/redo** (app Stage 21). The instance gains `undo`, `redo`, `canUndo` and `canRedo`, which drive Tiptap's history on web and are no-ops on iOS and Android. Content set from outside (the note as it opens, and `setValue`) is kept out of that history, so ⌘Z can never revert another device's edit or empty a note just opened.
  - **Spec:** `toggleDashedList`, `dashedList` in the state event, and the `dashed_list` shortcut style.
  - **iOS:** `DashedListStyle` (marker `EnrichedDashedList`), drawn as a bar by `drawDash`.
  - **Android:** `EnrichedDashedListSpan` and its Input/Text variants. It is deliberately not a subclass of the unordered span, because `getSpans(clazz)` returns subclasses.
  - **Web:** `EnrichedDashedList` and its CSS marker.
  - **C normaliser:** keeps `data-type="dash"`.
- `0007`: **`setValueIfText`**, check-then-replace (app Decisions Log, 2026-12-05). `setValue` from JS lands on the native side asynchronously and overwrote anything typed in between (measured 0.86 s on Android). The new command replaces only if the editor's plain text, as `onChangeText` reports it, still equals the text the caller expected. The check and the replace run as one step on the UI thread.
  - **The answer:** `onSetValueResult { requestId, applied }`, sent before the replace's change events. The JS wrapper calls the caller's `onResult` directly from that event, not through a Promise, so the caller's bookkeeping is in place when the change events are handled.
  - **Android:** drops the IME's composing spans before replacing, and restarts input after, so Gboard doesn't re-apply a stale word.
  - **iOS:** `unmarkText` first.
  - **Web:** answers `true`, then replaces. Tiptap runs on the caller's thread, so there's no race.
- `0008`: **swipe-to-indent** (app branch `lists-swipe-and-account`, 2026-12-10). It nests or un-nests the list item **under a point**, not the one with the caret. A point that isn't on a list item's line does nothing. The selection is put back and the input isn't focused, so a swipe while reading doesn't raise the keyboard.
  - **`nestListAt(x, y, increasing)`:** a command, in the input's own coordinates.
    - **iOS:** `closestPositionToPoint:` after converting the point into the text view, which adds its scroll offset. A line check against `caretRectForPosition:` follows, then the existing `modifyListNestingInRange:`.
    - **Android:** `getOffsetForPosition` after a dp-to-px conversion and a line check. `modifyListNesting` gains an optional paragraph range in place of the selection's.
    - **Web:** `posAtCoords` and `coordsAtPos` from the component's top-left, then `sinkListItem` or `liftListItem` at that position, with the old selection mapped through the change. No `focus()`.
  - **`listSwipeNesting` prop (iOS and Android):** the native view recognises the swipe itself and calls the same code.
    - Why native: the Android text field calls `requestDisallowInterceptTouchEvent(true)` on every touch-down, so a gesture handler above it is cancelled before it can recognise anything.
    - **iOS:** two `UISwipeGestureRecognizer`s on the text view, recognising alongside its own. The point used is where the finger came down.
    - **Android:** judged at `ACTION_UP` by distance and time (≥ 48dp sideways, ≥ 2× the vertical, ≤ 500 ms), not by velocity. The text field then gets an `ACTION_CANCEL` instead of the lift, so it doesn't focus, raise the keyboard or move the caret. When it's already focused, the selection from touch-down is put back.
    - **Both:** a swipe starting within 24pt/dp of the left edge is left to the system's back gesture.
  - **Tests:** `src/web/__tests__/nestListAt.test.tsx`, 7 tests. jsdom has no layout, so the two coordinate calls are stubbed. The native halves were checked on the Android emulator and the iOS simulator; see the app's iteration-3 plan.

- `0009`: **no events while replacing the whole document (iOS)** (app branch `merge-guard`, 2026-12-10).
  - **What upstream did:** `InputHtmlParser replaceWholeFromHtml:` sets the plain text first and applies the styles afterwards. Setting the text moves the selection, and the selection handler emitted `onChangeHtml` straight away, so for a moment the whole note was reported with no formatting.
  - **What it caused:** the app saved that plain copy of a note it had only been handed from another device, which flattened a note on live.
  - **The fix:** `blockEmitting` is held for the duration of the replace, the same flag the library's own style reload uses, and the finished document is emitted once at the end.
  - **Verified:** on the iOS simulator, a nested version arriving from Android now produces a single formatted `onChangeHtml`, where it used to produce a plain one followed by the formatted one.

**Stored form, on every platform:** `<ul><li>a<ul><li>b</li></ul></li></ul>`. It's standard HTML, and the form both PRs write. Checklists nest as `<ul data-type="checkbox">`.

## What differs from the npm package

- **Code:** `package.json` points `main` and `exports` at `src/`, so Metro compiles the TypeScript like the app's own code, with no JS build step.
- **Types:** they come from `lib/typescript/`, declaration files generated in the clone with `npx tsc -p tsconfig.build.json --noEmit false --declaration --emitDeclarationOnly --outDir <dir>`.
  - Why not from `src/`: the app's `tsc` would then typecheck the library's source against the app's React Native types. NativeWind widens `style.cursor` to `string` there, which fails three library files that are correct on their own terms.
  - Regenerate the declarations whenever `src/` changes.
- **Native glue:** `android/generated` and `ios/generated` are React Native's codegen output for the component spec (`src/spec`). Upstream generates them at publish time (`includesGeneratedCode: true`), so they aren't in git.
  - Here they come from the app's own React Native: `node node_modules/react-native/scripts/generate-codegen-artifacts.js -p vendor/react-native-enriched-html -t all -s library`.
  - Regenerate whenever `src/spec` changes. The PRs changed it, adding `indentList`, `outdentList` and `depth`.
- **Kept for the podspec:** `author` and `homepage`, which `ReactNativeEnrichedHtml.podspec` reads.
- **Left out:** scripts, dev dependencies, example apps and docs.

## Tests (run in a clone, not here)

- The library's jest suite: 508 tests, including `src/web/__tests__/nestedLists.test.tsx`, `dashedLists.test.tsx`, `undoRedo.test.tsx` and `nestListAt.test.tsx`.
- `yarn typecheck:lib`.
- `cpp/tests/GumboParserTest.cpp`: 214 checks, including `NestedListsStayInsideTheirItem` and `DashedListsKeepTheirKind`.

## Taking a later upstream fix

1. Clone upstream and check out the new tag.
2. `git fetch origin pull/836/head:pr836 && git merge pr836`. Resolve conflicts with `0000` as the guide.
3. `git am ../react-native-enriched-html.patches/000[1-6]*.patch`, then `git apply` the plain diffs `0007`, `0008` and `0009` (not `git am` format).
4. Run the tests above, then copy `src android ios cpp Package.swift *.podspec react-native.config.js package.json LICENSE README.md` over this folder. Regenerate `lib/typescript` and the codegen output, and re-apply the `package.json` edits described above.

## Going back to npm

When upstream ships nested lists on all three platforms (check that the stored form is still `<li>a<ul>…</ul></li>`):

1. Set `"react-native-enriched-html": "<version>"` in the app's `package.json`.
2. Delete this folder and the `.patches` folder.
3. Re-check whether `0001` is still needed.
