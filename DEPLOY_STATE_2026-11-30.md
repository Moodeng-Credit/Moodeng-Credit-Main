# Release deploy state — 2026-11-30, 23:10 Bangkok

Written so any session (or George) can pick this up if the chat that ran the deploy stops.

## Done on live (project qplmmxynzxzkfxtayoqr)
- 22 release migrations applied by hand, in the order of `DEPLOY_ORDER_FINAL.md` (scratchpad), from commit `c24bb0d3a`, each recorded in `supabase_migrations.schema_migrations` under its repo version.
- 39 edge functions deployed one at a time from the same commit (bulk deploy is refused: function cap). No verify_jwt value changed.
- State after: every new switch off, `voucher_rewards = vouchers`, ladder gate CLOSED (`app_private.ladder_live()` = false), 0 holds, 0 claims, DB 82 MB.
- Rolled-back borrower loan request test passed before and after (script: scratchpad `deploy/s0a-full.sql`).

## Website: LIVE 22:57 (PR #1911 squash-merged as fe8e64c35; 9 functions redeployed 22:48–22:52 from 8ad62af3a; migration record 20261130180000 statement_read_failed renamed to 20261130180500 on live)
- Stage 1 ON 23:05: repeat_autofund = observe, repay_source_card = on.
- DB had startup timeouts 22:13–22:29 and a server restart 22:30 (cause unknown); jobs fine since 22:31.
- prescreen_config.intake / .interview are GLOBAL switches (no test list): turning them on changes registration for every new applicant.

## 2026-11-30 later
- 23:15 stage 2 ON: prescreen_config.intake = true, interview = true (every new applicant); statement_required = test, statement_test_users = all 112 is_test accounts.
- 23:39 follow-up migrations 20261201090000_voucher_mode_copy + 20261201100000_privacy_consent applied; 5 functions deployed; PR #1938 merged 23:54 (7d5349836), site live 00:01. Switches voucher_rewards=vouchers, privacy_consent=off, campaign_lucky_try=off.
- Building (agents, own branches from staging): privacy-fixes (Messenger password redaction, fee columns private), duplicate-accounts, screening-gaps (Emma), invites-pandesal-share, howto-steps research, filipino-review.

## NOT done
1. ~~**Website.**~~ (done, see above) PR #1911 (`release/tiers-data-games`) is open and NOT merged. Do not merge it yet: with the gate closed the new site shows wrong "Your next loan" numbers, a rewritten /credit-levels page, "first loan" instead of "$15", and /base-games playable. An agent is fixing this in the scratchpad worktree `wt-rel2` (local commits, website files only, nothing under supabase/).
   Then: merge `origin/staging` into the branch, run vitest + tsc count + build + `check:bundle --strict`, push, wait for CI "build (24)", check the PR head equals the local commit, squash-merge #1911.
   If any commit after `c24bb0d3a` touches `supabase/`, those functions/migrations must be redeployed from the new commit.
2. **Gate stays closed.** Opening the tier rules (G1/G2) is a separate decision by George.
3. **Stages.** Nothing is switched on. Order: admin/observe → income questions + interviewer + statement for test accounts → tiers + claims → pace → base lessons → fee discount → Pandesal spend/bakery/hub/games → vouchers to Pandesal.
4. **Follow-up branch `voucher-mode-copy`** (scratchpad worktree `wt-voucher-copy`, local only): voucher wording by mode, Moo-Spin retired for borrowers, "illegal OLA" wording, privacy consent card + notice (needs a Philippine privacy lawyer), campaign lucky try. Needs its own PR, migration(s) and 5 function redeploys after #1911 is merged.
5. **To remind George:** invites pay Pandesal instead of USDC (partners keep money); shareable "share your win" cards that never say the person borrowed (spec 6u).

