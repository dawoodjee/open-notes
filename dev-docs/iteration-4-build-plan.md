# Iteration 4 — build plan

**Status:** backlog only. Not planned yet. Each stage gets its own plan, made in Plan Mode, before it starts.

## Candidate scope (Adam, 2026-12-09)

### 1. Sync hardening: the most important feature after writing notes
- **Seal the remaining sync bugs.** Start from what's already known:
  - the unexplained Android self-duplication ("f1 f2 f5 f4 f31…", iteration-3 investigation, 2026-12-04);
  - the `app:sync` Issues row, never yet seen on a device;
  - a device returning from a long offline spell. Upload coalescing landed 2026-12-09; check it holds at scale on a real device.
    - **What should happen to its offline edits (Adam, 2026-12-10):** "is it possible to try and merge? how does apple resolve this conflict?" and "same as apple notes".
    - **Apple Notes:** it merges automatically, with no time limit and no conflict copies. Two lines added offline on two devices both survive. Apple doesn't publish how; its "TopoText" patent describes a graph-based merge where combining devices is a union.
    - **Ours already merges** every upload (three-way, on HTML). The gap:
      - when a merge can't be made whole, "this device wins" (2026-12-10), and a device stale for days would be "this device";
      - fuzzy placement can still misplace edits in repetitive text.
    - **The stage plan decides:** whether the stale device should lose those fallbacks, and whether a structural merge (on the document, not the HTML string) or a CRDT is worth it.
- **Sync indicator:** subtle and minimal, like iOS Notes. It sits on the list view, just below the nav bar.
- **Pull down on the list to sync now.**

### 2. Standardise and beautify sign-in, its screens, and the menus
Match the app's overall theme and feel. That covers the sign-in sheet (email link, code fallback, Google), the key screens (save code, unlock, link a device, start over), and the ⋯ / avatar menus.

**Already done in iteration 3 (2026-12-09)**, see the iteration-3 Decisions Log entry "Sign-in polish" and the gallery `dev-docs/design/sign-in-2026-12/README.md`:
- **One shared button component** (`AuthButton`) on the sign-in sheet and every key screen.
- **Sign-in sheet:** "Sign in" title, labelled email field, Open Mail, resend with a countdown, plain-language errors.
- **Account row in the ⋯ / avatar menu:** two lines (badge, then name or email, then "User Devices"), with a red "Sign in" when signed out.
- **The emailed link works on web** (iteration-3 plan, "Web: the email sign-in link…").

**Still open here:**
- The gallery's decisions for Adam:
  - which steps to cut ("Type it back", "Open Mail");
  - white-on-lime contrast (1.9:1);
- Google flow polish;
- the rest of the ⋯ menus;
- the hands-free testing below.

**Requirement (Adam, 2026-12-09): sign-in and linking must be testable without anyone touching a device.** What matters is which screens appear, their layout and look, what success and error screens show, and how many steps and options each flow has. Proposed approach, for the stage plan:
- **Simulate the provider, not the app.** On dev, a Mac-side script mints a session for a test account (Supabase admin API) and delivers the same `notes://` redirect Google or the email link would, into the simulator (`simctl openurl`). Every line of the app's sign-in code runs; only Google's page and the inbox are skipped. Nothing test-only ships in the app. Finish with one real Google run.
- **Scenario runner plus a screen gallery:** each scenario is scripted, each step captured, and the result published as a page per scenario showing screens, step count and options. Scenarios:
  - new account;
  - returning account on the same device;
  - returning account on a new device: unlock with the code, link a device, or start over;
  - Google, new and existing account;
  - spent link;
  - cancel at each step;
  - offline;
  - switching accounts.

  Use the web build in the browser pane for text and layout (readable DOM), and iOS and Android for native link handling and the keychain.
- **Show code entry only where a code can arrive: decided and built (2026-12-09).** Adam chose the per-stack build setting: `EXPO_PUBLIC_EMAIL_CODE`, off in `eas.json`'s live profile. Iteration-3 Decisions Log, "Sign-in polish".

