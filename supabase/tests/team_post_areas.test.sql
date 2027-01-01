-- Tests of 20270102110000_team_post_areas.sql on an empty local database: bash supabase/tests/team_post_areas.sh
-- (the .sh loads the tables, the rules of live on 2027-01-01 and, between part 1 and part 2, the migration itself, twice).
-- Made-up people only.

-- One made-up first line (or more) for every kind of team post: the number is the one of the list of 2027-01-01. `grp` = the group its
-- sender asks for, `buttons` = the first word of what its buttons call back, `area` = where it must go (null = it stays).
-- No line here for AR-08 (only an edit), MS-02 (a line inside MS-01) and the Discord kinds (they have no area).
insert into public.kinds (n, id, grp, buttons, area, line) values
 (1, 'AR-01', '-5000001', array['ta'], null, '✅ Facebook connected — Ana Test'),
 (2, 'AR-02', '-5000001', array['mv', 'ta'], null, '📵 Facebook not confirmed — Ana Test'),
 (3, 'AR-03', '-5000001', array['mv', 'ta'], null, '👯 Second account — Ana Test'),
 (4, 'AR-04', '-5000001', array[]::text[], 'pipeline', '🔕 Reminders didn''t turn on — Ana Test'),
 (5, 'AR-05', '-5000001', array[]::text[], 'pipeline', '⏱️ Matched by timing: Facebook "Ana T" opened our chat 12s after Ana Test (@anatest) tapped the button'),
 (6, 'AR-06', '-5000001', array[]::text[], 'pipeline', '🤝 Matched by name: Facebook "Ana T" ↔ Ana Test (@anatest). Their code never came.'),
 (7, 'AR-07', '-5000001', array['mv', 'ta'], 'decisions', '🤔 Is this them? "Ana T" just messaged the Page without a code.'),
 (8, 'AR-09', '-5000001', array[]::text[], 'pipeline', '🚫 @anatest tried to connect Messenger (Facebook: Ana T), which is already on @bentest (approved). Refused: one Messenger per account.'),
 (9, 'AR-10', '-5000001', array[]::text[], 'pipeline', '👥 @anatest already has an account: @bentest (same Messenger). The app asked them to sign in there · https://moodeng.app/admin/user/1'),
 (10, 'AR-10', '-5000001', array[]::text[], 'pipeline', '🙋 @anatest tapped "This isn''t me" about other account @bentest, so they carry on here · https://moodeng.app/admin/user/1'),
 (11, 'AR-10', '-5000001', array[]::text[], 'pipeline', '🔀 @anatest signed in to both accounts and moved Facebook to @bentest. Facebook now opens @bentest'),
 (12, 'AR-11', '-5000001', array[]::text[], 'pipeline', '🚫 @anatest tried to connect WhatsApp +639000000000, which is already on @bentest. Refused: one WhatsApp per account.'),
 (13, 'AR-12', '-5000001', array[]::text[], 'pipeline', '💬 Ana Test (@anatest) connected WhatsApp: +639000000000'),
 (14, 'AR-13', '-5000001', array[]::text[], 'decisions', '👥 Second account: @anatest looks like the same person as another account'),
 (15, 'AR-13', '-5000001', array[]::text[], 'decisions', '👥 Second account? @anatest may be the same person as another account'),
 (16, 'AR-13', '-5000001', array[]::text[], 'pipeline', '🏠 Same home: @anatest shares a home with another account'),
 (17, 'AR-14', '-5000001', array[]::text[], 'pipeline', '🏠 Same home check: new account @anatest'),
 (18, 'AR-15', '-5000001', array['bk'], 'decisions', '⚠️ New account @anatest is linked to a bad account — maybe the same person coming back, a mule or family:'),
 (19, 'AR-15', '-5000001', array['bk'], 'decisions', '⚠️ New account @anatest is linked to 2 bad accounts — maybe the same person coming back, a mule or family:'),
 (20, 'AR-16', '-5000001', array[]::text[], 'decisions', '🤖 Auto-rejected @anatest — same person as an account we already turned down:'),
 (21, 'AR-16', '-5000001', array[]::text[], 'decisions', '🤖 Auto-rejected @anatest — same phone and WhatsApp number as another account (one borrower per phone; mule check):'),
 (22, 'AR-16', '-5000001', array[]::text[], 'decisions', '👀 Linked accounts (observe only, not rejected) — @anatest looks like the same person as:'),
 (23, 'AR-17', '-5000001', array[]::text[], 'decisions', '🚫 Blocked automatically: @anatest is linked to a bad account:'),
 (24, 'AR-18', '-5000001', array[]::text[], 'decisions', '⏸️ On hold: @anatest — linked to someone who is still new:'),
 (25, 'AR-18', '-5000001', array[]::text[], 'pipeline', '▶️ Hold lifted: @anatest — sharing a home is only a warning now. We told them nothing.'),
 (26, 'AR-18', '-5000001', array[]::text[], 'pipeline', '▶️ Hold lifted on its own: @anatest — their link was approved'),
 (27, 'AR-19', '-5000001', array['la', 'lr'], 'decisions', '🚫 AUTO-REJECTED (Facebook profile) — Ana Test · @anatest'),
 (28, 'AR-19', '-5000001', array['ta'], 'decisions', '👀 Facebook profile check (observe only, not rejected) — Ana Test · @anatest'),
 (29, 'AR-20', '-5000001', array[]::text[], 'pipeline', '🪪 ID check — ⚠️ Not Started · Ana Test (@anatest)'),
 (30, 'AR-21', '-5000001', array[]::text[], 'pipeline', '🪪 ID check — ✅ Approved · Ana Test (@anatest)'),
 (31, 'AR-22', '-5000001', array[]::text[], 'decisions', '🪪 ID check — ❌ Declined · Ana Test (@anatest)'),
 (32, 'AR-22', '-5000001', array['kv'], 'decisions', '🪪 ID check — 👀 IN MANUAL REVIEW · Ana Test (@anatest)'),
 (33, 'AR-22', '-5000001', array[]::text[], 'decisions', '🪪 ID check — 🚫 Duplicate face, blocked · Ana Test (@anatest)'),
 (34, 'AR-23', '-5000001', array['kr'], 'decisions', '🪪 Out of KYC tries — Ana Test'),
 (35, 'AR-24', '-5000001', array['vc', 'rs', 'cc', 'ta'], 'decisions', '📞 New borrower booked their intro call'),
 (36, 'AR-24', '-5000001', array['vc', 'rs', 'cc', 'ta'], 'decisions', '📞 Referred borrower booked their setup call with Emma'),
 (37, 'AR-24', '-5000001', array['la'], 'decisions', '🤝 New borrower wants to connect'),
 (38, 'AR-25', '-5000001', array[]::text[], 'calls', '✅ Ana Test · @anatest confirmed they''ll attend their call — Mon, Jan 4, 3:00 PM'),
 (39, 'AR-26', '-5000001', array[]::text[], 'calls', '🟢 Ana Test · @anatest just joined the call (Zoom name “Ana”).'),
 (40, 'AR-26', '-5000001', array[]::text[], 'calls', '🟡 Someone is in the waiting room as “Ana”. Maybe @anatest: the name doesn''t match.'),
 (41, 'AR-27', '-5000001', array['vc'], 'decisions', '🤖 ❌ No-show: Ana Test — by auto'),
 (42, 'AR-28', '-5000001', array['vc'], 'decisions', '📞 Ana Test''s call is starting — tap below as soon as you''re done (or in the admin panel → Call approvals).'),
 (43, 'AR-28', '-5000001', array['vc'], 'decisions', '📞 Did Ana Test show up?'),
 (44, 'AR-29', '-5000001', array[]::text[], 'decisions', '☀️ Onboarding check-in'),
 (45, 'AR-30', '-5000001', array[]::text[], 'pipeline', '🎟️ Referral code ANA1 just used'),
 (46, 'AR-31', '-5000001', array[]::text[], 'pipeline', '✍️ Finish-your-pre-screening reminder sent (connected Facebook, no pre-screening yet):'),
 (47, 'AR-32', '-5000001', array[]::text[], 'pipeline', '📅 Book-your-call reminder sent (passed pre-screening, no call booked):'),
 (48, 'AR-33', '-5000001', array[]::text[], 'pipeline', '📎 Stopped before the end of sign-up. We told them what is missing:'),
 (49, 'AR-34', '-5000001', array[]::text[], 'pipeline', '📎 New sign-ups who sent no papers:'),
 (50, 'AR-35', '-5000001', array[]::text[], 'pipeline', '📎 New sign-ups who sent no papers: turned down'),
 (51, 'AR-36', '-5000001', array[]::text[], 'pipeline', '⏰ "Remind me later" (income questions said Not yet, 30 days ago). Messenger only reaches people who wrote to us in the last 24 hours:'),
 (52, 'AR-37', '-5000001', array[]::text[], 'decisions', '📄 Proof of income from Ana Test'),
 (53, 'AR-38', '-5000001', array['pi'], 'decisions', '👉 YOUR DECISION · Ana Test · numbers do not add up'),
 (54, 'AR-38', '-5000001', array[]::text[], 'decisions', '✅ APPROVED BY ITSELF · Ana Test'),
 (55, 'AR-38', '-5000001', array[]::text[], 'decisions', '🚫 TURNED DOWN BY ITSELF · Ana Test'),
 (56, 'AR-38', '-5000001', array[]::text[], 'decisions', '↩️ SENT BACK TO THEM · Ana Test'),
 (57, 'AR-38', '-5000001', array['pi'], 'decisions', '👀 FOR YOUR EYES · Ana Test'),
 (58, 'AR-38', '-5000001', array['pi'], 'decisions', '📄 Proof of income from Ana Test, read now (our first read did not work)'),
 (59, 'AR-38', '-5000001', array[]::text[], 'decisions', '📄 Paper read: ✅ APPROVED BY ITSELF · Ana Test'),
 (60, 'AR-40', '-5000001', array['pi'], 'decisions', '🪪 Ana Test: name on their proof of income reads “Ben Test”. That is not their ID name “Ana Test”.'),
 (61, 'AR-41', '-5000001', array['pi'], 'decisions', '💬 Ana Test answered the AI''s questions'),
 (62, 'AR-41', '-5000001', array['pi'], 'decisions', '💬 Still open, so the app asked them: which month is this?'),
 (63, 'AR-42', '-5000001', array[]::text[], 'pipeline', '📎 Proof sent by @anatest · asked by Ben'),
 (64, 'AR-42', '-5000001', array[]::text[], 'pipeline', '📧 @anatest emailed papers to support@. They are on their account now'),
 (65, 'AR-42', '-5000001', array[]::text[], 'decisions', '🎰 Ana Test told us about the betting (₱600, Example Bets)'),
 (66, 'AR-43', '-5000001', array[]::text[], 'decisions', '🟡 AI read of @anatest''s proof (not a decision)'),
 (67, 'AR-43', '-5000001', array[]::text[], 'decisions', '🟢 AI read of @anatest''s proof (not a decision)'),
 (68, 'AR-43', '-5000001', array[]::text[], 'decisions', '🔴 AI read of @anatest''s proof (not a decision) · read by Claude, our backup AI'),
 (69, 'AR-43', '-5000001', array[]::text[], 'decisions', '🟡 AI read of @anatest''s proof · your decision'),
 (70, 'AR-43', '-5000001', array[]::text[], 'decisions', '🟡 Proof link of Ana Test: our AI has read it now (not a decision).'),
 (71, 'AR-44', '-5000001', array[]::text[], 'decisions', '⚠️ The AI couldn''t read @anatest''s proof — please read it by hand. We also try again by ourselves.'),
 (72, 'AR-44', '-5000001', array[]::text[], 'decisions', '📎 Proof link of Ana Test: our AI could not read it, 3 tries. It does not close by itself: please read it yourself.'),
 (73, 'AR-44', '-5000001', array[]::text[], 'decisions', '📎 Proof link of Ana Test: nobody looked at one.heic. We can’t open that kind of file.'),
 (74, 'AR-45', '-5000001', array[]::text[], 'decisions', '💬 @anatest answered your question (asked by Ben). Your yes or no now'),
 (75, 'AR-46', '-5000001', array[]::text[], 'decisions', '💬 Ana Test answered all our questions. Your yes or no now'),
 (76, 'AR-46', '-5000001', array[]::text[], 'decisions', '🎰 Ana Test answered all our betting questions. Now they have to show it'),
 (77, 'AR-46', '-5000001', array[]::text[], 'decisions', '💬 Ana Test has not said everything. Your call'),
 (78, 'AR-47', '-5000001', array[]::text[], 'decisions', '🎰 GAMBLING FOUND: Ana Test (@anatest)'),
 (79, 'AR-48', '-5000001', array[]::text[], 'decisions', '🎰 Some betting found: Ana Test (@anatest)'),
 (80, 'AR-49', '-5000001', array[]::text[], 'decisions', '⚪ Betting not checked: Ana Test (@anatest)'),
 (81, 'AR-50', '-5000001', array[]::text[], 'decisions', '🎰 May be betting, please look: Ana Test (@anatest)'),
 (82, 'AR-50', '-5000001', array[]::text[], 'decisions', '🎰 BETTING on a photo from Messenger: Ana Test'),
 (83, 'AR-51', '-5000001', array[]::text[], 'decisions', '🎰 Late betting check: Ana Test'),
 (84, 'AR-52', '-5000001', array[]::text[], 'decisions', '👀 A file to look at: Ana Test'),
 (85, 'AR-53', '-5000001', array[]::text[], 'decisions', '📄 Our move: our AI could not read a proof of income. Their page says our team will check it. Please open it by hand.'),
 (86, 'AR-54', '-5000001', array[]::text[], 'decisions', '📄 Ana Test: our check of their proof of income got no answer before. It has now:'),
 (87, 'AR-54', '-5000001', array[]::text[], 'decisions', '📎 Ana Test, proof link: our check of a paper got no answer before. It has now:'),
 (88, 'AR-55', '-5000001', array[]::text[], 'pipeline', '✅ Ana Test: proof of income approved automatically (rule). One of our checks had no answer before; it has now, and it is clean. They were told.'),
 (89, 'AR-56', '-5000001', array[]::text[], null, 'Ana Test'),
 (90, 'AR-57', '-5000001', array[]::text[], 'pipeline', '🔓 Ana Test''s password worked. The AI opened their payslip. You can open it without a password now.'),
 (91, 'AR-58', '-5000001', array[]::text[], 'pipeline', '🔒 Ana Test sent a password in the chat. It did not open their payslip.'),
 (92, 'AR-58', '-5000001', array[]::text[], 'decisions', '🔒 Ana Test: a locked PDF nobody has opened (proof of income, 30 Dec)'),
 (93, 'AR-59', '-5000001', array[]::text[], 'pipeline', '📧 Ana Test emailed 2 files to support@'),
 (94, 'AR-59', '-5000001', array[]::text[], 'pipeline', '📧 An email with 2 files says it is from Ana Test, but we can''t prove they sent it. Nothing was added to their account.'),
 (95, 'AR-60', '-5000001', array[]::text[], 'decisions', '👀 @anatest sent the info we asked for. Nobody has reviewed it yet.'),
 (96, 'AR-61', '-5000001', array[]::text[], 'decisions', '👀 @anatest''s papers need a look. No loan request of theirs goes on the board before that.'),
 (97, 'AR-62', '-5000001', array[]::text[], 'pipeline', '✅ @anatest''s info is OK (Ben). Their loan request is back on the board.'),
 (98, 'AR-62', '-5000001', array[]::text[], 'pipeline', '✅ Last check: @anatest''s papers are all in and read, and nothing is open. Their loan request is back on the board.'),
 (99, 'AR-62', '-5000001', array[]::text[], 'pipeline', '✍️ @anatest signed the promise that they don''t gamble. Their loan request is back on the board.'),
 (100, 'AR-63', '-5000001', array[]::text[], 'pipeline', '⏳ @anatest has NOT sent their info. Their $20 request is off the board until it comes.'),
 (101, 'AR-63', '-5000001', array[]::text[], 'pipeline', '⏳ LAST REMINDER: @anatest still has not sent their info ($20 request).'),
 (102, 'AR-63', '-5000001', array[]::text[], 'pipeline', '🗑 Removed @anatest''s $20 request: they never sent their info.'),
 (103, 'AR-63', '-5000001', array[]::text[], 'pipeline', '📎 @anatest was funded ($20) but still has NOT sent their info.'),
 (104, 'AR-63', '-5000001', array[]::text[], 'pipeline', '📎 Our system asked @anatest for one more paper by itself. Nothing new came in since.'),
 (105, 'AR-63', '-5000001', array[]::text[], 'decisions', '📥 @anatest sent something. Please check if it''s what we asked for.'),
 (106, 'AR-63', '-5000001', array[]::text[], 'alarms', '🚨 9 loan requests were due to be removed at once for missing info. That is not normal, so NONE were removed.'),
 (107, 'AR-63', '-5000001', array[]::text[], 'money_out', '⚠️ Ben chose to fund @anatest WITHOUT the info we asked for. This loan only: their next request is checked like anyone''s.'),
 (108, 'AR-64', '-5000001', array[]::text[], 'decisions', '👀 Ana Test asked for $20 and waits for you. Everything else is done, only this is open:'),
 (109, 'AR-65', '-5000001', array[]::text[], 'pipeline', '🚫 @anatest''s $20 request LN-1 was not sent to lenders and was removed.'),
 (110, 'AR-66', '-5000001', array[]::text[], 'decisions', '🚀 New Loan Request'),
 (111, 'AR-66', '-5000001', array[]::text[], 'decisions', '⏸ PARKED: they have not sent the info we asked for (or it is not reviewed yet). Not on the board.'),
 (112, 'AR-66', '-5000001', array[]::text[], 'decisions', '⏸ On hold until their video call: not shown to lenders.'),
 (113, 'AR-66', '-5000001', array[]::text[], 'decisions', '⏸ WAITING FOR YOU, not shown to lenders.'),
 (114, 'AR-66', '-5000001', array[]::text[], 'decisions', '🚧 OVER THEIR CAP: cap $20, $20 already in use, asking $10.'),
 (115, 'AR-66', '-5000001', array[]::text[], 'decisions', '🚨 SAME PERSON? Shares details with another account:'),
 (116, 'AR-67', '-5000001', array[]::text[], 'decisions', '🛡️ FINAL risk check before funding — @anatest'),
 (117, 'AR-68', '-5000001', array[]::text[], 'decisions', '🕒 Why now (request LN-1, $20): school fees'),
 (118, 'AR-68', '-5000001', array[]::text[], 'decisions', '🩺 Someone is sick: their parent, at home now'),
 (119, 'AR-68', '-5000001', array[]::text[], 'decisions', '🤖 Would auto-approve: yes'),
 (120, 'AR-69', '-5000001', array[]::text[], 'decisions', '🔎 Papers read by Claude — @anatest'),
 (121, 'AR-70', '-5000001', array[]::text[], 'pipeline', '📝 Loan request started, not sent'),
 (122, 'AR-71', '-5000001', array[]::text[], 'money_out', '💰 @anatest (FB: Ana T) was funded 20 USDC by @bentest'),
 (123, 'AR-72', '-5000001', array[]::text[], 'money_out', '🚨 Funded @anatest ($20) by @bentest, although they share details with:'),
 (124, 'AR-73', '-5000001', array[]::text[], 'money_out', '🛡️ Funded @anatest although the risk check said 🔴 STOP:'),
 (125, 'AR-74', '-5000001', array[]::text[], 'money_out', '🚨 LN-1: Ben funded it, but it was NOT recorded for them. Somebody else has it.'),
 (126, 'AR-75', '-5000001', array[]::text[], 'money_out', '⚠️ @anatest''s loan LN-1 was funded OVER their cap with no override: cap $20'),
 (127, 'AR-75', '-5000001', array[]::text[], 'money_out', '🔓 Cap override: @anatest, request LN-1'),
 (128, 'AR-76', '-5000001', array[]::text[], 'reply', '🆘 Ana Test (@anatest) says something isn''t working:'),
 (129, 'AR-77', '-5000001', array[]::text[], 'reply', '⚠️ @anatest asks for another loan — 3 repaid in the last 30 days. May be gaming the limit.'),
 (130, 'AR-78', '-5000001', array[]::text[], 'reply', '💬 Messenger message from Ana T couldn''t reach the Discord support ticket:'),
 (131, 'AR-78', '-5000001', array[]::text[], 'reply', '⚠️ A Discord reply to @anatest was NOT delivered on Messenger. The window is closed.'),
 (132, 'AR-79', '-5000001', array[]::text[], 'reply', '🙋 Ana Test (@anatest) says they are not interested anymore'),
 (133, 'AR-80', '-5000001', array['ra'], null, '🙋 Ana Test needs 5 more days · pay is late'),
 (134, 'AR-80', '-5000001', array['ra'], null, '📞 Ana Test wants a call · no number on file'),
 (135, 'AR-81', '-5000001', array[]::text[], 'loans_due', '📅 Ana Test moved the due date: 3 → 8 Jan (+5) · move 1 of 2'),
 (136, 'AR-82', '-5000001', array[]::text[], 'loans_due', '📅 Team extended Ana Test 1 week · fee $1 · pay $23 by 30 Dec (was 23 Dec)'),
 (137, 'AR-82', '-5000001', array[]::text[], 'loans_due', '📅 Ana Test extended 1 month · fee $3 · pay $25 by 22 Jan (was 23 Dec)'),
 (138, 'AR-83', '-5000001', array[]::text[], 'pipeline', '🐢 Ana Test is repaying fast and asking again: now on small steps (pace level 2). No action needed.'),
 (139, 'AR-84', '-5000001', array[]::text[], 'reply', '🩺 Check-in: @anatest replied 2 – money problem. They repaid early twice in 30 days. Please message them.'),
 (140, 'AR-85', '-5000001', array[]::text[], 'money_out', '💸 Pay Ana Test $2.00 USDC now — interest refund'),
 (141, 'AR-85', '-5000001', array[]::text[], 'money_out', '🎁 Pay Ana Test $5.00 USDC now — Shark Fighter bonus (10 friends repaid on time)'),
 (142, 'AR-86', '-5000001', array['rp'], null, '💸 Ana Test earned a referral reward — someone they referred took a loan and repaid it'),
 (143, 'AR-87', '-5000001', array[]::text[], 'money_out', '🧾 Ana Test sent their December invoice — pay $12.00 USDC'),
 (144, 'AR-88', '-5000001', array[]::text[], 'decisions', '🙋 Ana Test says a friend is missing from their total'),
 (145, 'AR-89', '-5000001', array[]::text[], 'decisions', '🎬 New creator application 12'),
 (146, 'AR-90', '-5000001', array[]::text[], 'reports', '🤖 Come back: reached 4 borrowers (Messenger 2 · Email 1 · Push 1)'),
 (147, 'AR-91', '-5000001', array[]::text[], 'reports', '🔎 Onboarding friction · Dec 28 – Dec 31 · last 3 days'),
 (148, 'AR-92', '-5000001', array[]::text[], 'money_out', '⛽ <b>Moodeng gas wallet is low</b>: 0.001 ETH left.'),
 (149, 'AR-92', '-5000001', array[]::text[], 'money_out', '⛽ <b>Openfort gas is low</b>'),
 (150, 'AR-93', '-5000001', array[]::text[], 'alarms', '📵 Gemini credit has run out.'),
 (151, 'AR-93', '-5000001', array[]::text[], 'alarms', '✅ Gemini works again.'),
 (152, 'AR-93', '-5000001', array[]::text[], 'alarms', '📵 The backup AI (Claude) doesn’t work. Most likely its credit has run out'),
 (153, 'AR-93', '-5000001', array[]::text[], 'alarms', '🤖⚠️ <b>Gemini is failing</b>: sign-ups, papers and photos are not being read.'),
 (154, 'AR-94', '-5000001', array[]::text[], 'alarms', 'Paid services'),
 (155, 'AR-95', '-5000001', array[]::text[], 'alarms', '🚨 DeepSeek credit has run out ($0.00 left).'),
 (156, 'AR-95', '-5000001', array[]::text[], 'alarms', '🔋 DeepSeek credit is low: $1.00 left of $10.00.'),
 (157, 'AR-95', '-5000001', array[]::text[], 'alarms', '🤖⚠️ <b>DeepSeek API is failing</b> — AI features are degraded.'),
 (158, 'AR-96', '-5000001', array[]::text[], 'alarms', '📵 SendPulse plan has lapsed: every Messenger and WhatsApp send is failing.'),
 (159, 'AR-97', '-5000001', array[]::text[], 'money_in', '🧭 Money on the wrong network'),
 (160, 'AR-97', '-5000001', array[]::text[], 'money_in', '🛠 Instant Wallet contracts set up on Polygon, so money sent there by mistake can now come back.'),
 (161, 'AR-97', '-5000001', array[]::text[], 'money_in', '⚠️ Wrong-network recovery failed for @anatest ($5 on Polygon):'),
 (162, 'AR-97', '-5000001', array[]::text[], 'money_in', '✅ @anatest''s $5 is back on Base. Their Moodeng app now holds $5 USDC.'),
 (163, 'AR-98', '-5000001', array[]::text[], 'money_out', '🏦 <b>Fee discount</b>: LN-1 was repaid with a $0.50 discount.'),
 (164, 'AR-98', '-5000001', array[]::text[], 'money_out', '🪙 <b>Fee discount reserve is low</b>: $2 of approved amount left.'),
 (165, 'AR-99', '-5000001', array[]::text[], 'alarms', '🇮🇩 Rupiah moved +5.1% on loan LN-1 (up).'),
 (166, 'AR-99', '-5000001', array[]::text[], 'alarms', '⚠️ 🇮🇩 USD/IDR not updated: no source'),
 (167, 'AR-100', '-5000001', array[]::text[], null, '🇮🇩 Payout wallet is low: 3.00 USDT left. Top it up'),
 (168, 'AR-100', '-5000001', array['idwp'], null, '🚨 🇮🇩 Refund FAILED, please look'),
 (169, 'AR-101', '-5000001', array[]::text[], 'money_out', '🏦 Pay the vault'),
 (170, 'AR-102', '-5000001', array[]::text[], null, 'Usage: /move @username — then pick the new day and time.'),
 (171, 'PS-01', '-5000002', array[]::text[], 'pipeline', '🚦 The queue · Fri 1 Jan, 12:00'),
 (172, 'PS-02', '-5000002', array[]::text[], 'pipeline', '🌙 Pre-screening — last 24 hours (to 3:30 AM Bangkok)'),
 (173, 'PS-03', '-5000002', array[]::text[], 'pipeline', '🆕 New applicants, Friday 1 January'),
 (174, 'PS-04', '-5000002', array[]::text[], 'reports', '📊 Pre-screening: AI vs team, last 7 days'),
 (175, 'PS-05', '-5000002', array[]::text[], 'pipeline', '🧭 Who got stuck in the last 7 days, Friday'),
 (176, 'PS-05', '-5000002', array[]::text[], 'pipeline', '🧩 Waiting for them, past the interview (4): what is missing'),
 (177, 'PS-06', '-5000002', array['ps', 'pq'], 'decisions', '🎥 Pre-screening: Ana Test'),
 (178, 'PS-07', '-5000002', array[]::text[], 'pipeline', '🧾 Statement uploaded with pre-screening (3 pages) — result'),
 (179, 'PS-08', '-5000002', array[]::text[], 'decisions', '🎬 Paper questions: Ana Test (@anatest)'),
 (180, 'PS-08', '-5000002', array[]::text[], 'decisions', '🎥 Video answers: Ana Test (@anatest)'),
 (181, 'PS-09', '-5000002', array['pi'], 'decisions', '📄 Proof of income sent on Messenger (2 files) — result'),
 (182, 'PS-09', '-5000002', array['pi'], 'decisions', '📄 Proof of income result'),
 (183, 'PS-10', '-5000002', array[]::text[], 'decisions', '✅ Auto good fit (pre-screen) — 82/100. Approved for a call'),
 (184, 'PS-10', '-5000002', array[]::text[], 'decisions', '❌ Auto not a fit — 3 rounds of questions, still 30/100.'),
 (185, 'PS-10', '-5000002', array[]::text[], 'decisions', '❌ Auto-declined (no decision in 72 hours): Ana Test'),
 (186, 'PS-10', '-5000002', array[]::text[], 'decisions', '🚩 82/100, but not auto-approved — red flag: betting'),
 (187, 'PS-11', '-5000002', array[]::text[], 'decisions', '💬 Ana Test replied on Messenger:'),
 (188, 'PS-11', '-5000002', array['pq'], 'decisions', '📤 Sent on Messenger by Ben:'),
 (189, 'PS-12', '-5000002', array[]::text[], 'decisions', '⏰ Pre-screenings still waiting for ✅ / ❌ (3):'),
 (190, 'PS-12', '-5000002', array[]::text[], 'decisions', '⏰ Still waiting for ✅ / ❌ — Ana Test — 30 hours.'),
 (191, 'PS-13', '-5000002', array['ps'], 'decisions', '🟢 Ana Test: everything is in and checked, and nothing looks odd. No call needed: you can approve them for a loan.'),
 (192, 'PS-14', '-5000002', array[]::text[], 'decisions', '🗣 Income interview: asking on Messenger, one short question at a time (at most 5 more).'),
 (193, 'PS-15', '-5000002', array[]::text[], 'decisions', '🔒 Their PDF is still locked, so we reminded them on Messenger. Not approved until someone can read it.'),
 (194, 'PS-16', '-5000002', array[]::text[], 'reply', '📵 Quiet, and our automatic messages cannot reach them (chat closed, no email, no app notifications). Only you can write to them:'),
 (195, 'PS-16', '-5000002', array[]::text[], 'pipeline', '⏸ Paused: we warned them and heard nothing. Not rejected, it opens again when they come back:'),
 (196, 'PS-16', '-5000002', array[]::text[], 'pipeline', '👋 Back again, the pause ended:'),
 (197, 'PS-16', '-5000002', array[]::text[], 'pipeline', '📞 Most papers are in, then 12 hours quiet. We offered them a call.'),
 (198, 'PS-17', '-5000002', array[]::text[], 'pipeline', '⏰ Quiet for 5 days. We told them we will pause it:'),
 (199, 'PS-18', '-5000002', array[]::text[], 'pipeline', '🧩 2 people are stuck: what is missing'),
 (200, 'PS-19', '-5000002', array[]::text[], 'pipeline', '✅ Pre-screened person signed up: Ana Test'),
 (201, 'PS-19', '-5000002', array[]::text[], 'pipeline', 'ℹ️ An existing account did the pre-screening: Ana Test'),
 (202, 'PS-20', '-5000002', array[]::text[], 'pipeline', '📞 @bentest: Cara approved Ana Test (@anatest) for a call. Not for a loan yet.'),
 (203, 'RO-01', '-5000003', array[]::text[], 'money_in', '✅ Loan repaid'),
 (204, 'RO-02', '-5000003', array[]::text[], 'money_out', '💸 New loan request'),
 (205, 'RO-03', '-5000003', array[]::text[], 'decisions', '🔔 3 loan requests wait for you'),
 (206, 'RO-04', '-5000003', array['cc', 'ta'], 'calls', '📋 Call in 14 min — Ana Test · @anatest'),
 (207, 'RO-04', '-5000003', array[]::text[], 'calls', '🛡️ Risk check before the call — Ana Test · @anatest'),
 (208, 'RO-05', '-5000003', array['cc'], 'calls', '⚠️ Couldn''t reach Ana Test · @anatest for the ✅ — may not show'),
 (209, 'RO-06', '-5000003', array[]::text[], 'calls', '✅ Call check — Ana Test · @anatest: the form matches the call'),
 (210, 'RO-06', '-5000003', array[]::text[], 'calls', '⚠️ Call check — Ana Test · @anatest: 2 things don''t match the call'),
 (211, 'RO-06', '-5000003', array[]::text[], 'calls', '📝 Call transcript in — Ana Test · @anatest'),
 (212, 'RO-07', '-5000003', array[]::text[], 'loans_due', '📅 Due today (2 loans)'),
 (213, 'RO-08', '-5000003', array[]::text[], 'loans_due', '⚠️ Overdue (1 loan)'),
 (214, 'RO-09', '-5000003', array[]::text[], 'money_in', '🟡 @anatest (FB: Ana T) paid 5 USDC to @bentest (partial)'),
 (215, 'RO-10', '-5000003', array[]::text[], 'reports', '📈 FX today · 1 Jan 2027'),
 (216, 'RO-11', '-5000003', array[]::text[], 'alarms', '🔴 [fraud-scan] 2 new signals'),
 (217, 'RO-11', '-5000003', array[]::text[], 'alarms', '🟠 [kyc] Cash-out face check blocked a cash-out'),
 (218, 'RO-11', '-5000003', array[]::text[], 'money_out', '🔴 [vault] Vault: our cover dropped'),
 (219, 'RO-11', '-5000003', array[]::text[], 'money_out', '🟠 [vault] Vault: payback is late'),
 (220, 'RO-12', '-5000003', array[]::text[], 'decisions', '🚨 Possible fraud: Ana Test sent this as proof of income'),
 (221, 'RO-13', '-5000003', array[]::text[], 'reports', '🛡️ KYC cross-check: 3 new (1 red, 2 orange)'),
 (222, 'RO-14', '-5000003', array[]::text[], 'loans_due', '📨 Messenger repay reminders to send by hand (4)'),
 (223, 'RO-14', '-5000003', array[]::text[], 'loans_due', '🌙 Night-shift Messenger reminders that did not go out tonight (1)'),
 (224, 'RO-15', '-5000003', array[]::text[], 'money_in', '🚨 Ana Test (@anatest) repaid $21.00.'),
 (225, 'RO-16', '-5000003', array[]::text[], 'money_in', '🤖 Next-loan read · anatest'),
 (226, 'RO-17', '-5000003', array[]::text[], 'alarms', '🚨 Database almost full: 480 of the 500 MB free plan (20 MB left).'),
 (227, 'RO-17', '-5000003', array[]::text[], 'alarms', '⚠️ Database is getting big: 400 of the 500 MB free plan (100 MB left).'),
 (228, 'RO-18', '-5000003', array[]::text[], 'alarms', '⚠️ Moodeng sign-ups are busy: about 90 sign-in emails went out in the last hour.'),
 (229, 'RO-18', '-5000003', array[]::text[], 'alarms', '📱 First phone (SMS code) sign-up on Moodeng.'),
 (230, 'RO-18', '-5000003', array[]::text[], 'alarms', '🚨 2 Moodeng accounts share wallet 0x1, and at least one signed up by phone.'),
 (231, 'RO-18', '-5000003', array[]::text[], 'alarms', '📵 SMS codes (Semaphore): low balance'),
 (232, 'RO-18', '-5000003', array[]::text[], 'alarms', '📨 Messenger reminder relay (a Mac): stopped'),
 (233, 'RO-19', '-5000003', array[]::text[], 'reports', '💜 Ana Test turned on Viber reminders'),
 (234, 'RO-19', '-5000003', array[]::text[], 'reply', '💬 Viber from Ana Test'),
 (235, 'RO-19', '-5000003', array[]::text[], 'loans_due', '💜 Send on Viber by hand (2)'),
 (236, 'RO-20', '-5000003', array[]::text[], 'pipeline', '🏢 Ana Test asked Example Agency to confirm them, and agreed that repayments come out of their pay.'),
 (237, 'RO-21', '-5000003', array[]::text[], 'reply', '🆘 Mecha hand-off — a visitor asked for a human.'),
 (238, 'RO-22', '-5000003', array[]::text[], 'alarms', '⚠️ Emma''s Zoom is disconnected in Cal.com — a booking came back with no link, so it was cancelled'),
 (239, 'RO-23', '-5000003', array[]::text[], 'loans_due', '🔔 Nudge sent'),
 (240, 'RO-23', '-5000003', array[]::text[], 'loans_due', '📅 Loan extended'),
 (241, 'RO-23', '-5000003', array[]::text[], 'loans_due', '💚 Connect sent'),
 (242, 'RO-24', '-5000003', array[]::text[], null, '🎁 New GrabFood voucher claim — ₱100'),
 (243, 'RO-25', '-5000003', array[]::text[], null, 'Lenders (2): @bentest, @caratest'),
 (244, 'NEW-1', '-5000003', array[]::text[], 'money_in', '🛑 Payment to check · $20.00 · @anatest · LN-1'),
 (245, 'NEW-1', '-5000003', array[]::text[], 'money_in', '🛑 Limit did not grow · @anatest'),
 (246, 'LD-01', '-5000004', array[]::text[], 'loans_due', '💰 Loans due · Fri 1 Jan · 30 loans · $522'),
 (247, 'LD-02', '-5000004', array[]::text[], 'loans_due', '✅ Ana Test repaid $21 · 30 loans left, $501'),
 (248, 'LD-03', '-5000004', array[]::text[], 'loans_due', '📞 4 calls not made today: https://moodeng.app/admin/call-today'),
 (249, 'LD-03', '-5000004', array[]::text[], 'loans_due', '☎️ Wrong number: Ana Test. Ask for a new number on Messenger'),
 (250, 'LD-04', '-5000004', array[]::text[], 'money_out', '🤝 Ana Test @anatest said yes to the old loan plan. Their old loan is closed on our side: pay the vault $20.00.'),
 (251, 'LD-05', '-5000004', array[]::text[], 'money_out', '💸 Bills due this week: $80'),
 (252, 'LD-06', '-5000004', array[]::text[], 'reports', '📊 What predicts repayment (weekly)'),
 (253, 'LD-07', '-5000004', array[]::text[], 'reports', '🧠 AI brain: this week''s learning'),
 (254, 'LD-07', '-5000004', array[]::text[], 'reports', '🧠 Upload lessons: 9 refused sends from 4 people in 7 days.'),
 (255, 'LD-08', '-5000004', array[]::text[], 'loans_due', '📞 Call today — 3 late, no reply on Messenger, email or chat for 3+ days'),
 (256, 'MS-01', '-5000005', array[]::text[], 'reply', '💬 New Messenger chat from Ana Test'),
 (257, 'MS-01', '-5000005', array[]::text[], 'reply', '💬 Ana Test on Messenger'),
 (258, 'MS-03', '-5000005', array[]::text[], 'reply', '🎵 Ana Test on TikTok'),
 (259, 'MS-04', '-5000005', array[]::text[], 'reply', '💬 Website chat from Ana Test'),
 (260, 'MS-05', '-5000005', array[]::text[], 'reply', '📧 Email to support@ from Ana Test'),
 (261, 'WD-01', '-5000006', array[]::text[], 'money_out', '💸 Cash-out: $20 USDC'),
 (262, 'WD-02', '-5000006', array[]::text[], 'money_out', '💬 Cash-out check-in reply'),
 (263, 'WD-03', '-5000006', array[]::text[], 'reply', '🚨 Cash-out check-in: needs help'),
 (264, 'WD-03', '-5000006', array[]::text[], 'reply', '🚨 Cash-out check-in: needs help with pesos'),
 (265, 'WD-04', '-5000006', array[]::text[], 'money_out', '💬 Cash-out check-in: pesos'),
 (266, 'WD-05', '-5000006', array[]::text[], 'money_out', '🔕 Cash-out check-in: no reply in 24h'),
 (267, 'WD-05', '-5000006', array[]::text[], 'money_out', '🎮 Cash-out check-in, next day: Ana Test: liked it · replied in 5 min'),
 (268, 'WD-06', '-5000006', array[]::text[], 'money_in', '💰 Money arrived in a borrower''s wallet'),
 (269, 'WD-07', '-5000006', array[]::text[], 'money_in', '🤖 Auto-paid $10 for Ana Test from their Instant Wallet (deposit $10). Loan fully paid.'),
 (270, 'WD-07', '-5000006', array[]::text[], 'money_in', '⏳ Auto-pay waiting: Ana Test put $10 in their wallet early'),
 (271, 'WD-07', '-5000006', array[]::text[], 'money_in', '✅ Auto-pay for Ana Test ($10) did go through and is recorded on the loan.'),
 (272, 'WD-08', '-5000006', array[]::text[], 'money_in', '🚨 Auto-pay for Ana Test ($10) was SIGNED but the result is unclear: timeout'),
 (273, 'WD-08', '-5000006', array[]::text[], 'money_in', '🚨 Auto-pay stuck (loan 1, $10): it may or may not have gone out.'),
 (274, 'WD-08', '-5000006', array[]::text[], 'money_in', '⚠️ Auto-pay failed for Ana Test ($10): not enough money'),
 (275, 'WD-08', '-5000006', array[]::text[], 'money_in', '✅ Auto-pay self-test passed: our key sent a no-money call'),
 (276, 'WD-09', '-5000006', array[]::text[], 'alarms', '🔑 Auto-pay key runs out before they pay (2):'),
 (277, 'RM-01', '-5000007', array['ta'], 'calls', '📅 New Moodeng call booked'),
 (278, 'RM-02', '-5000007', array[]::text[], 'calls', '🗓️ Freed Ana Test · @anatest''s slot (Tue 3:00 PM) — they didn''t confirm in the hour before'),
 (279, 'RM-03', '-5000007', array['cc', 'ta'], 'calls', '🔄 Call moved: Ana Test · @anatest'),
 (280, 'RM-04', '-5000007', array[]::text[], 'calls', '🗓️ Ana Test · @anatest cancelled their call — their request is closed and they''ve been asked to rebook.'),
 (281, 'RM-05', '-5000007', array[]::text[], 'calls', '📅 Call booked straight on Cal.com (not through the app) — no Moodeng account has this email'),
 (282, 'RM-05', '-5000007', array['cc', 'ta'], 'calls', '📅 Ana Test booked straight on Cal.com (not through the app)'),
 (283, 'RM-05', '-5000007', array[]::text[], 'calls', '📅 Ana Test booked a second call straight on Cal.com: Tue 3:00 PM.'),
 (284, 'RM-05', '-5000007', array[]::text[], 'calls', '📅 Ana Test is rejected but booked a call straight on Cal.com: Tue 3:00 PM.'),
 (285, 'RM-06', '-5000007', array[]::text[], 'calls', '🤖 Auto-rejected — missed 2 calls. They were told why.'),
 (286, 'RW-01', '-5000010', array['vo'], null, '🎁 Food voucher claim: Ana Test'),
 (287, 'RW-02', '-5000010', array['vm'], null, '🧾 Daily rewards check — people who claimed'),
 (288, 'RW-03', '-5000010', array[]::text[], null, '✅ Ana Test got their voucher.'),
 (289, 'RW-04', '-5000010', array[]::text[], null, 'Free announcement'),
 (290, 'AF-01', '-5000009', array[]::text[], null, '💸 Payday Dec 30: pay Ana Test $15.00 USDC'),
 (291, 'AF-02', '-5000009', array[]::text[], null, '💸 Payday Dec 30: nothing to pay partners this time.'),
 (292, 'SO-01', '-5000011', array[]::text[], null, '📣 Weekly social recap · Dec 21 – 27'),
 (293, 'MA-01', '-5000008', array[]::text[], 'calls', '📝 Booking bot · call prep · Ana Test'),
 (294, 'MA-01', '-5000008', array[]::text[], 'calls', '⏸️ Booking bot · held off · Ana Test'),
 (295, 'ID-01', '-5000012', array[]::text[], null, '🟡 Walt watch: the list is stale'),
 (296, 'ID-02', '-5000013', array[]::text[], null, '🇮🇩 Bot → Ana Test · repay_due'),
 (297, 'AR-39', '-5000001', array[]::text[], null, '📬 They got the answer by Messenger.'),
 (298, 'AR-39', '-5000001', array[]::text[], null, 'Not told: this borrower is rejected or blocked.'),
 (299, 'NEW-2', '-5000001', array[]::text[], 'decisions', '⚠️ Asked us to close their account — @anatest'),
 (300, 'NEW-3', '-5000001', array['pi'], 'decisions', '🚫 No new loans, automatically: gambling · no score'),
 (301, 'AR-78', '-5000001', array[]::text[], 'reply', '💬 Messenger message from Ana T couldn''t be saved as a ticket:'),
 (302, 'AR-78', '-5000001', array[]::text[], 'reply', '🎵 TikTok message from Ana T couldn''t be saved as a ticket:');

