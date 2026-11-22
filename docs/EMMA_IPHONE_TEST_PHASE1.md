# Emma's iPhone test: Messenger step in Facebook's / Messenger's browser (Phase 1)

About 15 minutes. Use your iPhone, with your **personal** Messenger account (not the Moodeng Credit Page).
Start each test with a **new guest sign-up** (a fresh email, e.g. `emma+t1@…`, `emma+t2@…`).
After each test, note: **which app** (Messenger or Facebook), **what happened**, and a **screenshot** if
something looks wrong.

## Test 1: in Messenger, paste the code (the main way)

1. In Messenger, open a chat where someone sent you `https://moodeng.app` and tap the link.
2. Sign up as a guest and go to **Connect Messenger**. Tap it.
3. Tap **Copy code**.
   - ✅ Pass: the button says **Code copied ✓**.
   - ❌ Fail: it says "Copy didn't work here". Then press and hold the code, tap Copy, and continue.
4. Tap **Done** (or ✕) at the top. You're back in Messenger.
5. Open the **Moodeng Credit** chat (search for it), paste the code, and send it.
6. The bot replies "✅ Your Facebook is confirmed", then a few seconds later
   **"👉 Tap here to continue where you left off: moodeng.app/continue…"**. Tap that link.
   - ✅ Pass: Moodeng opens on the **next step** (the bio / "tell us about yourself").
   - ❌ Fail: it says "Go back to where you started". That means Messenger's browser forgot the
     sign-in when you closed it. **Tell us; this is the key answer.**

## Test 2: in Facebook, switch to Messenger and come back

1. In the **Facebook app**, open a post or message with `https://moodeng.app` and tap it.
2. Sign up as a guest, go to **Connect Messenger**, and tap **Copy code**.
3. Press the Home bar / swipe up, and open the **Messenger** app. Open the Moodeng Credit chat, then
   paste and send the code.
4. Go back to Facebook: swipe right along the bottom edge of the screen, or tap **◀ Facebook** at the
   top left.
   - ✅ Pass: the Moodeng page is still there and has turned **green (Verified)** by itself, or turns
     green within a few seconds.
   - ❌ Fail: the page reloaded to the start, or never turns green.

## Test 3: "Or open in Safari instead"

1. In Facebook's (or Messenger's) browser, go to **Connect Messenger** with a new guest, and tap it.
2. Tap **Or open in Safari instead**. Steps appear.
3. Tap **⋯** at the top, then **Open in external browser** (or Open in Safari).
   - ✅ Pass: Safari opens a **"Connect on Messenger"** page with your code (not the moodeng.app home page).
   - ❌ Fail: Safari shows the home page. **Tell us**; it means Meta's menu doesn't pass the address on.
4. In Safari, tap **Open Messenger**. Messenger opens and confirms you (tap Get Started if asked).
5. Go back to Facebook (◀ at the top left, or swipe along the bottom).
   - ✅ Pass: the Moodeng page is **green**.

## Test 4: reopening moodeng.app

1. After Test 1 or 2, close the in-app browser.
2. In the **same app**, tap a plain `https://moodeng.app` link again.
   - ✅ Pass: a purple **"Continue where you left off →"** button at the bottom takes you back to your step.
   - ❌ Fail: no button (you were signed out). Note which app.

## What to send George

For each test: the app (Messenger/Facebook), ✅ or ❌, and a screenshot of anything odd. The answers to
**Test 1 step 6** and **Test 3 step 3** decide whether we build Phase 2, the one-time "resume link"
(docs/IOS_INAPP_MESSENGER_PLAN.md).
