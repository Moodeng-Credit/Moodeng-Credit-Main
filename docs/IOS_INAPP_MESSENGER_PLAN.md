# iPhone in Facebook's / Messenger's browser: getting through the Messenger step

Status: **plan only** (2026-10-17, Bangkok time). No code, no deploys. Companion to
[FB_BROWSER_AUTH_PLAN.md](FB_BROWSER_AUTH_PLAN.md).
Code references are to **`origin/staging`** (what's live). This checkout's branch is 209 commits behind it.

## TL;DR

- **The Messenger check itself works on iPhone.** Emma's test accounts were confirmed by the bot
  (10-16 22:12 and 10-17 11:11). What breaks is everything around it:
  - The buttons have no effect in Facebook's browser.
  - Leaving the page loses it.
  - Every new sign-up in Facebook's browser is now a **guest** account, which can't sign in anywhere
    else. So Safari can never pick up where they left off.
- **Today (Phase 1, client + one edge fn, no auth changes):**
  - Make copying the code actually work.
  - Drop the buttons that do nothing.
  - Replace the dead "Open in Safari" button with "⋯ → Open in external browser" plus a link we prepare in
    advance. Safari then lands on the code page, not the home page.
  - Have the bot reply with a **"Continue on Moodeng" link**.
  - Have the home page offer **"Continue where you left off"** when the browser is still signed in.
- **Next (Phase 2, ~1–2 days, needs your OK on the security design):** a one-time, 10-minute **resume
  link**. It signs the same person in wherever it opens (Safari, or Messenger's browser after Facebook's),
  and only for accounts still in onboarding. Guests need one extra decision (see 2c).
- **Don't block in-app browsers.** At most, show a soft prompt at the Messenger step on iPhone. Real
  iPhone in-app sign-ups are only ~3 a month (most rows are Emma's tests), so we learn from Emma's
  tests and recordings, not from funnels.

## 1. What happens today, button by button

Where the code lives:
- In-app browser detection: `src/lib/inAppBrowser.ts` (`detectInAppBrowser`, `openInSafari`).
- The Messenger card: `src/views/dashboard/components/ContactsStep.tsx` (lines ~162–180, 582–625, 779–860).
- The code-only page: `src/views/onboarding/MessengerHandoff.tsx` (`/fb/<code>`).
- The global "Open in Chrome/Safari" banner: `src/components/InAppBrowserNotice.tsx`.
- The test page: `public/messenger-test-ios.html` (#1200).

On an iPhone in Facebook's browser (`iosInAppMessenger`), the card shows the code, a **Copy** button,
**"Copy code & open Messenger"** and **"Or open Moodeng in Safari instead"**.

| Button | What the code does | What Emma saw | Why |
|---|---|---|---|
| **Copy** | `navigator.clipboard.writeText(code)`. On failure it silently does nothing (`copyMessengerCode`, ~l.582). | Nothing | Facebook's iPhone browser often refuses the modern clipboard call. Our code swallows the error, so "Copied" never appears and nothing explains why. |
| **Copy code & open Messenger** | Copies, stamps the tap (`mark_messenger_chat_opened`), waits up to 1.5 s, then `location.href = fb-messenger://user-thread/<page>` (#1199) | Nothing | The tap **did** run: there's a server stamp at 11:09:47 today. But Facebook's browser drops the `fb-messenger://` hand-off; George saw the same on 10-16 with code MDNG-5390B1. Inside Messenger's own browser there's also nowhere to "open": you're already in Messenger, behind the browser sheet. |
| **Or open Moodeng in Safari instead** | `openInSafari()` → `location.href = "x-safari-https://moodeng.app/fb/<code>?from=fb"` (#1199) | Nothing | `x-safari-https://` is an undocumented Safari scheme. Meta's iPhone browsers don't pass it on to iOS. The code comment already warns "NOT honored inside every webview". |
| **⋯ → Open in external browser** (Facebook's own menu) | Safari opens the webview's **current URL**, e.g. `/onboarding/connect` | Home page, progress gone | Safari has none of the in-app browser's storage. Emma was a **guest** (`signup_method = Email (no code)`, `is_anonymous = true`), and a guest can't sign in again, so the route guard sent her out. Incognito made no difference because nothing carries over either way. |
| Paste the code into our chat by hand | SendPulse "Confirm Facebook (typed code)" flow → `sendpulse-messenger-verify` | Sometimes nothing; via Page → Message it said "success" | It **worked**: Emma's 10-17 code was confirmed at 11:11:09. "Sometimes nothing" is probably a paste without the code. The real failure is that she **couldn't get back** to the page to see it go green and continue. |

The data behind this (Supabase, read-only):

| Account | Browser (UA) | Code issued | Tap stamp | Bot confirmed |
|---|---|---|---|---|
| emmaiscute132213312 (guest) | `FBAN/FBIOS` | 10-16 21:46 | — | never |
| emma+moodengtest (guest) | `FBAN/FBIOS` | 10-16 22:11 | — | 22:12 |
| emmiscutie (guest) | `FBAN/FBIOS` | 10-17 11:09 | 11:09:47 | 11:11 |
| userbuds (real borrower) | Facebook app at sign-up | 10-14 19:56 | — | **10-15 06:19 (10 h later, in Safari)** |

Neither guest session was ever refreshed. Emma never got back into those sessions.

**Messenger and Facebook look the same.** Emma's sessions all say `FBAN/FBIOS`, which is Facebook's
browser, even though she describes Messenger. Either Messenger's iPhone browser now identifies itself as
Facebook, or those taps were in Facebook. **We can't tell the two apart on iPhone, so the copy must cover
both.** That's also why the card says "You're in Facebook's browser". *Ask Emma which app it was.*

**Volume.** Sign-ups in the last 30 days: 84 total. 24 are iPhone (29%, so "90% Android" overstates it).
6 came from Facebook's iPhone browser, but 3 of those are Emma's tests. Guest sign-up
(`guest_signup_enabled`) has been on since 10-16 15:25. From now on, **every** email sign-up in
Facebook's browser is a guest account.

## 2. What works in Meta's iPhone browsers (2026)

| Approach | Verdict |
|---|---|
| `x-safari-https://`, `googlechrome(s)://` | ❌ Not passed on by Meta's browsers. Don't build on it. |
| `fb-messenger://`, `fb-messenger-public://`, `fb://profile/` | ❌/❓ `fb-messenger://` proven dead (10-16). The rest are in the test page (variants A, H, I) with **no results yet**. |
| `m.me/<page>?ref=…code` inside Facebook's browser | ❌ userbuds 10-14. Variants B–D untested on iPhone. |
| `m.me` with code **in Safari** | ✅ Works ("iPhones always do"). This is why Safari is worth getting to. |
| `messenger.com/t/…`, `facebook.com/msg/…` | ❓ Variants E–G, untested. |
| `navigator.clipboard.writeText` | ⚠️ Unreliable in these browsers. Fallback: a hidden textarea + `document.execCommand('copy')`, run **synchronously in the tap**. Also make the code selectable so a long-press can copy it, and short enough to type. |
| ⋯ → **Open in external browser** (manual) | ✅ The only reliable way out to Safari. It opens **whatever URL the page currently shows**, so we can set that URL in advance with `history.replaceState` (Phase 1c). Needs Emma to confirm that a changed URL and its `#` part survive. |
| Live updates + polling | ✅ Already built: a realtime subscription, a 3 s poll, a re-check when the tab comes back (`ContactsStep` ~l.402, 463, 517), and `messenger_code_verified` on `/fb/<code>`. The page **does** go green by itself, as long as the page is still alive. |

**Getting back on iPhone without a back button:**
- Swipe right along the bottom edge (the home-indicator bar) to return to the previous app.
- After a link opens another app, a "◀ Facebook" / "◀ Safari" link appears top-left for a moment.
- **Facebook's browser** keeps the page while you switch to the Messenger app and back.
- **Messenger's browser** is a sheet over the chats. To reach our chat you must close it, which throws the
  page away. That's Emma's point 5, and only a link *back* (Phase 1d / Phase 2) fixes it.

## Phase 0 — Today, no code (Emma, ~15 min)

1. **Run the test page from both apps:** `moodeng.app/messenger-test-ios.html?who=emma`, once opened from
   **Messenger** and once from **Facebook**. Answer each of A–J. Results go to PostHog as
   `messenger_link_test`, `round=ios_inapp`. This tells us whether any link opens our chat from inside.
2. **Does storage survive a close?** In Messenger: open a moodeng.app link, sign up as a guest, get to the
   Facebook step, close the browser (✕/Done), then tap the same link again. Still signed in? Same test from
   Facebook. If yes, Phase 1's "Continue" link is enough for people who stay in one app.
3. **Which app is it?** Note which app each test is in. The server sees `FBAN/FBIOS` for both, so her
   answer is how we tell them apart.
4. Pull PostHog (couldn't from here, Chrome wasn't connected):
   - `contact_verify_open_in_safari_tapped`.
   - `contact_verify_code_copied`.
   - `contact_verify_not_opened` where `ios_in_app` is set.

## Phase 1 — Quick wins (about half a day, one PR + one edge-fn deploy)

**1a. Copy that works.** In `copyMessengerCode` and `MessengerHandoff.copy`:
- Run `execCommand('copy')` first, synchronously, then try `navigator.clipboard`.
- Show "Copied ✓" only on real success. Otherwise show "Hold the code to copy it".
- Make the code `select-all` and large.
- Add `ok` / `method` to `contact_verify_code_copied`.

**1b. iPhone in-app card: no dead buttons.**
- Drop the `fb-messenger://` link on iPhone in-app browsers, unless Phase 0 finds a link that works (then
  use that one).
- New steps, written to fit both apps:
  1. **Copy code**.
  2. *In Messenger?* Tap **Done** at the top. *In Facebook?* Open your **Messenger** app.
  3. Open the **Moodeng Credit** chat (search for it), paste, send.
  4. Tap **Continue** in our reply. *Started in Facebook?* Swipe back to Facebook; this page turns green
     on its own.
- Keep the "waiting… turns green by itself" spinner.
- Copy is in Taglish-friendly simple English, like the rest of the step.

**1c. "Open in Safari" that does something.**
- Replace the `x-safari` button with a small how-to: "Tap **⋯** → **Open in external browser**" (an
  illustration of the iPhone menu), plus "Copy link" as a fallback.
- When the how-to shows, set the page's URL to `<current path>?fbcode=<code>` with `replaceState`.
- On load, a check near the routes in `App.tsx` handles `?fbcode=`:
  - **No session:** go to `/fb/<code>?from=fb`. That page already confirms Messenger in Safari with no
    sign-in.
  - **Session:** remove the parameter.
- Result: Safari lands on the **code page**, not the home page. Messenger opens with the code. The
  Facebook page turns green by itself, and the code page says "go back to Facebook".
- It doesn't yet *continue* the rest of onboarding in Safari. That's Phase 2.

**1d. The bot links back.**
- In `sendpulse-messenger-verify` (`followUpWithStatus`, ~l.106), always send a follow-up after a fresh
  confirmation: "✅ Connected! Tap to continue: https://moodeng.app/continue".
- New SPA route `/continue`:
  - **Signed in:** go to `getSignedInReturnPath()` (`src/hooks/useSignedInRedirect.ts`).
  - **Not signed in:** a friendly page: "Started in the Facebook app? Go back there, it's already green."
    Plus sign-in for non-guests.
- George: optionally add the same link to the SendPulse flow's own "Head back to the Moodeng app" text.

**1e. Home page: "Continue where you left off".**
- `/` is static (`vercel.json` → `public/landing/index.html` + `site.js`), so someone reopening
  moodeng.app always sees the marketing page.
- If `localStorage` holds a Supabase session (`sb-qplmmxynzxzkfxtayoqr-auth-token`), show a top button
  "Continue where you left off" → `/continue`.

**1f.** Keep the global `InAppBrowserNotice` hidden on this card, as today.

*Risk:* low. No auth changes. `/fb/<code>` and `messenger_code_verified` already exist and are public by
design: the code is the key.

## Phase 2 — Resume link: continue in Safari (or the other app) signed in (~1–2 days)

**2a. Design.**
- New table `session_handoffs`: `id`, `user_id`, `token_hash` (sha256), `source` (`'iab'` | `'bot'`),
  `created_at`, `expires_at` (+10 min), `used_at`, `created_ua`, `used_ua`, `used_ip`.
- **Creating a link:**
  - **(i)** The signed-in in-app page asks for one when the "⋯ → Open in external browser" how-to shows
    (this replaces 1c's `?fbcode=`). The page then reads `/continue#rt=<token>`. A new link is made every
    ~8 min while the how-to is open. A new link cancels older ones; at most 3 open per user.
  - **(ii)** `sendpulse-messenger-verify` makes one right after a code match and puts it in the 1d
    follow-up. It's sent only to the Messenger account that just proved the code.
- **Using a link:** `/continue` reads the `#rt=` part and removes it from the address bar at once. Then it
  POSTs the token to an edge-fn action, which:
  - marks it used in one step (`update … where used_at is null and expires_at > now() returning user_id`),
  - checks the account is allowed (2b),
  - creates a session with `_shared/mintSession.ts` (the same helper Telegram/LINE use since #1039),
  - and the page then calls `setSession`.
- **Function cap:** the action goes into an existing function, `reset-password` or `telegram-login`.
  No new function.

**2b. Safety (the account-takeover question).**
- **Who can use it:** borrowers still in onboarding only: `my_pre_kyc_gate()` true, no funded loan, not a
  lender or admin. Everyone else gets "please sign in". That limits the damage to accounts that hold
  nothing yet.
- **How long it lives:** one use, 10 minutes. Only the hash is stored.
- **How it travels:**
  - In the `#` part only. It never reaches Vercel or Supabase logs, or `Referer` headers.
  - It's used by POST, never by simply opening the URL. Messenger's link-preview bot fetches URLs but
    doesn't run our script, so it can't use up the link.
  - **PostHog records `$current_url` including `#`.** Remove the `#` part before PostHog starts, or
    blank it in `before_send`.
- **No effect on the takeover guard (#1176):**
  - Using the link never changes email, password or linked logins. It only adds a second session for the
    same person.
  - So `auth_email_proof` and the identities trigger are unaffected, and no email gets confirmed by it.
- **What it trusts:**
  - **(i)** "You had a live session a minute ago."
  - **(ii)** "You control the Messenger account that just sent the code." That's the trust the Facebook
    step already gives.
- **What's left:** someone who forwards the link, or shows it on screen, within 10 minutes. Acceptable for
  onboarding-only accounts.
- **Alerts:** to the admin Telegram when a link is refused for an account outside onboarding, or when one
  user has more than 3 failed tries.

**2c. Guests — needs a decision.** `mintSession` needs an email on the auth account. Guests (anonymous)
have none: their typed email is only *pending* until they confirm it. Options:
- **A (recommended, test on the local stack first):**
  - When a guest uses a link, the edge fn gives the account its existing placeholder
    `guest_<id>@moodeng.app` (`src/lib/phoneAuth.ts` `guestPlaceholderEmail`), confirmed. Then it creates
    the session.
  - The typed email stays in `user_metadata.guest_email`. `GuestAccountGate` re-sends the confirmation
    later (`resendGuestEmail`).
  - Needs: `auth_email_proof` must skip `guest_` like `telegram_`/`line_`. Block `@moodeng.app` at
    sign-up (FB plan A4).
- **B (no auth changes):** guests in Safari type the **8-digit code from their sign-up email**. That
  proves the inbox and confirms the email.
  - Downside: the code may have expired, and re-sending it needs the session they don't have.
  - Fine as a backup, weak as the main path.

## Phase 3 — Blocking / a stop-screen (not recommended now)

- **Hard block** ("open moodeng.app in Safari to continue") at the home page or sign-up:
  - It stops everyone *before* they've put in any effort, on Android too unless we target it.
  - Industry experience: a large share of people sent out of an in-app browser never come back.
  - We have no number of our own yet. `inapp_notice_shown` → `inapp_notice_dismissed` is the closest
    proxy.
  - With guests now built *for* the in-app browser (#1183), blocking would undo that.
- **What I'd do instead:** if Phase 1 + 2 still leave iPhone in-app people stuck, show a *soft* screen at
  the Messenger step on iPhone only. "Easiest on iPhone: open in Safari" (⋯ how-to + resume link) as the
  main path, and "Stay here" (paste the code) as the second.
- **Emma's poster idea:** posters with a QR code open in the camera → Safari, so they never hit this
  problem. A "copy the link into Safari" note only helps Facebook posts. Put one line in posts, not on
  posters.

## What to measure (PostHog 492261)

- **New events:**
  - `contact_verify_code_copied` gets `{ ok, method }`.
  - `ios_iab_external_howto_shown`.
  - `continue_opened { signed_in, via: bot|landing|handoff }`.
  - `session_handoff_created` / `redeemed` / `refused { reason }`.
  - `landing_continue_shown` / `tapped`.
- **Funnel:** iPhone + in-app borrowers, from Messenger card shown → code copied OK → bot confirmed
  (`contact_verification_codes.verified_at`) → **came back** (`contact_verify_confirmed` on the page, or
  `continue_opened`) → bio saved → call booked. Compare with iPhone Safari.
- **Main number:** share of iPhone in-app borrowers whose Messenger is confirmed **and** who reach the
  bio step within 1 hour. Today: 0 of 3 Emma runs; userbuds took 10 h.
- **Server-side check (SQL):** verified codes for users with `signup_browser = 'Facebook app'`, and
  whether `bio` / call booking follow.

## How Emma tests each phase (iPhone, a fresh guest each time, a personal Messenger account, not the Page)

| Phase | Steps | Pass |
|---|---|---|
| 0 | Above | We know which links (A–J) work and whether storage survives a close |
| 1a | In Messenger's browser and in Facebook's, tap **Copy**, then paste into Notes | Code pastes; "Copied ✓" only when it really copied |
| 1b + 1d | Messenger: Copy → Done → Moodeng Credit chat → paste → tap **Continue** in the reply | Lands on the bio step (or green Facebook step), no new sign-up |
| 1b (Facebook) | Copy → switch to the Messenger app → paste → swipe back to Facebook | Card is green on return |
| 1c | ⋯ → Open in external browser | Safari shows the code page → Open Messenger → confirmed; Facebook page green |
| 1e | Close the in-app browser, open `moodeng.app` again from the same app | "Continue where you left off" → right step |
| 2 | ⋯ → Open in external browser after the how-to; also tap Continue from the bot after starting in Facebook | Safari / the other app opens **signed in at the same step**; opening the same link a second time shows "link used" |
| 2 (safety) | Open a used link, a link older than 10 min, and a link for an account with a funded loan | All refused, with a clear message |

## Decisions for George

1. Ship Phase 1 (1a–1f) now? *(Recommend yes.)*
2. Resume link (Phase 2) with the limits in 2b: onboarding-only, 10 min, one use, `#` part only?
   *(Recommend yes, after Phase 0's storage test.)*
3. Guests: option A (placeholder email on first resume) or B (email code only)? *(Recommend A, tested on
   the local stack first.)*
4. No hard block of in-app browsers; a soft iPhone-only screen only if Phase 1+2 numbers stay bad?
   *(Recommend yes.)*
