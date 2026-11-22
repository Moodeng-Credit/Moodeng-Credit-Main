# What we did on 15–16 Oct 2026, and what's left

Covers the new LLC in Meta, WhatsApp Business, WhatsApp reminders, login safety, and the "How can we reach you?" screen.

---

## ✅ Done

### 1. Meta business verification (Building Credit Asia LLC): started, not finished
- What to enter, from the Colorado Articles of Organization:
  - Legal name **Building Credit Asia LLC**
  - Registration number **20268269529**
  - Address **1500 N Grant St Ste N, Denver CO 80203**
  - Website **https://moodeng.app/** (not the staging dashboard link)
- **Stuck:** Meta only accepts a **US (+1) phone number** for a US business, and the Thai number can't be used.
- **Problem with the documents:** the Operating Agreement and Initial Resolutions say "Building Credit **LLC**", but the state filing says "Building Credit **Asia** LLC". Upload only the Articles of Organization to Meta, and get the other two redone with the correct name.

### 2. WhatsApp Business connected
- **+66 95 165 9077** is connected to SendPulse in coexistence mode, so the WhatsApp Business app keeps working alongside it.
- Until business verification is done, Meta caps it at **250 conversations a day that you start**.

### 3. WhatsApp payment reminders: built and live, but **switched off**
- **Who it's for:** borrowers whose phone can't show notifications.
  - Facebook's in-app browser, which never can.
  - iPhone Safari without the Home Screen app.
  - Notifications blocked, or failing twice.
- **What they see:** a **"Get reminders on WhatsApp"** card. One tap opens WhatsApp with their code already typed; they hit send. If WhatsApp doesn't open, the code and number are on screen to send by hand.
- **What they get:** WhatsApp messages for *due tomorrow* (only if no phone notification landed), *due today* and *overdue*. Replying **STOP** turns them off.
- **One switch controls everything:** the database setting `borrower_whatsapp_enabled` (currently `false`) turns on both the card and the sending.
- **Rule change:** Facebook is still required. A verified WhatsApp no longer counts *instead of* Messenger.
- PR: #1177

### 4. "How can we reach you?" is now **Step 1 / Step 2**
- **Step 1 · Connect Facebook**, then **Step 2 · Payment reminders** (phone notifications, or WhatsApp where those can't work).
- Step 2 shows **"Unlocks after step 1"** until Facebook is connected, in every flow.
- Screenshots: https://moodeng.app/new-login-screens (screens 15–18).
- PRs: #1178, #1179

### 5. SendPulse setup (WhatsApp bot)
- **"Confirm WhatsApp (reminders)"** flow: runs when someone sends a message containing **MDNG** and turns reminders on.
- **"WhatsApp STOP"** flow: runs on a message that is exactly **STOP** and turns reminders off.
- **3 reminder templates submitted to Meta**, all Utility category in English, each with a "Repay now" button to moodeng.app/repay. Status: **Pending** when submitted.
  - `moodeng_due_tomorrow`
  - `moodeng_due_today`
  - `moodeng_overdue`
- **AI auto-reply ("Standard reply") turned OFF** on the WhatsApp bot, so friends messaging your number don't get AI replies.

### 6. Login safety
- **"Confirm email" is ON** in Supabase. It was off for a few hours on 16 Oct; nobody signed up in that window.
- **Account-takeover guard is live but dormant.** If email confirmation is ever turned off, it stops someone from pre-registering another person's Gmail and taking over the account when that person signs in with Google. Tested 12/12 safely on the live database. PR: #1176
- **Telegram/LINE guessable passwords were already fixed** earlier (#1039). I checked that none of the 10 Telegram accounts still opens with the old password.

---

## ⏳ Left to do

### You
1. **Add funds in SendPulse** (Dashboard → Add funds). About **$5** is enough for months. Switch **off** auto-recharge unless you want automatic $20 top-ups.
2. **Click "Set owner"** on the WhatsApp bot in SendPulse. It warns that some features may not work without an owner.
3. **Get a US phone number** (OpenPhone or Google Voice), then finish Meta business verification for Building Credit Asia LLC. This unlocks:
   - "Continue with Facebook" login, which is already set up in Supabase;
   - more than 250 WhatsApp conversations a day.
4. **Fix the LLC documents** so the Operating Agreement and Resolutions say "Building Credit **Asia** LLC".
5. **Tell me when Meta approves the 3 templates**, or ask me to check.

### Me, after the templates are approved and funds are added
1. Flip `borrower_whatsapp_enabled` to `true`. The WhatsApp card appears and reminders start sending.
2. Run a real end-to-end test from a **second phone**, since your own number can't message itself:
   - send the code, and check the card turns green;
   - receive a reminder;
   - send STOP.

### Optional next
- **Test notification when turning reminders on:** send one immediately and check it actually arrives. That catches phones where notifications "turn on" but never show up.
- **Facebook Login** once business verification is done:
  - make the Meta app Live;
  - get Advanced Access for `public_profile` and `email`;
  - show a friendly message for Facebook accounts that have no email (common in the Philippines).
- **Before ever turning email confirmation off again:** block sign-ups that use our own `@moodeng.app` addresses.
- **Tidy your main project folder:** it's on an old branch, 180+ commits behind staging, with unused Telegram/LINE edits and `scripts/rotate-social-login-passwords.sql` from a session whose fix was already live. These can be discarded.

---

## Reference
- Plans: `docs/WHATSAPP_REMINDERS_PLAN.md` and `docs/FB_BROWSER_AUTH_PLAN.md` (on staging). Parts of the auth plan were overtaken by the phone/email-code login that shipped in #1168–#1172.
- WhatsApp bot (SendPulse) id: `6ad10bbcbd345e7b0f09c494`
- Supabase project: `qplmmxynzxzkfxtayoqr`
- PRs merged: #1176, #1177, #1178, #1179