do $$
declare
  k record; p jsonb; old jsonb; v jsonb; v_night jsonb; v_where text; n int; bad text := '';
  c_all constant text[] := array['decisions', 'pipeline', 'calls', 'money_in', 'money_out', 'loans_due', 'reply', 'alarms', 'reports'];
  ana constant uuid := '00000000-0000-0000-0000-00000000000a';
  chat constant jsonb := (select jsonb_object_agg(replace(replace(key, 'area_', ''), '_chat_id', ''), value) from public.telegram_bot_settings where key like 'area\_%');
begin
  -- The settings: the ids of today, and no area on.
  assert (select count(*) from jsonb_object_keys(chat)) = 9, chat::text;
  assert chat->>'decisions' = '-5000001' and chat->>'pipeline' = '-5000002' and chat->>'money_in' = '-5000003' and chat->>'loans_due' = '-5000004'
     and chat->>'reply' = '-5000005' and chat->>'money_out' = '-5000006' and chat->>'calls' = '-5000007' and chat->>'alarms' = '-5000008' and chat->>'reports' = '-5000008', chat::text;
  -- The one key there was for both is gone, and can not be written.
  assert not exists (select 1 from public.telegram_bot_settings where key = 'area_system_chat_id') and not exists (select 1 from public.team_post_rules where area = 'system');
  begin update public.team_post_rules set area = 'system' where pattern = '^📈 FX today'; raise exception 'taken'; exception when check_violation then null; end;
  assert (select value::jsonb->'areas' from public.telegram_bot_settings where key = 'team_post_plan') = '[]';

  -- Nothing but the area changed on the rules that were there, and the "FOR YOUR EYES" row is not there twice.
  assert not exists (select 1 from public.rules_before b left join public.team_post_rules t on t.id = b.id
                      where (b.position, b.pattern, b.level, b.label, b.chat_key, b.urgent, b.active, b.note) is distinct from (t.position, t.pattern, t.level, t.label, t.chat_key, t.urgent, t.active, t.note));
  assert (select count(*) from public.team_post_rules where pattern = '^👀 FOR YOUR EYES · ') = 1;
  assert not exists (select 1 from public.team_post_rules where chat_key like 'discord%' and area is not null);
  assert not exists (select 1 from public.team_post_rules group by pattern, chat_key having count(*) > 1), 'the same rule twice';

  for k in select * from public.kinds order by kinds.n loop
    -- Off: nothing moves.
    p := public.team_post_plan(k.grp, k.line, '{}', '{}', cardinality(k.buttons) > 0, false, false, false, true, k.buttons);
    if p->>'chat' is not null then bad := bad || format(E'\n%s off but moves: %s', k.id, k.line); end if;
    -- As loud as before: the level, the sound and the mark of the old rules.
    old := public.plan_before(k.grp, k.line, '{}', '{}', cardinality(k.buttons) > 0, false, false, false);
    if (p - 'label' - 'chat' - 'area') is distinct from (old - 'label') then bad := bad || format(E'\n%s sounds different: %s: %s -> %s', k.id, k.line, old, p); end if;
    -- The same by night (always night, then never), here and on every Discord channel. RO-22 on Telegram is the exception: it went around
    -- the rules until now, so it always rang, and its rule keeps that.
    foreach v_night in array array['{"from": 0, "to": 24}', '{"from": 0, "to": 0}']::jsonb[] loop
      update public.telegram_bot_settings set value = jsonb_set(value::jsonb, '{night}', v_night)::text where key = 'team_post_plan';
      foreach v_where in array array[k.grp, 'discord:KYC', 'discord:BOOKINGS', 'discord:REQUESTS', 'discord:SECURITY'] loop
        p := public.team_post_plan(v_where, k.line, p_has_action_buttons => cardinality(k.buttons) > 0, p_count => false, p_can_move => true, p_buttons => k.buttons, p_areas => c_all);
        old := public.plan_before(v_where, k.line, p_has_action_buttons => cardinality(k.buttons) > 0, p_count => false);
        if (p - 'label' - 'chat' - 'area') is distinct from (old - 'label') and not (k.id = 'RO-22' and v_where = k.grp) then
          bad := bad || format(E'\n%s sounds different in %s at night %s: %s', k.id, v_where, v_night, k.line);
        end if;
        if v_where like 'discord%' and p->>'chat' is not null then bad := bad || format(E'\n%s leaves Discord: %s', k.id, k.line); end if;
      end loop;
    end loop;
    -- All on: the group of its area, null when it stands there already or stays.
    p := public.team_post_plan(k.grp, k.line, '{}', '{}', cardinality(k.buttons) > 0, false, false, false, true, k.buttons, c_all);
    if p->>'area' is distinct from k.area then bad := bad || format(E'\n%s area %s, must be %s: %s', k.id, coalesce(p->>'area', 'none'), coalesce(k.area, 'none'), k.line); end if;
    if p->>'chat' is distinct from nullif(chat->>k.area, k.grp) then bad := bad || format(E'\n%s goes to %s, must be %s: %s', k.id, p->>'chat', chat->>k.area, k.line); end if;
    -- A kind of the list has a rule of its own, but for the few in the list below.
    if p->>'label' in ('other posts', 'alarms') and k.id not in ('AR-39', 'AR-56', 'AR-100', 'AR-102', 'RO-24', 'RO-25', 'RW-01', 'RW-02', 'RW-03', 'RW-04', 'AF-01', 'AF-02', 'SO-01', 'ID-01', 'ID-02') then
      bad := bad || format(E'\n%s has no rule: %s', k.id, k.line);
    end if;
    -- An answer and an edit stay, and so does a post of a function that can not move one.
    for v in select public.team_post_plan(k.grp, k.line, '{}', '{}', false, true, false, false, true, k.buttons, c_all)
       union all select public.team_post_plan(k.grp, k.line, '{}', '{}', false, false, true, false, true, k.buttons, c_all)
       union all select public.team_post_plan(k.grp, k.line, '{}', '{}', false, false, false, false, false, k.buttons, c_all) loop
      if v->>'chat' is not null then bad := bad || format(E'\n%s moves an answer, an edit or an old sender: %s', k.id, k.line); end if;
    end loop;
  end loop;
  if bad <> '' then raise exception '%', bad; end if;

  -- "Zoom is disconnected": rings at night in the team group, never by this on Discord.
  update public.telegram_bot_settings set value = jsonb_set(value::jsonb, '{night}', '{"from": 0, "to": 24}')::text where key = 'team_post_plan';
  p := public.team_post_plan('discord:BOOKINGS', '⚠️ Emma''s Zoom is disconnected in Cal.com — a booking came back with no link');
  assert p->>'level' = 'normal' and p->>'silent' = 'true', p::text;
  p := public.team_post_plan('-5000003', '⚠️ Emma''s Zoom is disconnected in Cal.com — a booking came back with no link');
  assert p->>'level' = 'normal' and p->>'silent' = 'false' and p->>'area' = 'alarms', p::text;
  update public.telegram_bot_settings set value = jsonb_set(value::jsonb, '{night}', '{"from": 22, "to": 7}')::text where key = 'team_post_plan';
  -- Reports on, alarms not: the same group, two switches.
  p := public.team_post_plan('-5000003', '📈 FX today · 1 Jan', p_can_move => true, p_areas => '{reports}', p_count => false);
  assert p->>'chat' = '-5000008', p::text;
  p := public.team_post_plan('-5000003', '🚨 Database almost full: 480 of the 500 MB free plan', p_can_move => true, p_areas => '{reports}', p_count => false);
  assert p->>'chat' is null and p->>'area' = 'alarms', p::text;

  -- The same with the seven names an older copy of the code sends.
  p := public.team_post_plan(p_chat_id => '-5000003', p_text => '📈 FX today · 1 Jan', p_about => '{}', p_mentioned => '{}', p_has_action_buttons => false, p_has_reply => false, p_is_edit => false);
  assert p->>'on' = 'true' and p->'chat' = 'null'::jsonb;

  -- A card never goes where its buttons do not work, whatever its rule says.
  p := public.team_post_plan('-5000001', '📈 FX today · 1 Jan', '{}', '{}', true, false, false, false, true, '{la}', c_all);
  assert p->>'area' = 'reports' and p->>'chat' is null, p::text;
  p := public.team_post_plan('-5000001', '🚦 The queue', '{}', '{}', true, false, false, false, true, '{ps,pq}', c_all);
  assert p->>'chat' = '-5000002', p::text;
  p := public.team_post_plan('-5000001', '🚦 The queue', '{}', '{}', true, false, false, false, true, '{ps,ta}', c_all);
  assert p->>'chat' is null, p::text;

  -- One area on, by the setting: its kinds go, the others stay, and the count is kept for the group the post stands in.
  update public.telegram_bot_settings set value = jsonb_set(value::jsonb, '{areas}', '["reports"]')::text where key = 'team_post_plan';
  delete from public.team_post_counts;
  p := public.team_post_plan('-5000003', '📈 FX today · 1 Jan', p_can_move => true);
  assert p->>'chat' = '-5000008' and p->>'level' = 'normal', p::text;
  assert (select string_agg(chat_id, ',') from public.team_post_counts) = '-5000008';
  assert public.team_post_plan('-5000003', '🔔 3 loan requests wait for you', p_can_move => true)->>'chat' is null;
  -- Under the person's last post in the group it goes to, not in the one asked for.
  insert into public.team_posts (user_id, chat_id, message_id, last_at) values (ana, '-5000003', 31, now()), (ana, '-5000008', 81, now() - interval '1 hour');
  assert (public.team_post_plan('-5000003', '📈 FX today · 1 Jan', array[ana], p_can_move => true)->>'reply_to') = '81';
  assert (public.team_post_plan('-5000003', '📈 FX today · 1 Jan', array[ana])->>'reply_to') = '31';
  -- Discord and the groups with one subject of their own never lose a post.
  assert public.team_post_plan('discord:KYC', '📈 FX today · 1 Jan', p_can_move => true)->>'chat' is null;
  assert public.team_post_plan('-5000009', '📈 FX today · 1 Jan', p_can_move => true)->>'chat' is null;
  -- A rule whose area is changed moves at once; a group id that can not be one is never used.
  update public.telegram_bot_settings set value = '-5000077' where key = 'area_reports_chat_id';
  assert public.team_post_plan('-5000003', '📈 FX today · 1 Jan', p_can_move => true)->>'chat' = '-5000077';
  foreach bad in array array['', 'soon', '12345678', '-12'] loop
    update public.telegram_bot_settings set value = bad where key = 'area_reports_chat_id';
    assert public.team_post_plan('-5000003', '📈 FX today · 1 Jan', p_can_move => true)->>'chat' is null, bad;
  end loop;
  delete from public.telegram_bot_settings where key = 'area_reports_chat_id';
  p := public.team_post_plan('-5000003', '📈 FX today · 1 Jan', p_can_move => true);
  assert p->>'on' = 'true' and p->>'chat' is null;
  insert into public.telegram_bot_settings (key, value) values ('area_reports_chat_id', '-5000008');
  -- "areas" that can not be read, or is missing = off, and the rest of the plan works as before.
  for v in select unnest(array['"reports"', 'null', '{"reports": true}', '7', '[]', '[["reports"]]']::jsonb[]) loop
    update public.telegram_bot_settings set value = jsonb_set(value::jsonb, '{areas}', v)::text where key = 'team_post_plan';
    p := public.team_post_plan('-5000003', '📈 FX today · 1 Jan', p_can_move => true);
    assert p->>'on' = 'true' and p->>'chat' is null, v::text;
  end loop;
  update public.telegram_bot_settings set value = (value::jsonb - 'areas')::text where key = 'team_post_plan';
  p := public.team_post_plan('-5000003', '📈 FX today · 1 Jan', p_can_move => true);
  assert p->>'on' = 'true' and p->>'chat' is null;
  update public.telegram_bot_settings set value = '{broken' where key = 'team_post_plan';
  p := public.team_post_plan('-5000003', '📈 FX today · 1 Jan', p_can_move => true);
  assert p = '{"on": false, "send": true}', p::text;

  -- Only the server reads or writes where a post went.
  assert not has_table_privilege('authenticated', 'public.team_post_moves', 'select') and not has_table_privilege('anon', 'public.team_post_moves', 'select')
     and has_table_privilege('service_role', 'public.team_post_moves', 'insert') and (select relrowsecurity from pg_class where oid = 'public.team_post_moves'::regclass);
  select count(*) into n from pg_proc where proname = 'team_post_plan';
  assert n = 1, 'two team_post_plan functions: a call with the old names could not choose';
  for n in 1..3 loop
    assert not has_function_privilege('authenticated', (array['public.team_post_plan(text, text, uuid[], uuid[], boolean, boolean, boolean, boolean, boolean, text[], text[])', 'public.team_post_buttons_ok(text, text[])', 'public.team_post_fixed_chats()'])[n], 'execute');
  end loop;
  raise notice 'team_post_areas: % lines of % kinds, all good', (select count(*) from public.kinds), (select count(distinct id) from public.kinds);
end $$;