## Known issues to handle
- Passwords borrowers type in Messenger for locked PDFs are saved in the team card / contact events (from #1913/#1922): redact.
- The fee discount columns on loans are readable by anyone: move before the fee discount is switched on.
- Not verified: real phones, real statements through the real AI, concurrency, Taglish wording.

Scratchpad: /private/tmp/claude-501/-Users-georgelerner-Claude-Moodeng-Moodeng-Credit-Main/a8ab9ce7-cc94-4276-80c3-5e10802ad83d/scratchpad
Decisions doc: docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md

## Morning rollout schedule (owner: "u do it"), 2026-12-01, Bangkok time
Scheduled in the deploy session (session-only; if that session stops, do these by hand in this order, checking health and the previous stage first):
- 08:07 Stage A: statement_required = on (everyone), income_ask on. Hotfix must be live first.
- 10:37 Stage B: ladder gate G1 + G2, then limit_claims = on.
- 13:07 Stage C: pace engine (test 30 min, then all), Base lessons on.
- 15:37 Stage D: Pandesal for everyone (prices/prizes set generously), invites pay Pandesal, share wins on. Vouchers → Pandesal NOT automatic: needs templates/SendPulse/Messenger menu/Facebook posts first.
- Already on (00:00–01:40): privacy_consent = on, duplicate_account_help = on; games/hub/bakery/caps/pandesal_spend in test for the owner only.

- 11:17 (cron cefda27d): after Stage B, if ladder_live() = true, copy docs/ladder-gate-open/public/* over public/ (how-to-borrow cards, credit-levels landing) via PR. Gate closed = skip.
- call_lesson (before-your-call lesson in registration) must NOT go on for borrowers before ladder_live() = true: its "when to pay" slider describes the new early-pay growth.
- 04:20 audit of made-but-unconnected work: cards v2 (35 Gemini images) + which-loan card sit behind build flags nobody sets → agent making them runtime switches (cards_v2, which_loan_card; test for owner first). Income-card pictures (prototype intake-warm) never moved in → agent building behind intake_pictures. Leftover unused art: palayok/sipa/preso/tugboat fiesta set, bakery bag, sling/basket poses (scratchpad only).

- 04:30 Wardrobe LIVE for owner only: migration 20261201203000_moodeng_wardrobe applied, PR #1952 merged (a1efe5974); wardrobe = test, wardrobe_test_user_ids = owner. Borrowers: off. Turn on for all only after pandesal_spend = on (Stage D) and the owner has looked.

- 05:05 Daily routine + games LIVE (owner-only via existing pandesal test switches): migration 20261201190000_daily_pandesal_loop applied 04:58, PR #1953 merged (2e4b860d8). today_state() for owner: on, daily spin ready. Bangka hidden, Chomp is the 4th game. No functions changed.

- 05:55 Income question pictures LIVE (owner-only): migration 20261201213000_intake_pictures applied, PR #1954 merged (136d2c3d5); intake_pictures = test, test list = owner. Owner is already registered, so seeing it needs a fresh test sign-up added to the list (or flip to on after he has looked at the screenshots in scratchpad/showme/intake-pictures/).

- 07:10 Call lesson LIVE (owner-only): migration 20261201223000_call_lesson applied, PR #1955 merged (a55147d16), 5 fns redeployed from it (video-call-reminders, calcom-round-robin jwt; calcom-webhook, sendpulse-events, sendpulse-messenger-verify no-jwt; verify_jwt unchanged). call_lesson = test (owner). Loan-request rollback test passed after. wt-deploy now at a55147d16. Do NOT set call_lesson = on before ladder_live() = true, and only after the owner has looked.

- 07:35 Painted cards v2 + which-loan card LIVE (owner-only): migration 20261201233000_card_switches applied, PR #1956 merged (126a3abf1); cards_v2 = test, which_loan_card = test (owner). card_switches() for owner = both true. Overview page for George: https://claude.ai/artifact/EXqp4kzTiBsNK9pqxceLHz

- 08:55 STAGE A HELD (nothing switched). Health fine (0 cron failures, 81 MB, 0 holds, loan test OK; hotfix #1945 live incl. check-loan-input). But ZERO sign-ups 18:47 → 08:12 (13.5 h; previous evenings 2–11/hour, Messenger traffic continued 19–21h) and zero pre-screenings 21:21 → 08:24, so the new registration (intake + interviewer, on for everyone since 23:15) had no real applicant overnight. Sign-ups resumed 08:12/08:15; first real applicant in the new intake started 08:24, draft saved 08:48. Stage B/C/D crons cancelled; check-only cron 10:07. Waiting for George (ads off last night?) before any stage.

- 09:05–09:20 OWNER: "turn it all on". ALL STAGES ON: statement_required=on, income_ask=on; ladder gate G1+G2 (09:13, marked 0, holds 0); limit_claims=on, income_refresh_days=60; pace_settings.mode=all (test first, loan test OK); base_lessons={"mode":"on"}; plays_per_day override removed (3); pandesal_spend/hub/games/caps/bakery/feed_reminder=on; invite_reward=pandesal; share_wins=on; wardrobe, call_lesson, intake_pictures, cards_v2, which_loan_card, money_history, why_now_card, repay_check_in, campaign_lucky_try = on. Rolled-back loan request OK after each loan-touching step. NOT on: voucher_rewards (still vouchers: needs new templates/Messenger menu first) and fee_discount (needs the wallet allowance checked). Gate-open static files: PR #1957. PostHog overnight: only 4 people reached /sign-up (29 the night before) → traffic dropped, not a mass stuck point.

- 10:38 VOUCHERS → PANDESAL (owner "Yes, do it all"): PR #1959 merged (76e22cfbc: 🥖 streak line, "streak bonus", /sms-test no voucher); voucher_rewards test (2 cut over) → pandesal + cutover again (stamp 03:38:48Z, 572 cut over, 28 grandfathered keep their real vouchers); sms_test_max_rewards = 0. Awards: on time 10, 3 in a row 15, 5 → 25, 10 → 50. Reminder functions match staging. Templates needed no change (none mention vouchers); SendPulse flows clean. Rollback: voucher_rewards = vouchers (keep the zz_ gates). Malware force-push 09:46 onto 5 merged branches → all 5 deleted (owner OK); staging clean.

- 13:00 VERCEL RATE-LIMITED (Hobby 100 deploys/day): every staging merge after 11:56 (c3dcb1f70) failed "retry in 24 hours". Not live: #1977 proof required, #1978 lesson polish, #1981 staging-only deploys, + other sessions' #1970–#1976. WAITING TO APPLY after the site deploys (app first!): migration 20261202070000_proof_required (from main repo checkout), then deploy check-loan-input (jwt) + sendpulse-events (no-jwt) from scratchpad/deploy-proof (= live code + only the 2 proof files; staging also holds #1969's undeployed COE code in _shared/preScreening.ts). Watcher task checks every 5 min.

- 13:33 EARLY RULE FOR ALL (owner: early repayers play to grow): migration 20261202080000_early_rule_all APPLIED (early_rule_all_from = 2026-12-01T06:32:58Z; rollback = clear that setting). Loan test OK. PR #1982 (app card + Messenger text + 14 functions) merges after CI; its 14 functions wait for Vercel like the proof ones (deploy only our files: staging also has other sessions' undeployed code).

- 13:45 VERCEL UPGRADED (owner) → staging 79425e536 deployed (everything since 11:56 live, incl. other sessions' #1970–#1976 whose migrations 20261202020000–060000 are NOT applied by me). Proof migration 20261202070000 applied 13:41. Functions deployed 13:5x as LIVE CODE + ONLY OUR PATCH (version-guarded, scratchpad/deploy-guarded.sh): check-loan-input, confirm-loan-payment, admin-call-approvals, loan-repayment-received-notification, admin-fund-loan, loan-request-telegram-notification, stableyard-deposit-address, telegram-webhook, video-call-reminders. sendpulse-events + kyc-cross-check already had our change (another session deployed them from staging 13:40). NOT redeployed (only wording constants; live bundle misses incomeDocs/oldWalletWatch so a patched build fails): admin-messenger, loan-access, sendpulse-messenger-verify. Loan test OK after.

- PENDING SEND (owner approved text, option 2, 2026-12-01 ~15:30): as soon as the daily-spin limit (branch daily-spin-limit, switch daily_spin_limit) is LIVE for everyone, message Rose (user c446fb61…, Messenger via the team inbox / admin-messenger HUMAN_AGENT path) EXACTLY: "Hi Rose! 🎡 Your daily spin can now win limit raises too. Yours unlock again on Dec 31; until then keep spinning for Pandesal. You can trade 30 Pandesal for +$1 in the bakery when it opens again." First confirm her unlock date from the budget function (if it isn't Dec 31, ask George before sending a changed date).
- 15:00 pace fix: migration 20261202093000_pace_team_tops applied (team-set tops no longer exempt from pacing), PR #1987 merged. Loading hippo PR #1986 merged + live; old #1753 closed.

- 01:55 TEMP for owner testing: pandesal_economy.games.plays_per_day = 20 (games only on for the owner). RESET to 3 before Stage D turns games on for everyone.

## 2026-12-01 afternoon (resumed after the usage cut-off)
- The 3 builds that died at the cut-off (spin limit, overdue friends, payday due dates) left NO code; restarted one at a time.
- ~16:00 Overdue friends LIVE: PR #1989 merged (4e7976029), migration 20261202100000_affiliate_overdue_friends applied + recorded (read-only fns affiliate_overdue_for / my_ / admin_affiliate_overdue_friends). Team-made codes only (personal invite codes left out). Today 0 affiliates have an overdue friend (1 overdue borrower app-wide, not from a code). Celeste Santos: NOT overdue (extension in: due Dec 2, late only after 23:00 BKK Dec 2).
- ~17:00 Daily spin limit MERGED (PR #1990, 029548bdf) + migration 20261202110000_daily_spin_limit applied + recorded. Switch telegram_bot_settings 'daily_spin_limit' mode OFF (no one sees it). Next: owner OKs screenshots -> mode 'test' + test_users [owner] -> 'on'. THEN the pending Rose message (her slice: locked 'month' until 2026-12-31 10:19 BKK). Rollback = mode 'off'. Rolled-back live tests passed; sim 0 breaches. Dev preview /today-preview?preset=limit_open|limit_month|limit_win|limit_paced.
- Due dates after payday: NOT built; waiting on owner: 152/240 approved have no payday, the rest give a window (25-30, 15-20, 10-15, 1-5); loans fixed 30 days + 10% by trigger (#1799), so later vs earlier is a money decision.
- ~19:45 BKK the database RESTARTED (status RESTARTING; not triggered by us; slow WAL writes beforehand). Back at 19:45.
- ~19:50 daily_spin_limit mode = 'on' FOR EVERYONE (owner: "shouldn't it be turned on for everyone"). Rose's today_state shows the grey slice, opens Dec 31. Rose message SENT (admin-messenger send, pg_net 1754 -> 200 {"ok":true}), exact approved text. PENDING SEND above is done.
- ~20:30 Payday due MERGED (PR #1991, 3a950cc1a) + migration 20261202120000_payday_due applied + recorded; switch telegram_bot_settings 'payday_due' = 'off' (turning it on was blocked pending owner OK). Rule: first payday+2 on day 28..40, same 10%, else 30 days. If on today: 32 approved -> 32 days (Jan 2), 8 -> 37 days (Jan 7), 200 stay 30. Rolled-back inserts passed (payday date ok, 30 days ok, random 38 refused). To turn on: update telegram_bot_settings set value='on' where key='payday_due'. Rollback 'off'.
- ~20:45 payday_due turned ON for everyone (owner: "Yes, turn it on"). Live check (rolled back): borrower with payday 25-30 gets Jan 2 (32 days) and the insert saves; plain 30-day insert still saves.
- ~21:30 Choppy-audio test LIVE: PR #1998 merged + migration 20261202130000_mic_filter_test applied (switch mic_filter_test = on). Half of phones record with noiseSuppression off; PostHog prescreen_step step=mic_test {group, video, audio, seconds}. Stop = set 'off'. Compare after ~20 clips per group.
