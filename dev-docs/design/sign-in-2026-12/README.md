# Sign-in polish, December 2026

Before and after shots of the email sign-in flow and the account menu, for deciding which screens stay.

- **Captured:** 2026-12-09, on the dev stack, using Mailpit (dev's mail catcher) instead of a real inbox.
- **Native shots** (`.png`): the "Auth test" iPhone 17 Pro simulator, iOS 27.2.
- **Web shots** (`.jpg`): the menu and the new-device screens, captured from the web build at phone width.
  - The menu needs a gesture-handler tap, which the simulator can't send.
  - A browser session is a fresh "device" for the same account.
- **Decisions:** in `dev-docs/iteration-3-build-plan.md`, "Sign-in polish".

## 1. New account, by emailed link

| Step | Before | After |
|---|---|---|
| Sign-in sheet | ![](before/01-sign-in-sheet.png) | ![](after/01-sign-in-sheet.png) |
| Email typed | ![](before/02-email-entered.png) | ![](after/02-email-entered.png) |
| Check your email | ![](before/03-check-your-email.png) | ![](after/03-check-your-email.png) |
| Link opened | ![](before/06-link-opens-second-sheet.png) → ![](before/07-after-link-settles.png) | ![](after/06-link-opens-recovery-code.png) |
| Save the code | ![](before/08-save-code-keyboard-covers.png) | ![](after/06-link-opens-recovery-code.png) |
| Type it back | — | ![](after/07-type-it-back.png) |
| Signed in | — | ![](after/08-signed-in.png) |

**Changes:**
- Title "Sync Account" → "Sign in".
- One line saying what signing in gives you.
- A labelled email field; the keyboard's return key sends.
- Larger buttons with a real Google mark.
- "Open Mail" on iOS.
- Resend with a 30 s countdown, where before a second tap did nothing.

**Bugs fixed:**
- The sheet reappeared over "Save your recovery code" (before 06 → 07).
- The keyboard covered the code (before 08).

**Steps:**
- Unchanged in number: menu → email → link → save code → type it back → Done.
- Every step now leads straight to the next one; nothing to dismiss in between.

## 2. Code instead of link (dev and self-host only)

| Before | After |
|---|---|
| ![](before/04-code-entry.png) | ![](after/04-code-entry.png) ![](after/05-wrong-code-and-resend.png) |

- **Before:** the resend gave no feedback (before 05; Mailpit got 2 emails).
- **After:**
  - The sixth digit submits by itself.
  - A wrong code says so in words.
  - The sheet scrolls, so the number pad no longer hides Verify or the error.
- **Hidden on live:** `EXPO_PUBLIC_EMAIL_CODE=false` in the `live` build, because live's email carries no code.

## 3. Same account on a new device

| Unlock | Link from a device | Start over |
|---|---|---|
| ![](after/10-new-device-unlock-web.jpg) | ![](after/11-link-from-device-web.jpg) | ![](after/12-start-over-web.jpg) |

- **Unchanged:** the steps.
- **Changed:**
  - **Buttons:**
    - Unlock is lime.
    - "Link from a signed-in device" is an outlined button, an alternative of equal standing.
    - Start over stays a red text link.
  - **Copy:**
    - The link instructions now match the new menu.
    - The ERASE box no longer shows a dark placeholder that looked already typed.

## 4. Account menu

| Signed out | Signed in | Tapping your name |
|---|---|---|
| ![](after/09-menu-signed-out-web.jpg) | ![](after/13-menu-signed-in-web.jpg) | ![](after/14-manage-account-user-devices-web.jpg) |

- **Before:** a bare red "Sync" item, or "Manage Account" when signed in, at the bottom of the menu.
- **Now:** one two-line row at the top.
  - The red badge says "Sign in" until there's an account.
  - Then the row shows your initials and name (or email), with "User Devices" underneath.
  - Manage Account's device section is renamed to match.

## For you to decide

1. **Which steps to cut.** The candidates I'd look at first:
   - **"Type it back":** it proves the code was written down, at the cost of 12 typed words.
   - **"Open Mail":** useful only if Mail is the inbox.
2. **Contrast on the lime buttons. Decided: a borderless light-lime tint with normal-coloured text, everywhere lime sits behind text or an icon** (Adam, 2026-12-10). It replaced a brief "dark text on solid lime". See the iteration-3 Decisions Log. White text on `lime-500` is about 2:1, under the 4.5:1 readability guideline.
   - This was already the case for the sheet before; now every key screen uses it too.
   - Fix options:
     - dark text on lime;
     - a darker lime (`lime-700` passes).
   - It touches the app's accent, so I left it.
3. **Web sign-in by email link.** The link always redirects to `notes://` (`REDIRECT_TO` in `lib/auth/oauth.ts`), so a link opened in a desktop browser can't land in the web app.
   - The web shots above were taken by opening the token on `localhost:8081` by hand.
   - This predates the polish and isn't fixed here.
