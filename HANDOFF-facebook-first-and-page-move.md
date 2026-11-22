# Handoff: Facebook-first login + moving the Moodeng Page to U-Bridge

_Written 2026-11-24, about 17:00 Bangkok time (UTC+7). Paste this whole file into the new Claude session._

## What to do first in the new session

1. **Finish PR #1772** (Facebook-first UI): https://github.com/Moodeng-Credit/Moodeng-Credit-Main/pull/1772
   - Branch `fb-first-ui`. It is already pushed and the PR is open against `staging`.
   - Wait for CI "build (24)" to pass, then `gh pr merge 1772 --squash`. Repo auto-merge is not allowed.
   - Staging is production. Before merging, check that nobody else merged after the PR base. If they did, rebase or check first.
   - Before merging, take screenshots from the PR's Vercel preview URL with `?ph=1` (this makes the browser count as being in the Philippines). Take `/sign-in?ph=1` and `/sign-up?ph=1` (tap "No one invited me"), and send them to George.
   - The preview is ready: https://moodeng-credit-main-kcc8dtv2r-snak2etechs-projects.vercel.app (a `*.vercel.app` host shows the pages signed out).
2. **Move the Facebook Page and Instagram from portfolio G to U-Bridge**, but only after George says "go" (see below).

## Context: what is already live

| PR | What | Status |
|---|---|---|
| #1762 | Facebook login ON for everyone (Meta app 1190163573687726, U-Bridge, App Review approved email + public_profile) | live |
| #1763 | Facebook is the main button; Google is a small tile | live |
| #1767 | After Facebook makes a NEW account it asks "Have you used Moodeng before?", where "yes" signs out and sends them back to log in the old way; Facebook added on /continue; no guest accounts where Facebook leads | live |
| #1770 | Dashboard card "Next time, just tap Facebook" (supabase `linkIdentity`) plus DB function `release_new_facebook_signup()`, which frees the Facebook identity from a brand-new empty account when the person says "I've used Moodeng before" | live; Supabase **Allow manual linking turned ON** |
| #1772 | Solid blue Facebook button plus "We never post or message your friends."; phone becomes the second choice (outlined button; on sign-up it sits behind "Use phone number"); a phone whose last login used a code keeps its usual way bold; in the Philippines only the Google tile, LINE on sign-in only everywhere, TikTok tile only inside TikTok | **live** as #1773 (#1772 was tampered with by the malware kit, closed) |

- **Kill switch:** `VITE_FACEBOOK_LOGIN_ENABLED=false` (needs a redeploy). `?facebook=0` hides Facebook in one browser.
- **Phone login is kept everywhere** on purpose. 100 phone sign-ups in the last 30 days, and most phone accounts have no email, so removing phone login would lock them out.
- **Not yet tested end to end:**
  - a brand-new Facebook account signing up inside Android Messenger
  - a real "Connect Facebook" link from the dashboard, including the "already linked to another account" error