### 3. Polish the floating format bar
It looks cluttered, and expanding it looks unrefined.

### 4. Undo that keeps its history (Adam, 2026-12-10)
"Undo isn't working to satisfaction. It's usually got no history." Two causes are known from the code:
- **History is in memory only:** `lib/notes/undoStore.ts` holds it until the app closes, as decided 2026-12-04. On a phone, iOS and Android end apps in the background often, so it is usually gone.
- **Every version from another device wipes it:** `resetTo` in `RichEditor.handleChangeHtml`. With two devices syncing, a note's history rarely survives a minute. Seen 2026-12-10: Undo was greyed out on both devices right after the flattened-note incident.

The stage plan decides how long history should last (per note? across launches?) and how undo should treat other devices' edits (step over them, or undo only this device's).

## Pending device tests (Adam, 2026-12-10: "group all the pending tests and do them at once later")
Run together in one session with both devices to hand. **The 0.2.4 checklist** (24 checks in run order, including the 0.2.4 visual changes: lime tints, the "Sync" menu row, the sign-in button) is at https://claude.ai/artifact/6a41YTgapM6CuiVEJdFXUx. It's private to Adam, and "Copy results" gives text to paste back. The list below is its source:
1. **0.2.3 swipe to indent,** on the phone and iPad:
   - while reading, then while editing;
   - the same note on both at about the same time: formatting must survive, and Issues may show "this device's version was kept".
2. **Google sign-in under the iOS 27 scene lifecycle** on the iPad: sign out, then sign in with Google, with the recovery code or the phone's QR ready. It also checks that the duplicate "Check your email" screen is gone on a live build.
3. **Menu:**
   - "Account & Devices" row and sheet title;
   - Issues empty after normal use;
   - smaller bullets, and — next to • in the format bar.
4. **Swipe edge cases:**
   - iOS: a swipe from the far left edge still goes back, not nest;
   - Android: whether a vertical drag on a short note raising the keyboard also happens on 0.2.1, or is new.

## Carried in from iteration 3: where each was deferred, and what forces it

| Item | Deferred in | What forces it |
|---|---|---|
| **Expo SDK 58 upgrade**; delete `plugins/withSceneLifecycle.js` | iteration 3 Decisions Log, 2026-12-08 (iOS 27 scene lifecycle) | Any further Expo or React Native update; the plugin's guard throws if the template changes |
| **Custom SMTP** for sign-in email; unlocks the code template on live | Decisions Log, 2026-12-08 (link sign-in) | Before live is opened to anyone but Adam |
| **PKCE** for the email link and Google | same entry | Same moment as custom SMTP: tokens in the `notes://` URL |
| ~~**Double "Check your email" screen**~~ **fixed 2026-12-09** (`app/+native-intent.tsx`), proven on the dev simulator; confirm on the 0.2.1 devices | "Release 0.2 to live" | Checked during the 0.2.1 install (iteration-3 plan, "Release 0.2.1") |
| **Issues noise:** "Couldn't check the note's title line (Component unmounted)" | release rehearsal, 2026-12-08 | Small; anytime |
| **Google sign-in flow polish** (Adam: works, "needs perfecting") | 2026-12-09 | Folds into stage 2 |
| **iPad 7-day re-sign:** Sideloadly (Adam, 2026-12-09), or the paid Apple program for TestFlight | 2026-12-09 | Every 7 days until automated |

## Housekeeping (not features)
- ~~Delete `~/React/notes-apk/backups/live-2026-12-08.sql`~~ **done 2026-12-11** (Adam: "delete"). It held sign-in tokens, and it was the only copy of the to-do note's formatting from before 2026-12-10. Adam chose not to recover that.
- The 0.2.2 GitHub release is left as it is, with no pointer to 0.2.3 (Adam: "no").
- Dev test accounts from 2026-12-09 (`linksim-…`, `scene-…`, `skills-…`); harmless.
