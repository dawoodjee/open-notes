# Iteration 4 — build plan

**Status:** backlog only. Not planned yet. Each stage gets its own plan, made in Plan Mode, before it starts.

## Candidate scope (Adam, 2026-12-09)

### 1. Sync hardening: the most important feature after writing notes
- **Seal the remaining sync bugs.** Start from what's already known:
  - the unexplained Android self-duplication ("f1 f2 f5 f4 f31…", iteration-3 investigation, 2026-12-04);
  - the `app:sync` Issues row, never yet seen on a device;
  - a device returning from a long offline spell (upload coalescing landed 2026-12-09; check it holds at scale on a real device).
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
- Delete `~/React/notes-apk/backups/live-2026-12-08.sql` once 0.2 has settled. It holds sign-in tokens.
- Dev test accounts from 2026-12-09 (`linksim-…`, `scene-…`, `skills-…`); harmless.