- **Sign-up counts by method, all time:**

  | Method | Accounts | Have borrowed |
  |---|---|---|
  | Google | 186 | 32 |
  | Email | 134 | 12 |
  | Phone | 103 | 16 |
  | Guest | 35 | 0 |
  | Telegram | 13 | 2 |
  | LINE | 2 | 0 |
  | TikTok | 1 | 0 |
  | Facebook (George's test) | 1 | 0 |

- **PostHog events to watch for a week:** `facebook_login_tapped`, `facebook_connect_shown|tapped|connected|failed|dismissed`, `signup_use_code_tapped`. Compare Facebook taps with Facebook accounts actually created.

## Moving the Page to U-Bridge

### Where things stand (checked 2026-11-24)
- George is now an **admin in the U-Bridge portfolio**. business.facebook.com/select shows "Emma Incharoensak — Verified" (U-Bridge, business_id `1338534870504694`), "G" (`1524041849344784`) and "George Lerner".
- **Page "Moodeng Credit"** (ID `1148756028310286`) is **owned by G**.
  - The Page's own access list (facebook.com/settings/?tab=profile_access) gives **Full control** to Emma Incharoensak, Emma Moodeng and George Lerner. So once G removes the Page, George (or Emma) can claim it into U-Bridge.
  - Partial access: "Moodeng stats bot" (Insights).
  - Arthur Nepomuceno has access outside the portfolio.
- **Also in G:**
  - Instagram `@moodengcredit` (`17841438076620482`), connected to the Page
  - ad account `1753194265984556`
  - pixel "Moodeng Credit | SEA"
  - apps, including Moodeng Messaging `2672948996473335`, which issued `FACEBOOK_PAGE_TOKEN`
  - WhatsApp account `2271494046977198` (coexistence)
  - partner SendPulse `995342600637408`
- **Conversation routing in G:** the Page has 2 partner apps and Instagram has 1.

**Safety check done (2026-11-24):** facebook.com/pages/?category=your_pages lists "Moodeng Credit" under "Pages that George Lerner manages". So George's access is direct and survives G removing the Page. G's conversation routing for the Page: default routing is **SendPulse**; no social or link routing paths. Instagram has 1 partner app.

**2026-11-24 ~18:30 BKK, George said go. Blocked at step 2:** G → Remove gives "Can't remove Page: a Page connected to an Instagram profile can't be removed from a business portfolio". Instagram has to be disconnected from the Page first (Page settings → Linked accounts). **Then (George: "just do it") went with partner access instead:** G assigned U-Bridge as Page partner with Everything (except sensitive actions); U-Bridge shows the Page as "G owns this". No move, Instagram untouched, routing unchanged. Next: try Phase 3 on partner access. G routing saved: Page default = SendPulse (Messages), partner apps ManyChat + SendPulse, no social/link paths; Instagram partner app = ManyChat, no routing paths.

### Steps (only after George says "go"; he does any passkey or 2FA himself)
1. **Before starting:** screenshot G's conversation routing settings (G → Integrations → Conversation routing) so they can be restored.
2. **G:** Settings → Accounts → Pages → Moodeng Credit → **Remove**.
3. **Straight away, in U-Bridge:** Settings → Accounts → Pages → **Add → Claim a Facebook Page** → Moodeng Credit.
4. **Do the same for Instagram @moodengcredit:** remove it in G, then add it in U-Bridge.
5. **U-Bridge shares the Page to G as a partner** (Pages → Moodeng Credit → Assign partner → business ID `1524041849344784`, with ads and content permissions). The ad account and pixel stay in G.
6. **Right after, check messaging:**
   - Conversation routing for the Page and Instagram: set it again in U-Bridge if it reset. A bad routing setup means inbound Messenger messages reach nobody, which has caused an outage before.
   - Send a test "hi" to the Page from a personal Facebook account. It should show in SendPulse and create a Discord #web-support ticket.
   - `FACEBOOK_PAGE_TOKEN` still works: a Graph `GET /me?access_token=…` returns the Page. Never print the token.
   - SendPulse's Messenger bot still replies to `menu`.
   - The Mac reminder relay (launchd, SendPulse dashboard) still sends.
7. **If something breaks badly:** remove the Page from U-Bridge and claim it back into G the same way.

### After the move (later phases)
- **Phase 3:** on Meta app `1190163573687726` (U-Bridge), add the Messenger use case and App Review for `human_agent` (7-day window) and utility messages. Then try matching Facebook-login IDs to Messenger IDs (ids_for_pages), which needs the app and the Page in the same business.
- **Phase 4:** move WhatsApp only when sending nears 250 messages a day. It needs SendPulse re-onboarding, about 10 templates re-approved, and contact IDs re-linked.

## Rules for working in this repo (from George's memory notes)
- Staging is production. CI "build (24)" must pass. Merge your own PRs as soon as CI passes. Deploy only your own merge.
- Use George's **Chrome** (Claude in Chrome), not the built-in browser.
- Never touch the macOS Keychain. Never type passwords; George does passkeys and 2FA.
- No real borrower names or phone numbers in commits, PRs or test fixtures.
- Supabase is at its edge-function limit, so put new logic in an existing function or a SQL function. Apply SQL yourself with the Supabase MCP (project `qplmmxynzxzkfxtayoqr`).
- Show times in Bangkok time (UTC+7).
- Other sessions switch branches in the main checkout, so work from your own git worktree.
- The worktree used here: `/Users/georgelerner/Claude/Moodeng/wt-fb-connect`, on branch `fb-first-ui`.

## Phase 3 status (2026-11-24 ~19:00 BKK)
- U-Bridge login app `1190163573687726` cannot add the Messenger use case (it's a Login-type app; Meta says all available use cases are already added).
- Moodeng Messaging `2672948996473335` (G) has Messenger, all at standard access. **Human Agent added at standard access.**
- Requesting advanced access ("Add to App Review") requires G to become a **Tech Provider (cannot be undone)** plus business verification. Stopped there; nothing accepted.
- Choices for George: (a) test whether human_agent already works at standard access on our own Page (cheap, try first); (b) make a new Business-type Messenger app in verified U-Bridge and send it to App Review (also puts it in the same business as the login app, which ids_for_pages needs); (c) verify G and become a Tech Provider.
- **Tested 2026-11-24 18:09 BKK:** a HUMAN_AGENT-tagged text through SendPulse (`message: {type:'MESSAGE_TAG', tag:'HUMAN_AGENT', content_type:'message', text}`) to George, 26.5h after his last message, was accepted with a Meta message id. So the 7-day human reply already works through SendPulse's own approved app. No App Review, Tech Provider or new app needed for this. Use it only for real human replies, not automated reminders.
- **LIVE 2026-11-24 18:20 BKK (#1774):** Discord Reply and admin inbox replies to Messenger now go out with the HUMAN_AGENT tag once the 24h window has closed, up to 7 days after the person's last message. Tested end to end on George's thread: admin send at 18:22 and Discord reply at 18:23 were both delivered.

## Move done (2026-11-24, ~20:20 to 21:00 BKK)
- U-Bridge now owns the Moodeng Credit Page, @moodengcredit Instagram (linked to the Page again) and the Moodeng Messaging app.
- G keeps WhatsApp, the ad account and the pixel. G has partner access to the Page (Everything except sensitive actions).
- Routing is unchanged: the Page defaults to SendPulse, with ManyChat and SendPulse as partner apps. Instagram has ManyChat. Inbound Messenger was confirmed at 20:28 BKK.
- Blockers we hit, for next time: Instagram must be disconnected first; then events dataset 1798121781419250 (unused) had to be unlinked in Events Manager.
- Still open: test "hi" messages on Messenger, WhatsApp and Instagram from George's phone; ask Emma about Tech Provider (needed for our own app's App Review).
