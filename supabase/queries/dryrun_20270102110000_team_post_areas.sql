-- DRY RUN of 20270102110000_team_post_areas. Changes nothing, posts nothing, counts nothing.
-- Run this ONE statement. The last line raises an error on purpose: everything is rolled back and the answer comes back in the error text.
-- It holds only counts, settings and made-up names. It holds team_post_rules and the function for about a second (gives up after 3 s of waiting).
--
-- "rules" before / after / new: new MUST be 110 on the first run (the "FOR YOUR EYES" row is on live already; one more where it is not).
-- "changed_but_area" MUST be 0: rules that were there and read differently in anything but `area`. "with_area" = old rules that got one.
-- "groups" = the nine areas (alarms and reports: the same group) and their chat ids: compare with the groups of today. None may be null. "areas" MUST be [].
-- "moves_while_off" MUST be 0. "other_level" MUST be 0: made-up lines that would be louder or quieter than before the migration.
-- "discord_or_night" MUST be 0: the same by night, and for the copies on Discord ("Zoom is disconnected" on Telegram is left out: it always rang and still does).
-- "wrong" MUST be []: lines that get another area, or another group, than the table of 2027-01-01.
-- "functions" MUST be 1: only one team_post_plan. "ms_a_post" = how long one answer takes.
-- "kinds" = for a made-up first line of every kind: number · rule · level · area (- = it stays where it is sent).
do $do$
declare
  v_old jsonb;
  v_was text;
  v_loud int;
  v_out jsonb;
  v_at timestamptz;
  c_all constant text[] := array['decisions', 'pipeline', 'calls', 'money_in', 'money_out', 'loans_due', 'reply', 'alarms', 'reports'];
begin
  select jsonb_object_agg(t.id, to_jsonb(t) - 'area') into v_old from public.team_post_rules t;
  create temp table dry_kinds on commit drop as
    select v.*, (select btrim(s.value, E'" \n\r\t') from public.telegram_bot_settings s where s.key = v.key) as chat, null::jsonb as old, null::jsonb as off, null::jsonb as on_all, null::jsonb as old_night, null::jsonb as old_discord
      from (values
      (1, 'AR-01', 'kyc_alert_chat_id', array['ta'], null, '✅ Facebook connected — Ana Test'),
      (2, 'AR-02', 'kyc_alert_chat_id', array['mv', 'ta'], null, '📵 Facebook not confirmed — Ana Test'),
      (3, 'AR-03', 'kyc_alert_chat_id', array['mv', 'ta'], null, '👯 Second account — Ana Test'),
      (4, 'AR-04', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '🔕 Reminders didn''t turn on — Ana Test'),
      (5, 'AR-05', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '⏱️ Matched by timing: Facebook "Ana T" opened our chat 12s after Ana Test (@anatest) tapped the button'),
      (6, 'AR-06', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '🤝 Matched by name: Facebook "Ana T" ↔ Ana Test (@anatest). Their code never came.'),
      (7, 'AR-07', 'kyc_alert_chat_id', array['mv', 'ta'], 'decisions', '🤔 Is this them? "Ana T" just messaged the Page without a code.'),
      (8, 'AR-09', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '🚫 @anatest tried to connect Messenger (Facebook: Ana T), which is already on @bentest (approved). Refused: one Messenger per account.'),
      (9, 'AR-10', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '👥 @anatest already has an account: @bentest (same Messenger). The app asked them to sign in there · https://moodeng.app/admin/user/1'),
      (10, 'AR-10', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '🙋 @anatest tapped "This isn''t me" about other account @bentest, so they carry on here · https://moodeng.app/admin/user/1'),
      (11, 'AR-10', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '🔀 @anatest signed in to both accounts and moved Facebook to @bentest. Facebook now opens @bentest'),
      (12, 'AR-11', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '🚫 @anatest tried to connect WhatsApp +639000000000, which is already on @bentest. Refused: one WhatsApp per account.'),
      (13, 'AR-12', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '💬 Ana Test (@anatest) connected WhatsApp: +639000000000'),
      (14, 'AR-13', 'kyc_alert_chat_id', array[]::text[], 'decisions', '👥 Second account: @anatest looks like the same person as another account'),
      (15, 'AR-13', 'kyc_alert_chat_id', array[]::text[], 'decisions', '👥 Second account? @anatest may be the same person as another account'),
      (16, 'AR-13', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '🏠 Same home: @anatest shares a home with another account'),
      (17, 'AR-14', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '🏠 Same home check: new account @anatest'),
      (18, 'AR-15', 'kyc_alert_chat_id', array['bk'], 'decisions', '⚠️ New account @anatest is linked to a bad account — maybe the same person coming back, a mule or family:'),
      (19, 'AR-15', 'kyc_alert_chat_id', array['bk'], 'decisions', '⚠️ New account @anatest is linked to 2 bad accounts — maybe the same person coming back, a mule or family:'),
      (20, 'AR-16', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🤖 Auto-rejected @anatest — same person as an account we already turned down:'),
      (21, 'AR-16', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🤖 Auto-rejected @anatest — same phone and WhatsApp number as another account (one borrower per phone; mule check):'),
      (22, 'AR-16', 'kyc_alert_chat_id', array[]::text[], 'decisions', '👀 Linked accounts (observe only, not rejected) — @anatest looks like the same person as:'),
      (23, 'AR-17', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🚫 Blocked automatically: @anatest is linked to a bad account:'),
      (24, 'AR-18', 'kyc_alert_chat_id', array[]::text[], 'decisions', '⏸️ On hold: @anatest — linked to someone who is still new:'),
      (25, 'AR-18', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '▶️ Hold lifted: @anatest — sharing a home is only a warning now. We told them nothing.'),
      (26, 'AR-18', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '▶️ Hold lifted on its own: @anatest — their link was approved'),
      (27, 'AR-19', 'kyc_alert_chat_id', array['la', 'lr'], 'decisions', '🚫 AUTO-REJECTED (Facebook profile) — Ana Test · @anatest'),
      (28, 'AR-19', 'kyc_alert_chat_id', array['ta'], 'decisions', '👀 Facebook profile check (observe only, not rejected) — Ana Test · @anatest'),
      (29, 'AR-20', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '🪪 ID check — ⚠️ Not Started · Ana Test (@anatest)'),
      (30, 'AR-21', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '🪪 ID check — ✅ Approved · Ana Test (@anatest)'),
      (31, 'AR-22', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🪪 ID check — ❌ Declined · Ana Test (@anatest)'),
      (32, 'AR-22', 'kyc_alert_chat_id', array['kv'], 'decisions', '🪪 ID check — 👀 IN MANUAL REVIEW · Ana Test (@anatest)'),
      (33, 'AR-22', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🪪 ID check — 🚫 Duplicate face, blocked · Ana Test (@anatest)'),
      (34, 'AR-23', 'kyc_alert_chat_id', array['kr'], 'decisions', '🪪 Out of KYC tries — Ana Test'),
      (35, 'AR-24', 'kyc_alert_chat_id', array['vc', 'rs', 'cc', 'ta'], 'decisions', '📞 New borrower booked their intro call'),
      (36, 'AR-24', 'kyc_alert_chat_id', array['vc', 'rs', 'cc', 'ta'], 'decisions', '📞 Referred borrower booked their setup call with Emma'),
      (37, 'AR-24', 'kyc_alert_chat_id', array['la'], 'decisions', '🤝 New borrower wants to connect'),
      (38, 'AR-25', 'kyc_alert_chat_id', array[]::text[], 'calls', '✅ Ana Test · @anatest confirmed they''ll attend their call — Mon, Jan 4, 3:00 PM'),
      (39, 'AR-26', 'kyc_alert_chat_id', array[]::text[], 'calls', '🟢 Ana Test · @anatest just joined the call (Zoom name “Ana”).'),
      (40, 'AR-26', 'kyc_alert_chat_id', array[]::text[], 'calls', '🟡 Someone is in the waiting room as “Ana”. Maybe @anatest: the name doesn''t match.'),
      (41, 'AR-27', 'kyc_alert_chat_id', array['vc'], 'decisions', '🤖 ❌ No-show: Ana Test — by auto'),
      (42, 'AR-28', 'kyc_alert_chat_id', array['vc'], 'decisions', '📞 Ana Test''s call is starting — tap below as soon as you''re done (or in the admin panel → Call approvals).'),
      (43, 'AR-28', 'kyc_alert_chat_id', array['vc'], 'decisions', '📞 Did Ana Test show up?'),
      (44, 'AR-29', 'kyc_alert_chat_id', array[]::text[], 'decisions', '☀️ Onboarding check-in'),
      (45, 'AR-30', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '🎟️ Referral code ANA1 just used'),
      (46, 'AR-31', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '✍️ Finish-your-pre-screening reminder sent (connected Facebook, no pre-screening yet):'),
      (47, 'AR-32', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '📅 Book-your-call reminder sent (passed pre-screening, no call booked):'),
      (48, 'AR-33', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '📎 Stopped before the end of sign-up. We told them what is missing:'),
      (49, 'AR-34', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '📎 New sign-ups who sent no papers:'),
      (50, 'AR-35', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '📎 New sign-ups who sent no papers: turned down'),
      (51, 'AR-36', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '⏰ "Remind me later" (income questions said Not yet, 30 days ago). Messenger only reaches people who wrote to us in the last 24 hours:'),
      (52, 'AR-37', 'kyc_alert_chat_id', array[]::text[], 'decisions', '📄 Proof of income from Ana Test'),
      (53, 'AR-38', 'kyc_alert_chat_id', array['pi'], 'decisions', '👉 YOUR DECISION · Ana Test · numbers do not add up'),
      (54, 'AR-38', 'kyc_alert_chat_id', array[]::text[], 'decisions', '✅ APPROVED BY ITSELF · Ana Test'),
      (55, 'AR-38', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🚫 TURNED DOWN BY ITSELF · Ana Test'),
      (56, 'AR-38', 'kyc_alert_chat_id', array[]::text[], 'decisions', '↩️ SENT BACK TO THEM · Ana Test'),
      (57, 'AR-38', 'kyc_alert_chat_id', array['pi'], 'decisions', '👀 FOR YOUR EYES · Ana Test'),
      (58, 'AR-38', 'kyc_alert_chat_id', array['pi'], 'decisions', '📄 Proof of income from Ana Test, read now (our first read did not work)'),
      (59, 'AR-38', 'kyc_alert_chat_id', array[]::text[], 'decisions', '📄 Paper read: ✅ APPROVED BY ITSELF · Ana Test'),
      (60, 'AR-40', 'kyc_alert_chat_id', array['pi'], 'decisions', '🪪 Ana Test: name on their proof of income reads “Ben Test”. That is not their ID name “Ana Test”.'),
      (61, 'AR-41', 'kyc_alert_chat_id', array['pi'], 'decisions', '💬 Ana Test answered the AI''s questions'),
      (62, 'AR-41', 'kyc_alert_chat_id', array['pi'], 'decisions', '💬 Still open, so the app asked them: which month is this?'),
      (63, 'AR-42', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '📎 Proof sent by @anatest · asked by Ben'),
      (64, 'AR-42', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '📧 @anatest emailed papers to support@. They are on their account now'),
      (65, 'AR-42', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🎰 Ana Test told us about the betting (₱600, Example Bets)'),
      (66, 'AR-43', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🟡 AI read of @anatest''s proof (not a decision)'),
      (67, 'AR-43', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🟢 AI read of @anatest''s proof (not a decision)'),
      (68, 'AR-43', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🔴 AI read of @anatest''s proof (not a decision) · read by Claude, our backup AI'),
      (69, 'AR-43', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🟡 AI read of @anatest''s proof · your decision'),
      (70, 'AR-43', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🟡 Proof link of Ana Test: our AI has read it now (not a decision).'),
      (71, 'AR-44', 'kyc_alert_chat_id', array[]::text[], 'decisions', '⚠️ The AI couldn''t read @anatest''s proof — please read it by hand. We also try again by ourselves.'),
      (72, 'AR-44', 'kyc_alert_chat_id', array[]::text[], 'decisions', '📎 Proof link of Ana Test: our AI could not read it, 3 tries. It does not close by itself: please read it yourself.'),
      (73, 'AR-44', 'kyc_alert_chat_id', array[]::text[], 'decisions', '📎 Proof link of Ana Test: nobody looked at one.heic. We can’t open that kind of file.'),
      (74, 'AR-45', 'kyc_alert_chat_id', array[]::text[], 'decisions', '💬 @anatest answered your question (asked by Ben). Your yes or no now'),
      (75, 'AR-46', 'kyc_alert_chat_id', array[]::text[], 'decisions', '💬 Ana Test answered all our questions. Your yes or no now'),
      (76, 'AR-46', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🎰 Ana Test answered all our betting questions. Now they have to show it'),
      (77, 'AR-46', 'kyc_alert_chat_id', array[]::text[], 'decisions', '💬 Ana Test has not said everything. Your call'),
      (78, 'AR-47', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🎰 GAMBLING FOUND: Ana Test (@anatest)'),
      (79, 'AR-48', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🎰 Some betting found: Ana Test (@anatest)'),
      (80, 'AR-49', 'kyc_alert_chat_id', array[]::text[], 'decisions', '⚪ Betting not checked: Ana Test (@anatest)'),
      (81, 'AR-50', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🎰 May be betting, please look: Ana Test (@anatest)'),
      (82, 'AR-50', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🎰 BETTING on a photo from Messenger: Ana Test'),
      (83, 'AR-51', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🎰 Late betting check: Ana Test'),
      (84, 'AR-52', 'kyc_alert_chat_id', array[]::text[], 'decisions', '👀 A file to look at: Ana Test'),
      (85, 'AR-53', 'kyc_alert_chat_id', array[]::text[], 'decisions', '📄 Our move: our AI could not read a proof of income. Their page says our team will check it. Please open it by hand.'),
      (86, 'AR-54', 'kyc_alert_chat_id', array[]::text[], 'decisions', '📄 Ana Test: our check of their proof of income got no answer before. It has now:'),
      (87, 'AR-54', 'kyc_alert_chat_id', array[]::text[], 'decisions', '📎 Ana Test, proof link: our check of a paper got no answer before. It has now:'),
      (88, 'AR-55', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '✅ Ana Test: proof of income approved automatically (rule). One of our checks had no answer before; it has now, and it is clean. They were told.'),
      (89, 'AR-56', 'kyc_alert_chat_id', array[]::text[], null, 'Ana Test'),
      (90, 'AR-57', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '🔓 Ana Test''s password worked. The AI opened their payslip. You can open it without a password now.'),
      (91, 'AR-58', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '🔒 Ana Test sent a password in the chat. It did not open their payslip.'),
      (92, 'AR-58', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🔒 Ana Test: a locked PDF nobody has opened (proof of income, 30 Dec)'),
      (93, 'AR-59', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '📧 Ana Test emailed 2 files to support@'),
      (94, 'AR-59', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '📧 An email with 2 files says it is from Ana Test, but we can''t prove they sent it. Nothing was added to their account.'),
      (95, 'AR-60', 'kyc_alert_chat_id', array[]::text[], 'decisions', '👀 @anatest sent the info we asked for. Nobody has reviewed it yet.'),
      (96, 'AR-61', 'kyc_alert_chat_id', array[]::text[], 'decisions', '👀 @anatest''s papers need a look. No loan request of theirs goes on the board before that.'),
      (97, 'AR-62', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '✅ @anatest''s info is OK (Ben). Their loan request is back on the board.'),
      (98, 'AR-62', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '✅ Last check: @anatest''s papers are all in and read, and nothing is open. Their loan request is back on the board.'),
      (99, 'AR-62', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '✍️ @anatest signed the promise that they don''t gamble. Their loan request is back on the board.'),
      (100, 'AR-63', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '⏳ @anatest has NOT sent their info. Their $20 request is off the board until it comes.'),
      (101, 'AR-63', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '⏳ LAST REMINDER: @anatest still has not sent their info ($20 request).'),
      (102, 'AR-63', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '🗑 Removed @anatest''s $20 request: they never sent their info.'),
      (103, 'AR-63', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '📎 @anatest was funded ($20) but still has NOT sent their info.'),
      (104, 'AR-63', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '📎 Our system asked @anatest for one more paper by itself. Nothing new came in since.'),
      (105, 'AR-63', 'kyc_alert_chat_id', array[]::text[], 'decisions', '📥 @anatest sent something. Please check if it''s what we asked for.'),
      (106, 'AR-63', 'kyc_alert_chat_id', array[]::text[], 'alarms', '🚨 9 loan requests were due to be removed at once for missing info. That is not normal, so NONE were removed.'),
      (107, 'AR-63', 'kyc_alert_chat_id', array[]::text[], 'money_out', '⚠️ Ben chose to fund @anatest WITHOUT the info we asked for. This loan only: their next request is checked like anyone''s.'),
      (108, 'AR-64', 'kyc_alert_chat_id', array[]::text[], 'decisions', '👀 Ana Test asked for $20 and waits for you. Everything else is done, only this is open:'),
      (109, 'AR-65', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '🚫 @anatest''s $20 request LN-1 was not sent to lenders and was removed.'),
      (110, 'AR-66', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🚀 New Loan Request'),
      (111, 'AR-66', 'kyc_alert_chat_id', array[]::text[], 'decisions', '⏸ PARKED: they have not sent the info we asked for (or it is not reviewed yet). Not on the board.'),
      (112, 'AR-66', 'kyc_alert_chat_id', array[]::text[], 'decisions', '⏸ On hold until their video call: not shown to lenders.'),
      (113, 'AR-66', 'kyc_alert_chat_id', array[]::text[], 'decisions', '⏸ WAITING FOR YOU, not shown to lenders.'),
      (114, 'AR-66', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🚧 OVER THEIR CAP: cap $20, $20 already in use, asking $10.'),
      (115, 'AR-66', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🚨 SAME PERSON? Shares details with another account:'),
      (116, 'AR-67', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🛡️ FINAL risk check before funding — @anatest'),
      (117, 'AR-68', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🕒 Why now (request LN-1, $20): school fees'),
      (118, 'AR-68', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🩺 Someone is sick: their parent, at home now'),
      (119, 'AR-68', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🤖 Would auto-approve: yes'),
      (120, 'AR-69', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🔎 Papers read by Claude — @anatest'),
      (121, 'AR-70', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '📝 Loan request started, not sent'),
      (122, 'AR-71', 'kyc_alert_chat_id', array[]::text[], 'money_out', '💰 @anatest (FB: Ana T) was funded 20 USDC by @bentest'),
      (123, 'AR-72', 'kyc_alert_chat_id', array[]::text[], 'money_out', '🚨 Funded @anatest ($20) by @bentest, although they share details with:'),
      (124, 'AR-73', 'kyc_alert_chat_id', array[]::text[], 'money_out', '🛡️ Funded @anatest although the risk check said 🔴 STOP:'),
      (125, 'AR-74', 'kyc_alert_chat_id', array[]::text[], 'money_out', '🚨 LN-1: Ben funded it, but it was NOT recorded for them. Somebody else has it.'),
      (126, 'AR-75', 'kyc_alert_chat_id', array[]::text[], 'money_out', '⚠️ @anatest''s loan LN-1 was funded OVER their cap with no override: cap $20'),
      (127, 'AR-75', 'kyc_alert_chat_id', array[]::text[], 'money_out', '🔓 Cap override: @anatest, request LN-1'),
      (128, 'AR-76', 'kyc_alert_chat_id', array[]::text[], 'reply', '🆘 Ana Test (@anatest) says something isn''t working:'),
      (129, 'AR-77', 'kyc_alert_chat_id', array[]::text[], 'reply', '⚠️ @anatest asks for another loan — 3 repaid in the last 30 days. May be gaming the limit.'),
      (130, 'AR-78', 'kyc_alert_chat_id', array[]::text[], 'reply', '💬 Messenger message from Ana T couldn''t reach the Discord support ticket:'),
      (131, 'AR-78', 'kyc_alert_chat_id', array[]::text[], 'reply', '⚠️ A Discord reply to @anatest was NOT delivered on Messenger. The window is closed.'),
      (132, 'AR-79', 'kyc_alert_chat_id', array[]::text[], 'reply', '🙋 Ana Test (@anatest) says they are not interested anymore'),
      (133, 'AR-80', 'kyc_alert_chat_id', array['ra'], null, '🙋 Ana Test needs 5 more days · pay is late'),
      (134, 'AR-80', 'kyc_alert_chat_id', array['ra'], null, '📞 Ana Test wants a call · no number on file'),
      (135, 'AR-81', 'kyc_alert_chat_id', array[]::text[], 'loans_due', '📅 Ana Test moved the due date: 3 → 8 Jan (+5) · move 1 of 2'),
      (136, 'AR-82', 'kyc_alert_chat_id', array[]::text[], 'loans_due', '📅 Team extended Ana Test 1 week · fee $1 · pay $23 by 30 Dec (was 23 Dec)'),
      (137, 'AR-82', 'kyc_alert_chat_id', array[]::text[], 'loans_due', '📅 Ana Test extended 1 month · fee $3 · pay $25 by 22 Jan (was 23 Dec)'),
      (138, 'AR-83', 'kyc_alert_chat_id', array[]::text[], 'pipeline', '🐢 Ana Test is repaying fast and asking again: now on small steps (pace level 2). No action needed.'),
      (139, 'AR-84', 'kyc_alert_chat_id', array[]::text[], 'reply', '🩺 Check-in: @anatest replied 2 – money problem. They repaid early twice in 30 days. Please message them.'),
      (140, 'AR-85', 'kyc_alert_chat_id', array[]::text[], 'money_out', '💸 Pay Ana Test $2.00 USDC now — interest refund'),
      (141, 'AR-85', 'kyc_alert_chat_id', array[]::text[], 'money_out', '🎁 Pay Ana Test $5.00 USDC now — Shark Fighter bonus (10 friends repaid on time)'),
      (142, 'AR-86', 'kyc_alert_chat_id', array['rp'], null, '💸 Ana Test earned a referral reward — someone they referred took a loan and repaid it'),
      (143, 'AR-87', 'kyc_alert_chat_id', array[]::text[], 'money_out', '🧾 Ana Test sent their December invoice — pay $12.00 USDC'),
      (144, 'AR-88', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🙋 Ana Test says a friend is missing from their total'),
      (145, 'AR-89', 'kyc_alert_chat_id', array[]::text[], 'decisions', '🎬 New creator application 12'),
      (146, 'AR-90', 'kyc_alert_chat_id', array[]::text[], 'reports', '🤖 Come back: reached 4 borrowers (Messenger 2 · Email 1 · Push 1)'),
      (147, 'AR-91', 'kyc_alert_chat_id', array[]::text[], 'reports', '🔎 Onboarding friction · Dec 28 – Dec 31 · last 3 days'),
      (148, 'AR-92', 'kyc_alert_chat_id', array[]::text[], 'money_out', '⛽ <b>Moodeng gas wallet is low</b>: 0.001 ETH left.'),
      (149, 'AR-92', 'kyc_alert_chat_id', array[]::text[], 'money_out', '⛽ <b>Openfort gas is low</b>'),
      (150, 'AR-93', 'kyc_alert_chat_id', array[]::text[], 'alarms', '📵 Gemini credit has run out.'),
      (151, 'AR-93', 'kyc_alert_chat_id', array[]::text[], 'alarms', '✅ Gemini works again.'),
      (152, 'AR-93', 'kyc_alert_chat_id', array[]::text[], 'alarms', '📵 The backup AI (Claude) doesn’t work. Most likely its credit has run out'),
      (153, 'AR-93', 'kyc_alert_chat_id', array[]::text[], 'alarms', '🤖⚠️ <b>Gemini is failing</b>: sign-ups, papers and photos are not being read.'),
      (154, 'AR-94', 'kyc_alert_chat_id', array[]::text[], 'alarms', 'Paid services'),
      (155, 'AR-95', 'kyc_alert_chat_id', array[]::text[], 'alarms', '🚨 DeepSeek credit has run out ($0.00 left).'),
      (156, 'AR-95', 'kyc_alert_chat_id', array[]::text[], 'alarms', '🔋 DeepSeek credit is low: $1.00 left of $10.00.'),
      (157, 'AR-95', 'kyc_alert_chat_id', array[]::text[], 'alarms', '🤖⚠️ <b>DeepSeek API is failing</b> — AI features are degraded.'),
      (158, 'AR-96', 'kyc_alert_chat_id', array[]::text[], 'alarms', '📵 SendPulse plan has lapsed: every Messenger and WhatsApp send is failing.'),
      (159, 'AR-97', 'kyc_alert_chat_id', array[]::text[], 'money_in', '🧭 Money on the wrong network'),
      (160, 'AR-97', 'kyc_alert_chat_id', array[]::text[], 'money_in', '🛠 Instant Wallet contracts set up on Polygon, so money sent there by mistake can now come back.'),
      (161, 'AR-97', 'kyc_alert_chat_id', array[]::text[], 'money_in', '⚠️ Wrong-network recovery failed for @anatest ($5 on Polygon):'),
      (162, 'AR-97', 'kyc_alert_chat_id', array[]::text[], 'money_in', '✅ @anatest''s $5 is back on Base. Their Moodeng app now holds $5 USDC.'),
      (163, 'AR-98', 'kyc_alert_chat_id', array[]::text[], 'money_out', '🏦 <b>Fee discount</b>: LN-1 was repaid with a $0.50 discount.'),
      (164, 'AR-98', 'kyc_alert_chat_id', array[]::text[], 'money_out', '🪙 <b>Fee discount reserve is low</b>: $2 of approved amount left.'),
      (165, 'AR-99', 'kyc_alert_chat_id', array[]::text[], 'alarms', '🇮🇩 Rupiah moved +5.1% on loan LN-1 (up).'),
      (166, 'AR-99', 'kyc_alert_chat_id', array[]::text[], 'alarms', '⚠️ 🇮🇩 USD/IDR not updated: no source'),
      (167, 'AR-100', 'kyc_alert_chat_id', array[]::text[], null, '🇮🇩 Payout wallet is low: 3.00 USDT left. Top it up'),
      (168, 'AR-100', 'kyc_alert_chat_id', array['idwp'], null, '🚨 🇮🇩 Refund FAILED, please look'),
      (169, 'AR-101', 'kyc_alert_chat_id', array[]::text[], 'money_out', '🏦 Pay the vault'),
      (170, 'AR-102', 'kyc_alert_chat_id', array[]::text[], null, 'Usage: /move @username — then pick the new day and time.'),
      (171, 'PS-01', 'prescreen_chat_id', array[]::text[], 'pipeline', '🚦 The queue · Fri 1 Jan, 12:00'),
      (172, 'PS-02', 'prescreen_chat_id', array[]::text[], 'pipeline', '🌙 Pre-screening — last 24 hours (to 3:30 AM Bangkok)'),
      (173, 'PS-03', 'prescreen_chat_id', array[]::text[], 'pipeline', '🆕 New applicants, Friday 1 January'),
      (174, 'PS-04', 'prescreen_chat_id', array[]::text[], 'reports', '📊 Pre-screening: AI vs team, last 7 days'),
      (175, 'PS-05', 'prescreen_chat_id', array[]::text[], 'pipeline', '🧭 Who got stuck in the last 7 days, Friday'),
      (176, 'PS-05', 'prescreen_chat_id', array[]::text[], 'pipeline', '🧩 Waiting for them, past the interview (4): what is missing'),
      (177, 'PS-06', 'prescreen_chat_id', array['ps', 'pq'], 'decisions', '🎥 Pre-screening: Ana Test'),
      (178, 'PS-07', 'prescreen_chat_id', array[]::text[], 'pipeline', '🧾 Statement uploaded with pre-screening (3 pages) — result'),
      (179, 'PS-08', 'prescreen_chat_id', array[]::text[], 'decisions', '🎬 Paper questions: Ana Test (@anatest)'),
      (180, 'PS-08', 'prescreen_chat_id', array[]::text[], 'decisions', '🎥 Video answers: Ana Test (@anatest)'),
      (181, 'PS-09', 'prescreen_chat_id', array['pi'], 'decisions', '📄 Proof of income sent on Messenger (2 files) — result'),
      (182, 'PS-09', 'prescreen_chat_id', array['pi'], 'decisions', '📄 Proof of income result'),
      (183, 'PS-10', 'prescreen_chat_id', array[]::text[], 'decisions', '✅ Auto good fit (pre-screen) — 82/100. Approved for a call'),
      (184, 'PS-10', 'prescreen_chat_id', array[]::text[], 'decisions', '❌ Auto not a fit — 3 rounds of questions, still 30/100.'),
      (185, 'PS-10', 'prescreen_chat_id', array[]::text[], 'decisions', '❌ Auto-declined (no decision in 72 hours): Ana Test'),
      (186, 'PS-10', 'prescreen_chat_id', array[]::text[], 'decisions', '🚩 82/100, but not auto-approved — red flag: betting'),
      (187, 'PS-11', 'prescreen_chat_id', array[]::text[], 'decisions', '💬 Ana Test replied on Messenger:'),
      (188, 'PS-11', 'prescreen_chat_id', array['pq'], 'decisions', '📤 Sent on Messenger by Ben:'),
      (189, 'PS-12', 'prescreen_chat_id', array[]::text[], 'decisions', '⏰ Pre-screenings still waiting for ✅ / ❌ (3):'),
      (190, 'PS-12', 'prescreen_chat_id', array[]::text[], 'decisions', '⏰ Still waiting for ✅ / ❌ — Ana Test — 30 hours.'),
      (191, 'PS-13', 'prescreen_chat_id', array['ps'], 'decisions', '🟢 Ana Test: everything is in and checked, and nothing looks odd. No call needed: you can approve them for a loan.'),
      (192, 'PS-14', 'prescreen_chat_id', array[]::text[], 'decisions', '🗣 Income interview: asking on Messenger, one short question at a time (at most 5 more).'),
      (193, 'PS-15', 'prescreen_chat_id', array[]::text[], 'decisions', '🔒 Their PDF is still locked, so we reminded them on Messenger. Not approved until someone can read it.'),
      (194, 'PS-16', 'prescreen_chat_id', array[]::text[], 'reply', '📵 Quiet, and our automatic messages cannot reach them (chat closed, no email, no app notifications). Only you can write to them:'),
      (195, 'PS-16', 'prescreen_chat_id', array[]::text[], 'pipeline', '⏸ Paused: we warned them and heard nothing. Not rejected, it opens again when they come back:'),
      (196, 'PS-16', 'prescreen_chat_id', array[]::text[], 'pipeline', '👋 Back again, the pause ended:'),
      (197, 'PS-16', 'prescreen_chat_id', array[]::text[], 'pipeline', '📞 Most papers are in, then 12 hours quiet. We offered them a call.'),
      (198, 'PS-17', 'prescreen_chat_id', array[]::text[], 'pipeline', '⏰ Quiet for 5 days. We told them we will pause it:'),
      (199, 'PS-18', 'prescreen_chat_id', array[]::text[], 'pipeline', '🧩 2 people are stuck: what is missing'),
      (200, 'PS-19', 'prescreen_chat_id', array[]::text[], 'pipeline', '✅ Pre-screened person signed up: Ana Test'),
      (201, 'PS-19', 'prescreen_chat_id', array[]::text[], 'pipeline', 'ℹ️ An existing account did the pre-screening: Ana Test'),
      (202, 'PS-20', 'prescreen_chat_id', array[]::text[], 'pipeline', '📞 @bentest: Cara approved Ana Test (@anatest) for a call. Not for a loan yet.'),
      (203, 'RO-01', 'team_group_chat_id', array[]::text[], 'money_in', '✅ Loan repaid'),
      (204, 'RO-02', 'team_group_chat_id', array[]::text[], 'money_out', '💸 New loan request'),
      (205, 'RO-03', 'team_group_chat_id', array[]::text[], 'decisions', '🔔 3 loan requests wait for you'),
      (206, 'RO-04', 'team_group_chat_id', array['cc', 'ta'], 'calls', '📋 Call in 14 min — Ana Test · @anatest'),
      (207, 'RO-04', 'team_group_chat_id', array[]::text[], 'calls', '🛡️ Risk check before the call — Ana Test · @anatest'),
      (208, 'RO-05', 'team_group_chat_id', array['cc'], 'calls', '⚠️ Couldn''t reach Ana Test · @anatest for the ✅ — may not show'),
      (209, 'RO-06', 'team_group_chat_id', array[]::text[], 'calls', '✅ Call check — Ana Test · @anatest: the form matches the call'),
      (210, 'RO-06', 'team_group_chat_id', array[]::text[], 'calls', '⚠️ Call check — Ana Test · @anatest: 2 things don''t match the call'),
      (211, 'RO-06', 'team_group_chat_id', array[]::text[], 'calls', '📝 Call transcript in — Ana Test · @anatest'),
      (212, 'RO-07', 'team_group_chat_id', array[]::text[], 'loans_due', '📅 Due today (2 loans)'),
      (213, 'RO-08', 'team_group_chat_id', array[]::text[], 'loans_due', '⚠️ Overdue (1 loan)'),
      (214, 'RO-09', 'team_group_chat_id', array[]::text[], 'money_in', '🟡 @anatest (FB: Ana T) paid 5 USDC to @bentest (partial)'),
      (215, 'RO-10', 'team_group_chat_id', array[]::text[], 'reports', '📈 FX today · 1 Jan 2027'),
      (216, 'RO-11', 'team_group_chat_id', array[]::text[], 'alarms', '🔴 [fraud-scan] 2 new signals'),
      (217, 'RO-11', 'team_group_chat_id', array[]::text[], 'alarms', '🟠 [kyc] Cash-out face check blocked a cash-out'),
      (218, 'RO-11', 'team_group_chat_id', array[]::text[], 'money_out', '🔴 [vault] Vault: our cover dropped'),
      (219, 'RO-11', 'team_group_chat_id', array[]::text[], 'money_out', '🟠 [vault] Vault: payback is late'),
      (220, 'RO-12', 'team_group_chat_id', array[]::text[], 'decisions', '🚨 Possible fraud: Ana Test sent this as proof of income'),
      (221, 'RO-13', 'team_group_chat_id', array[]::text[], 'reports', '🛡️ KYC cross-check: 3 new (1 red, 2 orange)'),
      (222, 'RO-14', 'team_group_chat_id', array[]::text[], 'loans_due', '📨 Messenger repay reminders to send by hand (4)'),
      (223, 'RO-14', 'team_group_chat_id', array[]::text[], 'loans_due', '🌙 Night-shift Messenger reminders that did not go out tonight (1)'),
      (224, 'RO-15', 'team_group_chat_id', array[]::text[], 'money_in', '🚨 Ana Test (@anatest) repaid $21.00.'),
      (225, 'RO-16', 'team_group_chat_id', array[]::text[], 'money_in', '🤖 Next-loan read · anatest'),
      (226, 'RO-17', 'team_group_chat_id', array[]::text[], 'alarms', '🚨 Database almost full: 480 of the 500 MB free plan (20 MB left).'),
      (227, 'RO-17', 'team_group_chat_id', array[]::text[], 'alarms', '⚠️ Database is getting big: 400 of the 500 MB free plan (100 MB left).'),
      (228, 'RO-18', 'team_group_chat_id', array[]::text[], 'alarms', '⚠️ Moodeng sign-ups are busy: about 90 sign-in emails went out in the last hour.'),
      (229, 'RO-18', 'team_group_chat_id', array[]::text[], 'alarms', '📱 First phone (SMS code) sign-up on Moodeng.'),
      (230, 'RO-18', 'team_group_chat_id', array[]::text[], 'alarms', '🚨 2 Moodeng accounts share wallet 0x1, and at least one signed up by phone.'),
      (231, 'RO-18', 'team_group_chat_id', array[]::text[], 'alarms', '📵 SMS codes (Semaphore): low balance'),
      (232, 'RO-18', 'team_group_chat_id', array[]::text[], 'alarms', '📨 Messenger reminder relay (a Mac): stopped'),
      (233, 'RO-19', 'team_group_chat_id', array[]::text[], 'reports', '💜 Ana Test turned on Viber reminders'),
      (234, 'RO-19', 'team_group_chat_id', array[]::text[], 'reply', '💬 Viber from Ana Test'),
      (235, 'RO-19', 'team_group_chat_id', array[]::text[], 'loans_due', '💜 Send on Viber by hand (2)'),
      (236, 'RO-20', 'team_group_chat_id', array[]::text[], 'pipeline', '🏢 Ana Test asked Example Agency to confirm them, and agreed that repayments come out of their pay.'),
      (237, 'RO-21', 'team_group_chat_id', array[]::text[], 'reply', '🆘 Mecha hand-off — a visitor asked for a human.'),
      (238, 'RO-22', 'team_group_chat_id', array[]::text[], 'alarms', '⚠️ Emma''s Zoom is disconnected in Cal.com — a booking came back with no link, so it was cancelled'),
      (239, 'RO-23', 'team_group_chat_id', array[]::text[], 'loans_due', '🔔 Nudge sent'),
      (240, 'RO-23', 'team_group_chat_id', array[]::text[], 'loans_due', '📅 Loan extended'),
      (241, 'RO-23', 'team_group_chat_id', array[]::text[], 'loans_due', '💚 Connect sent'),
      (242, 'RO-24', 'team_group_chat_id', array[]::text[], null, '🎁 New GrabFood voucher claim — ₱100'),
      (243, 'RO-25', 'team_group_chat_id', array[]::text[], null, 'Lenders (2): @bentest, @caratest'),
      (244, 'NEW-1', 'team_group_chat_id', array[]::text[], 'money_in', '🛑 Payment to check · $20.00 · @anatest · LN-1'),
      (245, 'NEW-1', 'team_group_chat_id', array[]::text[], 'money_in', '🛑 Limit did not grow · @anatest'),
      (246, 'LD-01', 'loans_due_chat_id', array[]::text[], 'loans_due', '💰 Loans due · Fri 1 Jan · 30 loans · $522'),
      (247, 'LD-02', 'loans_due_chat_id', array[]::text[], 'loans_due', '✅ Ana Test repaid $21 · 30 loans left, $501'),
      (248, 'LD-03', 'loans_due_chat_id', array[]::text[], 'loans_due', '📞 4 calls not made today: https://moodeng.app/admin/call-today'),
      (249, 'LD-03', 'loans_due_chat_id', array[]::text[], 'loans_due', '☎️ Wrong number: Ana Test. Ask for a new number on Messenger'),
      (250, 'LD-04', 'loans_due_chat_id', array[]::text[], 'money_out', '🤝 Ana Test @anatest said yes to the old loan plan. Their old loan is closed on our side: pay the vault $20.00.'),
      (251, 'LD-05', 'loans_due_chat_id', array[]::text[], 'money_out', '💸 Bills due this week: $80'),
      (252, 'LD-06', 'loans_due_chat_id', array[]::text[], 'reports', '📊 What predicts repayment (weekly)'),
      (253, 'LD-07', 'loans_due_chat_id', array[]::text[], 'reports', '🧠 AI brain: this week''s learning'),
      (254, 'LD-07', 'loans_due_chat_id', array[]::text[], 'reports', '🧠 Upload lessons: 9 refused sends from 4 people in 7 days.'),
      (255, 'LD-08', 'loans_due_chat_id', array[]::text[], 'loans_due', '📞 Call today — 3 late, no reply on Messenger, email or chat for 3+ days'),
      (256, 'MS-01', 'messenger_alert_chat_id', array[]::text[], 'reply', '💬 New Messenger chat from Ana Test'),
      (257, 'MS-01', 'messenger_alert_chat_id', array[]::text[], 'reply', '💬 Ana Test on Messenger'),
      (258, 'MS-03', 'messenger_alert_chat_id', array[]::text[], 'reply', '🎵 Ana Test on TikTok'),
      (259, 'MS-04', 'messenger_alert_chat_id', array[]::text[], 'reply', '💬 Website chat from Ana Test'),
      (260, 'MS-05', 'messenger_alert_chat_id', array[]::text[], 'reply', '📧 Email to support@ from Ana Test'),
      (261, 'WD-01', 'cashout_alert_chat_id', array[]::text[], 'money_out', '💸 Cash-out: $20 USDC'),
      (262, 'WD-02', 'cashout_alert_chat_id', array[]::text[], 'money_out', '💬 Cash-out check-in reply'),
      (263, 'WD-03', 'cashout_alert_chat_id', array[]::text[], 'reply', '🚨 Cash-out check-in: needs help'),
      (264, 'WD-03', 'cashout_alert_chat_id', array[]::text[], 'reply', '🚨 Cash-out check-in: needs help with pesos'),
      (265, 'WD-04', 'cashout_alert_chat_id', array[]::text[], 'money_out', '💬 Cash-out check-in: pesos'),
      (266, 'WD-05', 'cashout_alert_chat_id', array[]::text[], 'money_out', '🔕 Cash-out check-in: no reply in 24h'),
      (267, 'WD-05', 'cashout_alert_chat_id', array[]::text[], 'money_out', '🎮 Cash-out check-in, next day: Ana Test: liked it · replied in 5 min'),
      (268, 'WD-06', 'cashout_alert_chat_id', array[]::text[], 'money_in', '💰 Money arrived in a borrower''s wallet'),
      (269, 'WD-07', 'cashout_alert_chat_id', array[]::text[], 'money_in', '🤖 Auto-paid $10 for Ana Test from their Instant Wallet (deposit $10). Loan fully paid.'),
      (270, 'WD-07', 'cashout_alert_chat_id', array[]::text[], 'money_in', '⏳ Auto-pay waiting: Ana Test put $10 in their wallet early'),
      (271, 'WD-07', 'cashout_alert_chat_id', array[]::text[], 'money_in', '✅ Auto-pay for Ana Test ($10) did go through and is recorded on the loan.'),
      (272, 'WD-08', 'cashout_alert_chat_id', array[]::text[], 'money_in', '🚨 Auto-pay for Ana Test ($10) was SIGNED but the result is unclear: timeout'),
      (273, 'WD-08', 'cashout_alert_chat_id', array[]::text[], 'money_in', '🚨 Auto-pay stuck (loan 1, $10): it may or may not have gone out.'),
      (274, 'WD-08', 'cashout_alert_chat_id', array[]::text[], 'money_in', '⚠️ Auto-pay failed for Ana Test ($10): not enough money'),
      (275, 'WD-08', 'cashout_alert_chat_id', array[]::text[], 'money_in', '✅ Auto-pay self-test passed: our key sent a no-money call'),
      (276, 'WD-09', 'cashout_alert_chat_id', array[]::text[], 'alarms', '🔑 Auto-pay key runs out before they pay (2):'),
      (277, 'RM-01', 'call_changes_chat_id', array['ta'], 'calls', '📅 New Moodeng call booked'),
      (278, 'RM-02', 'call_changes_chat_id', array[]::text[], 'calls', '🗓️ Freed Ana Test · @anatest''s slot (Tue 3:00 PM) — they didn''t confirm in the hour before'),
      (279, 'RM-03', 'call_changes_chat_id', array['cc', 'ta'], 'calls', '🔄 Call moved: Ana Test · @anatest'),
      (280, 'RM-04', 'call_changes_chat_id', array[]::text[], 'calls', '🗓️ Ana Test · @anatest cancelled their call — their request is closed and they''ve been asked to rebook.'),
      (281, 'RM-05', 'call_changes_chat_id', array[]::text[], 'calls', '📅 Call booked straight on Cal.com (not through the app) — no Moodeng account has this email'),
      (282, 'RM-05', 'call_changes_chat_id', array['cc', 'ta'], 'calls', '📅 Ana Test booked straight on Cal.com (not through the app)'),
      (283, 'RM-05', 'call_changes_chat_id', array[]::text[], 'calls', '📅 Ana Test booked a second call straight on Cal.com: Tue 3:00 PM.'),
      (284, 'RM-05', 'call_changes_chat_id', array[]::text[], 'calls', '📅 Ana Test is rejected but booked a call straight on Cal.com: Tue 3:00 PM.'),
      (285, 'RM-06', 'call_changes_chat_id', array[]::text[], 'calls', '🤖 Auto-rejected — missed 2 calls. They were told why.'),
      (286, 'RW-01', 'voucher_alert_chat_id', array['vo'], null, '🎁 Food voucher claim: Ana Test'),
      (287, 'RW-02', 'voucher_alert_chat_id', array['vm'], null, '🧾 Daily rewards check — people who claimed'),
      (288, 'RW-03', 'voucher_alert_chat_id', array[]::text[], null, '✅ Ana Test got their voucher.'),
      (289, 'RW-04', 'voucher_alert_chat_id', array[]::text[], null, 'Free announcement'),
      (290, 'AF-01', 'affiliate_payday_chat_id', array[]::text[], null, '💸 Payday Dec 30: pay Ana Test $15.00 USDC'),
      (291, 'AF-02', 'affiliate_payday_chat_id', array[]::text[], null, '💸 Payday Dec 30: nothing to pay partners this time.'),
      (292, 'SO-01', 'social_group_chat_id', array[]::text[], null, '📣 Weekly social recap · Dec 21 – 27'),
      (293, 'MA-01', 'booking_bot_alert_chat_id', array[]::text[], 'calls', '📝 Booking bot · call prep · Ana Test'),
      (294, 'MA-01', 'booking_bot_alert_chat_id', array[]::text[], 'calls', '⏸️ Booking bot · held off · Ana Test'),
      (295, 'ID-01', 'id_alert_chat_id', array[]::text[], null, '🟡 Walt watch: the list is stale'),
      (296, 'ID-02', 'id_bot_copy_chat_id', array[]::text[], null, '🇮🇩 Bot → Ana Test · repay_due'),
      (297, 'AR-39', 'kyc_alert_chat_id', array[]::text[], null, '📬 They got the answer by Messenger.'),
      (298, 'AR-39', 'kyc_alert_chat_id', array[]::text[], null, 'Not told: this borrower is rejected or blocked.'),
      (299, 'NEW-2', 'kyc_alert_chat_id', array[]::text[], 'decisions', '⚠️ Asked us to close their account — @anatest'),
      (300, 'NEW-3', 'kyc_alert_chat_id', array['pi'], 'decisions', '🚫 No new loans, automatically: gambling · no score'),
      (301, 'AR-78', 'kyc_alert_chat_id', array[]::text[], 'reply', '💬 Messenger message from Ana T couldn''t be saved as a ticket:'),
      (302, 'AR-78', 'kyc_alert_chat_id', array[]::text[], 'reply', '🎵 TikTok message from Ana T couldn''t be saved as a ticket:')
      ) as v(n, id, key, buttons, area, line);
  update dry_kinds set old = public.team_post_plan(chat, line, '{}', '{}', cardinality(buttons) > 0, false, false, false);

  -- Always night, for a moment (undone with the rest).
  select value into v_was from public.telegram_bot_settings where key = 'team_post_plan';
  update public.telegram_bot_settings set value = jsonb_set(value::jsonb, '{night}', '{"from": 0, "to": 24}')::text where key = 'team_post_plan';
  update dry_kinds set old_night = public.team_post_plan(chat, line, p_count => false), old_discord = public.team_post_plan('discord:BOOKINGS', line, p_count => false);
  update public.telegram_bot_settings set value = v_was where key = 'team_post_plan';

  execute $mig$
-- Each kind of team post goes to the group where it belongs, and which group that is = a row (2027-01-01, round 3 of the
-- clean-up of the team posts). SHIPS OFF: telegram_bot_settings.team_post_plan gets "areas": [] and nothing moves.
--
--   team_post_rules.area           the area a kind belongs to; null = it stays where its sender sends it
--   area_<area>_chat_id            nine settings: the group of each area
--   team_post_plan "areas"         the areas that are on, for example ["reports", "calls"]. Empty, missing, unreadable = none
--   team_post_plan() → chat        the group this post goes to, null = where it was sent. telegram.ts does it
--   team_post_moves                where a post that went elsewhere is, so its answers, edits and files find it (teamPostMoves.ts)
--
-- Turn an area on:   update public.telegram_bot_settings set value = jsonb_set(value::jsonb, '{areas}', '["reports"]')::text where key = 'team_post_plan';
-- All off again:     … '[]' …
-- What it would do:  supabase/queries/replay_team_post_areas.sql
-- "alarms" and "reports" go to the same group but have a switch each: reports can be on while nobody is sure that group is watched.
--
-- TO MOVE THINGS. Each group id stands under two settings: the key its senders read (for example kyc_alert_chat_id) and
-- area_<area>_chat_id. Another Telegram group in the place of an old one: change BOTH. An area to another group: only the area's key.
--
-- A GROUP UPGRADED TO A SUPERGROUP. The bot numbers its messages in ONE row over all basic groups (live, 2027-01-01: 2,352 ids, none in
-- two groups), and team_post_moves relies on that. A supergroup gets a new id and numbers of its own: then a message id alone says
-- nothing, team_post_moves is right only with asked_chat AND message_id together (that is how it is read), rows from before the upgrade
-- point to a chat that is gone, and what closes old posts (closePosts.ts, admin_message_refs) has to be checked.
--
-- No rule changes its level, and no text changes. Nothing is sent by this file. Safe to run again.
set lock_timeout = '3s';

-- ── 1. The area of a kind ──────────────────────────────────────────────────────
alter table public.team_post_rules add column if not exists area text;
do $$ begin
  if not exists (select 1 from pg_catalog.pg_constraint where conrelid = 'public.team_post_rules'::regclass and conname = 'team_post_rules_area_check') then
    alter table public.team_post_rules add constraint team_post_rules_area_check
      check (area in ('decisions', 'pipeline', 'calls', 'money_in', 'money_out', 'loans_due', 'reply', 'alarms', 'reports'));
  end if;
end $$;
comment on column public.team_post_rules.area is 'The group this kind belongs to (setting area_<area>_chat_id), used while the area is in team_post_plan "areas". null = it stays where its sender sends it.';

-- ── 2. The group of each area: the ids of today, read from the settings ────────
insert into public.telegram_bot_settings (key, value, description)
select 'area_' || v.area || '_chat_id', btrim(s.value, E'" \n\r\t'), 'Team posts of the area "' || v.area || '" (' || v.what || ') go to this group while the area is on (team_post_plan "areas").'
  from (values
    ('decisions', 'kyc_alert_chat_id', 'what needs a yes or no from a person'),
    ('pipeline', 'prescreen_chat_id', 'where people are on their way to a loan'),
    ('calls', 'call_changes_chat_id', 'calls, all but the decision'),
    ('money_in', 'team_group_chat_id', 'repayments and money that arrives'),
    ('money_out', 'cashout_alert_chat_id', 'loans funded, cash-outs, payouts, vault, bills'),
    ('loans_due', 'loans_due_chat_id', 'what is due and who to call'),
    ('reply', 'messenger_alert_chat_id', 'a borrower wrote or needs an answer'),
    ('alarms', 'booking_bot_alert_chat_id', 'something is broken, runs out or looks wrong: a person may have to act'),
    ('reports', 'booking_bot_alert_chat_id', 'only to read')
  ) as v(area, key_now, what)
  join public.telegram_bot_settings s on s.key = v.key_now
on conflict (key) do nothing;

-- ── 3. The switch: no area is on ───────────────────────────────────────────────
update public.telegram_bot_settings
   set value = (value::jsonb || '{"areas": []}')::text
 where key = 'team_post_plan' and not (value::jsonb ? 'areas');

-- ── 4. Where a post that went elsewhere is ─────────────────────────────────────
create table if not exists public.team_post_moves (
  asked_chat text not null,
  message_id bigint not null,
  real_chat text not null,
  at timestamptz not null default now(),
  primary key (asked_chat, message_id)
);
comment on table public.team_post_moves is 'A team post its rule sent to another group than the sender asked for: asked_chat + message_id → real_chat. Written and read by _shared/teamPostMoves.ts.';
alter table public.team_post_moves enable row level security;
revoke all on public.team_post_moves from public, anon, authenticated;
grant select, insert, update, delete on public.team_post_moves to service_role;

-- ── 5. Which cards may go where ────────────────────────────────────────────────
-- telegram-webhook answers "Not allowed here." to a button tapped in a group it does not take that button in. Its lists, by the
-- first word of what a button calls back. Change this together with telegram-webhook/index.ts.
create or replace function public.team_post_buttons_ok(p_area text, p_buttons text[]) returns boolean
language sql immutable set search_path to '' as $$
  select case
    when p_area in ('decisions', 'money_in') then true -- the two admin groups take every button
    when p_area = 'pipeline' then coalesce(p_buttons, '{}') <@ array['pi', 'ps', 'pq', 'bk']
    when p_area = 'calls' then coalesce(p_buttons, '{}') <@ array['rs', 'cc', 'ta']
    else cardinality(coalesce(p_buttons, '{}')) = 0
  end
$$;
-- Groups with one subject of their own: no post leaves them by a rule.
create or replace function public.team_post_fixed_chats() returns text[]
language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(btrim(s.value, E'" \n\r\t')), '{}') from public.telegram_bot_settings s
   where s.value is not null
     and s.key in ('affiliate_payday_chat_id', 'social_group_chat_id', 'voucher_alert_chat_id', 'id_alert_chat_id', 'id_bot_copy_chat_id', 'lender_group_chat_id')
$$;

-- ── 6. The plan says where ─────────────────────────────────────────────────────
-- From the live definition; my lines are marked. Three new arguments, so the old one goes (in the same transaction): a call
-- with the old seven names still finds this one.
--   p_can_move  the caller can send the post elsewhere. Code from before today does not say so: its posts stay, and "chat" is null
--   p_buttons   the first word of what each button calls back
--   p_areas     as if these areas were on (for the replay); null = the setting
drop function if exists public.team_post_plan(text, text, uuid[], uuid[], boolean, boolean, boolean, boolean);
create or replace function public.team_post_plan(
  p_chat_id text,
  p_text text,
  p_about uuid[] default '{}',
  p_mentioned uuid[] default '{}',
  p_has_action_buttons boolean default false,
  p_has_reply boolean default false,
  p_is_edit boolean default false,
  p_count boolean default true,
  p_can_move boolean default false,
  p_buttons text[] default '{}',
  p_areas text[] default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  cfg jsonb;
  v_mark text;
  v_text text := coalesce(p_text, '');
  v_line text;
  v_discord boolean := coalesce(p_chat_id, '') like 'discord:%';
  r record;
  v_hit boolean;
  v_level text := 'normal';
  v_label text := 'other posts';
  v_urgent boolean := false;
  v_send boolean;
  v_silent boolean;
  v_hour integer;
  v_from integer;
  v_to integer;
  v_night boolean;
  v_people uuid[];
  v_reply bigint;
  v_area text; -- 20270102110000: the area of the rule that matched
  v_areas jsonb; -- 20270102110000: the areas that are on
  v_to_chat text; -- 20270102110000: the group of that area, null = the post stays
  v_chat text := p_chat_id; -- 20270102110000: the group the post will stand in
begin
  select value::jsonb into cfg from public.telegram_bot_settings where key = 'team_post_plan';
  if cfg is null or coalesce((cfg->>'on')::boolean, false) is not true then
    return jsonb_build_object('on', false, 'send', true);
  end if;

  -- The first line, made as log_team_post makes its title. An edited card may still carry the mark.
  v_mark := nullif(cfg->>'mark', '');
  if v_mark is not null and starts_with(v_text, v_mark) then
    v_text := substr(v_text, length(v_mark) + 1);
  end if;
  v_line := btrim(regexp_replace(split_part(btrim(v_text, E' \n\r\t'), E'\n', 1), '<[^>]+>', '', 'g'));

  for r in
    select t.pattern, t.level, t.label, t.urgent, t.area -- 20270102110000: area
    from public.team_post_rules t
    where t.active
      and (
        t.chat_key is null
        or (v_discord and t.chat_key in ('discord', p_chat_id))
        or (not v_discord and exists (
          select 1 from public.telegram_bot_settings s
          where s.key = t.chat_key and btrim(s.value, E'" \n\r\t') = btrim(p_chat_id)
        ))
      )
    order by t.position, t.id
  loop
    begin
      v_hit := v_line ~* r.pattern;
    exception when others then
      v_hit := false; -- a pattern that can't be read is skipped
    end;
    if v_hit then
      v_level := r.level;
      v_label := r.label;
      v_urgent := r.urgent;
      v_area := r.area; -- 20270102110000: new
      exit;
    end if;
  end loop;

  -- 20270102110000: the group where this kind belongs, when its area is on. Never for an edit or an answer: they stay with their
  -- message. Never a card to a group where telegram-webhook does not take its buttons, and never out of the groups of
  -- team_post_fixed_chats(). Anything odd = the post stays.
  if v_area is not null and not v_discord and coalesce(p_can_move, false) and not coalesce(p_has_reply, false) and not coalesce(p_is_edit, false) then
    v_areas := case when p_areas is not null then to_jsonb(p_areas) else cfg->'areas' end;
    if jsonb_typeof(v_areas) = 'array' and v_areas ? v_area and public.team_post_buttons_ok(v_area, p_buttons)
       and not (btrim(p_chat_id) = any (public.team_post_fixed_chats())) then
      select btrim(s.value, E'" \n\r\t') into v_to_chat from public.telegram_bot_settings s where s.key = 'area_' || v_area || '_chat_id';
      if v_to_chat !~ '^-[0-9]{5,20}$' or v_to_chat = btrim(p_chat_id) then v_to_chat := null; end if;
      v_chat := coalesce(v_to_chat, p_chat_id);
    end if;
  end if;

  v_send := not (v_level = 'log' and not coalesce(p_has_action_buttons, false) and not coalesce(p_is_edit, false));

  v_hour := extract(hour from now() at time zone coalesce(
    (select nullif(btrim(value, E'" \n\r\t'), '') from public.telegram_bot_settings where key = 'team_timezone'), 'Asia/Bangkok'));
  v_from := (cfg #>> '{night,from}')::integer;
  v_to := (cfg #>> '{night,to}')::integer;
  v_night := coalesce(case when v_from <= v_to then v_hour >= v_from and v_hour < v_to else v_hour >= v_from or v_hour < v_to end, false);
  v_silent := not coalesce(p_is_edit, false) and (v_level = 'fyi' or (v_night and not v_urgent));

  -- Under the person's last post here, when the post is about exactly one person.
  if coalesce((cfg->>'threads')::boolean, false) and not v_discord
     and not coalesce(p_has_reply, false) and not coalesce(p_is_edit, false) then
    select coalesce(array_agg(distinct u), '{}') into v_people from unnest(p_about) as u where u is not null;
    if cardinality(v_people) = 0 then
      -- Team members named on a post ("by @someone") aren't who it is about.
      select coalesce(array_agg(distinct m), '{}') into v_people
      from unnest(p_mentioned) as m
      where m is not null and not exists (select 1 from public.admin_users a where a.user_id = m and a.active);
    end if;
    if cardinality(v_people) = 1 then
      select t.message_id into v_reply
      from public.team_posts t
      where t.user_id = v_people[1] and t.chat_id = v_chat -- 20270102110000: was p_chat_id
        and t.message_id is not null
        and t.last_at > now() - coalesce((cfg->>'thread_hours')::numeric, 72)::double precision * interval '1 hour'
      order by t.last_at desc
      limit 1;
    end if;
  end if;

  if coalesce(p_count, true) and not coalesce(p_is_edit, false) then
    insert into public.team_post_counts as c (hour, chat_id, level, label, n)
    values (date_trunc('hour', now()), v_chat, -- 20270102110000: was p_chat_id
      case when v_send then v_level else 'held' end, v_label, 1)
    on conflict (hour, chat_id, level, label) do update set n = c.n + 1;
  end if;

  return jsonb_build_object(
    'on', true,
    'level', v_level,
    'label', v_label,
    'send', v_send,
    'silent', v_silent,
    'reply_to', v_reply,
    'mark', case when v_level = 'act' then v_mark end,
    'bold', coalesce((cfg->>'bold')::boolean, false),
    -- The mark whatever the level: an edit takes it out of the old text (a decided card no longer needs anyone).
    'strip', v_mark,
    -- 20270102110000: where it goes instead of the chat asked for (null = there), and the area of its rule
    'chat', v_to_chat,
    'area', v_area
  );
exception when others then
  return jsonb_build_object('on', false, 'send', true);
end;
$function$;

revoke all on function public.team_post_plan(text, text, uuid[], uuid[], boolean, boolean, boolean, boolean, boolean, text[], text[]) from public, anon, authenticated;
revoke all on function public.team_post_buttons_ok(text, text[]) from public, anon, authenticated;
revoke all on function public.team_post_fixed_chats() from public, anon, authenticated;
grant execute on function public.team_post_plan(text, text, uuid[], uuid[], boolean, boolean, boolean, boolean, boolean, text[], text[]) to service_role;
grant execute on function public.team_post_buttons_ok(text, text[]) to service_role;
grant execute on function public.team_post_fixed_chats() to service_role;

-- ── 7. The rules ───────────────────────────────────────────────────────────────
-- Added by hand on live on 2027-01-01 (row 75): here too, so the repo says the same.
insert into public.team_post_rules (position, pattern, level, label, urgent, active, note)
select 58, '^👀 FOR YOUR EYES · ', 'fyi', 'papers read for the team only', false, true,
       'proofPost.ts: a late read, or a rejected or blocked person. Nothing acts on it by itself, so no sound. Added 2027-01-01'
 where not exists (select 1 from public.team_post_rules t where t.pattern = '^👀 FOR YOUR EYES · ');

-- The rules there are: only their area. "Facebook not confirmed" (button mv) and "Facebook connected" (button ta) belong to the
-- pipeline, but those buttons do not work in that group, so they have none and stay. '^🚨 ' is many kinds: see below.
update public.team_post_rules t set area = v.area
  from (values
    ('money_in', '^🛑 (Payment to check|Limit did not grow) · '),
    ('money_in', '^⏳ Auto-pay waiting: '),
    ('money_in', '^✅ Auto-pay self-test passed'),
    ('reply', '^🚨 Cash-out check-in'),
    ('reply', '^🆘 '),
    ('reply', '^📵 Quiet, and our automatic '),
    ('calls', '^(🟢|🟡) .+ (just joined the call|is in the waiting room|is in the call now)'),
    ('calls', '^✅ .+ confirmed they''ll attend their call'),
    ('alarms', '^🔴 \['),
    ('reports', '^🔎 Onboarding friction'),
    ('decisions', 'Your yes or no now'),
    ('decisions', '^👀 .+ asked for \$.+ and waits for you'),
    ('decisions', '^👀 .+ sent the info we asked for\. Nobody has reviewed it yet'),
    ('decisions', '^👀 .+''s papers need a look'),
    ('decisions', '^🤔 Is this them\? '),
    ('decisions', '^🎰 May be betting, please look'),
    ('decisions', '^👀 A file to look at: '),
    ('decisions', '^🪪 (Didit KYC|ID check) — ❌ Declined'),
    ('decisions', '^📞 (Did .+ show up\?|.+''s call is starting — tap below)'),
    ('decisions', '^\S+ AI read (of|—) .+ · your decision'),
    ('decisions', '^🟢 AI read of '),
    ('decisions', '^🔔 (A loan request waits|[0-9]+ loan requests wait) for you'),
    ('decisions', '^↩️ Open again'),
    ('decisions', '^👉 YOUR DECISION · '),
    ('decisions', '^(✅ APPROVED BY ITSELF|🚫 TURNED DOWN BY ITSELF|↩️ SENT BACK TO THEM) · '),
    ('decisions', '^📄 Paper read: '),
    ('decisions', '^👀 FOR YOUR EYES · '),
    ('decisions', '^📄 Proof of income from (?!.*, read now \(our first read did not work\)$)'),
    ('pipeline', '^✍️ Finish-your-pre-screening reminder'),
    ('pipeline', '^📅 Book-your-call reminder'),
    ('pipeline', '^📎 Stopped before the end of sign-up'),
    ('pipeline', '^🪪 (Didit KYC|ID check) — ⚠️ (Not Started|In Progress)'),
    ('pipeline', '^🔕 Reminders didn''t turn on — '),
    ('pipeline', '^📎 Proof sent by '),
    ('pipeline', '^📎 New sign-ups who sent no papers:$'),
    ('pipeline', '^🪪 (Didit KYC|ID check) — ✅ Approved'),
    ('pipeline', '^🏠 Same home check: '),
    ('pipeline', '^⏱️ Matched by timing: '),
    ('pipeline', '^🤝 Matched by name: '),
    ('pipeline', '^✅ .+''s info is OK'),
    ('pipeline', '^🔓 .+''s password worked'),
    ('pipeline', '^💬 .+ connected WhatsApp: '),
    ('pipeline', '^📝 Loan request started, not sent'),
    ('pipeline', '^🧾 Statement uploaded '),
    ('pipeline', '^⏰ Quiet for [0-9]+ days'),
    ('loans_due', '^✅ .+ repaid .*· ([0-9]+ loans? left, |no loans left on the list)'),
    ('money_out', '^💰 .+ was funded '),
    ('money_out', '^💬 Cash-out check-in'),
    ('money_out', '^🔕 Cash-out check-in: no reply')
  ) as v(area, pattern)
 where t.pattern = v.pattern and coalesce(t.chat_key, '') not like 'discord%' and t.area is null;

-- New rows: one for each kind that had none, with the level it had (normal), or, for 🚨 and the vault, the level, sound and mark
-- of the rule that took it until now. Positions: 9 and 12 stand before those rules; 100 and up stand behind every rule about loudness.
insert into public.team_post_rules (position, pattern, level, label, urgent, active, area, chat_key, note)
select r.position, r.pattern, r.level, r.label, r.urgent, true, r.area, r.chat_key, r.note
  from (values
    (9, '^🚨 Possible fraud: ', 'normal', 'possible fraud', true, 'decisions', null::text, 'incomeDocs.ts'),
    (9, '^🚨 SAME PERSON\? ', 'normal', 'loan requests', true, 'decisions', null::text, 'fundingLinks.ts, on top of a request card'),
    (9, '^🚨 (Funded .+, although they share details with:|.+ funded it, but it was NOT recorded for them)', 'normal', 'funded against a warning', true, 'money_out', null::text, 'admin-fund-loan'),
    (9, '^🚨 Auto-pay ', 'normal', 'auto-pay trouble', true, 'money_in', null::text, 'autoRepayRun.ts'),
    (9, '^🚨 .+ repaid \$[0-9.,]+\.$', 'normal', 'watched people who repaid', true, 'money_in', null::text, 'public.notify_repay_watch'),
    (9, '^🚨 (DeepSeek credit has run out|Database almost full|[0-9]+ Moodeng accounts share wallet|[0-9]+ loan requests were due to be removed at once)', 'normal', 'system alarms', true, 'alarms', null::text, 'deepseekCredit.ts, dbSizeAlarm.ts, private.check_phone_signups, proofGuard.ts'),
    (12, '^🔴 \[vault\]', 'act', 'critical security alerts', true, 'money_out', null::text, 'securityAlerts.ts: the vault and its cover'),
    (100, '^⚠️? .+''s Zoom is disconnected in Cal\.com', 'normal', 'system alarms', true, 'alarms', 'team_group_chat_id', 'callBooking.ts. Only in the group it is sent to: its copy on Discord stays without sound at night'),
    (110, '^🎥 Pre-screening: ', 'normal', 'pre-screening cards', false, 'decisions', null::text, 'preScreenCard.ts'),
    (110, '^(🎥 Video answers|🎬 Paper questions): ', 'normal', 'video answers about papers', false, 'decisions', null::text, 'videoAnswers.ts'),
    (110, '^(📄 Proof of income (from .+, read now|sent on Messenger .*— result|result$)|🚫 No new loans, automatically)', 'normal', 'paper results', false, 'decisions', null::text, 'incomeDocs.ts, the older texts'),
    (110, '^💬 (.+ answered the AI''s questions|Still open, so the app asked them: )', 'normal', 'answers to read', false, 'decisions', null::text, 'incomeDocs.ts, proofRequests.ts'),
    (110, '^⚠️? The AI couldn''t read .+''s proof', 'normal', 'papers to read by hand', false, 'decisions', null::text, 'proofRequests.ts'),
    (110, '^📄 Our move: our AI could not read', 'normal', 'papers to read by hand', false, 'decisions', null::text, 'paperRetry.ts'),
    (110, '^📎 Proof link of .+: (nobody looked at|our AI could not read it)', 'normal', 'papers to read by hand', false, 'decisions', null::text, 'lateLinkFiles.ts, lateLinkReads.ts'),
    (110, '^🔒 .+: (a locked PDF|[0-9]+ locked PDFs) nobody has opened', 'normal', 'papers to read by hand', false, 'decisions', null::text, 'lockedPdfEnd.ts'),
    (110, '^(🎰 (GAMBLING FOUND|Some betting found|Late betting check|BETTING on a photo from Messenger)|⚪ Betting not checked): ', 'normal', 'betting to look at', false, 'decisions', null::text, 'proofBets.ts, receiptBets.ts, statementPhotoRecheck.ts'),
    (110, '^(🎰 .+ told us about the betting \(|(🎰|💬) .+ (answered .+\. (Now they have to show it|Still waiting for the papers you asked for)|has not said everything))', 'normal', 'answers to read', false, 'decisions', null::text, 'betExplain.ts, bettingGoal.ts'),
    (110, '^(📄|📎) .+: our check of .+ got no answer before\. It has now:', 'normal', 'late checks that found something', false, 'decisions', null::text, 'lateLooks.ts, lateCopies.ts'),
    (110, '^📥 .+ sent something\. Please check', 'normal', 'papers to read by hand', false, 'decisions', null::text, 'proofGuard.ts'),
    (110, '^🪪 .+: name on their proof of income reads ', 'normal', 'names that do not match', false, 'decisions', null::text, 'incomeDocs.ts'),
    (110, '^👥 Second account(:|\?) ', 'normal', 'second accounts', false, 'decisions', null::text, 'linkedHold.ts'),
    (110, '^⚠️? New account .+ is linked to .*bad account', 'normal', 'links to bad accounts', false, 'decisions', null::text, 'linkedAccounts.ts'),
    (110, '^(⏸️? On hold: |🤖 Auto-rejected .+ — same |🚫 Blocked automatically: |👀 Linked accounts \(observe only)', 'normal', 'linked accounts stopped', false, 'decisions', null::text, 'linkedHold.ts, linkedAccounts.ts: the way back (/reopen, /unghost) is typed in this group'),
    (110, '^(🚫 AUTO-REJECTED \(Facebook profile\)|👀 Facebook profile check)', 'normal', 'Facebook profiles turned down', false, 'decisions', null::text, 'facebookProfileCheck.ts'),
    (110, '^🪪 (Out of KYC tries — |(Didit KYC|ID check) — (👀 IN MANUAL REVIEW|🚫 Duplicate))', 'normal', 'ID checks to look at', false, 'decisions', null::text, 'diditNotifications.ts, create-didit-session'),
    (110, '^(📞 (New|Referred) borrower booked their |🤝 New borrower wants to connect)', 'normal', 'call cards', false, 'decisions', null::text, 'loanAccess.ts: its buttons decide'),
    (110, '^🤖 ❌ No-show: ', 'normal', 'missed calls', false, 'decisions', null::text, 'videoCallOutcome.ts: "They came after all"'),
    (110, '^☀️? Onboarding check-in', 'normal', 'morning check-ins', false, 'decisions', null::text, 'gateDigest.ts: its commands work in this group only'),
    (110, '^(🚀 New Loan Request|⏸️? (PARKED: |On hold( until|,| \()|WAITING FOR YOU)|🚧 OVER THEIR CAP: |⚠️? OVER THEIR SOFT CAP: |⚠️? Couldn’t check for other accounts|🧪 Tier 1|✅ On the board since )', 'normal', 'loan requests', false, 'decisions', null::text, 'loan-request-telegram-notification'),
    (110, '^🛡️? FINAL risk check before funding', 'normal', 'risk checks of a request', false, 'decisions', null::text, 'riskVerdict.ts, under the request'),
    (110, '^(🕒 Why now|🩺 (Someone is sick|Their reason mentions illness)|🤖 Would auto-approve|Request \S+, \$|🔎 Papers read by Claude)', 'normal', 'notes on a request', false, 'decisions', null::text, 'repeatAutoEligibleLoad.ts, sickReason.ts, handRead.ts'),
    (110, '^⚠️? Asked us to close their account', 'normal', 'people who want to leave', false, 'decisions', null::text, 'posted by hand so far'),
    (110, '^🎬 New creator application', 'normal', 'creator applications', false, 'decisions', null::text, 'creatorApplications.ts'),
    (110, '^🙋 .+ says a friend is missing from their total', 'normal', 'friends to check', false, 'decisions', null::text, 'referral-payout-telegram-notification'),
    (110, '^⏰ (Still waiting|Pre-screenings still waiting) for ✅ / ❌', 'normal', 'pre-screenings that still wait', false, 'decisions', null::text, 'preScreeningAsk.ts'),
    (110, '^(✅ Auto good fit|❌ Auto( not a fit|-declined)|🤖 (Not a fit, automatically|Round [0-9]+|.+ the AI asked them on Messenger)|🚩 [0-9]+/100|💬 .+ replied on Messenger:|📷 .+ sent photo\(s\) on Messenger|📤 Sent on Messenger by |🔔 No reply after |👤 .+ your call|🟢 .+: everything is in and checked|🗣️? Income interview|🔒 (Their PDF is still locked|What they sent didn))', 'normal', 'notes under a pre-screening card', false, 'decisions', null::text, 'preScreeningAsk.ts, preScreeningDecision.ts, cleanLoan.ts, intakeInterviewServer.ts, lockedPdfAsk.ts'),
    (115, '^(🙋 .+ needs .*more days|📞 .+ wants a call|👍 .+ will pay on time)', 'normal', 'answers to a repay reminder', false, null, null::text, 'reminderAnswers.ts. Belongs to loans_due, but its "Done" button (ra) works in Approvals & Risk and Repayments & Ops only'),
    (115, '^💸 .+ earned a referral reward', 'normal', 'referral rewards to pay', false, null, null::text, 'referralPayouts.ts. Belongs to money_out, but its buttons (rp) do not work there'),
    (115, '^👯 Second account — ', 'normal', 'second accounts', false, null, null::text, 'messengerStuckAlert.ts. Belongs to pipeline, but its buttons (mv, ta) do not work there'),
    (120, '^🚦 The queue', 'normal', 'queue posts', false, 'pipeline', null::text, 'queuePost.ts'),
    (120, '^🌙 Pre-screening — last 24 hours', 'normal', 'nightly pre-screening posts', false, 'pipeline', null::text, 'preScreenDaily.ts'),
    (120, '^🆕 New applicants, ', 'normal', 'new applicants posts', false, 'pipeline', null::text, 'newApplicants.ts'),
    (120, '^(🧭 Who got stuck|🧩 )', 'normal', 'lists of stuck people', false, 'pipeline', null::text, 'stuckPeople.ts, stuckChats.ts'),
    (120, '^(✅ Pre-screened person signed up|ℹ️? An existing account did the pre-screening): ', 'normal', 'pre-screened people who signed up', false, 'pipeline', null::text, 'preScreening.ts'),
    (120, '^📞 @\S+: .+ for a call\.', 'normal', 'notes by hand', false, 'pipeline', null::text, 'posted by hand through the database'),
    (120, '^(⏸️? Paused: |👋 Back again|📞 Most papers are in)', 'normal', 'lists of quiet people', false, 'pipeline', null::text, 'quietCheck.ts'),
    (120, '^(🟢|🟡|🔴) AI read (of|—) ', 'normal', 'AI reads, not a decision', false, 'decisions', null::text, 'proofRequests.ts. With "· your decision" (its own rule above): a second look edits the one into the other'),
    (120, '^\S+ Proof link of .+: our AI has read it now', 'normal', 'AI reads, not a decision', false, 'decisions', null::text, 'lateLinkReads.ts'),
    (120, '^✅ .+: proof of income approved automatically', 'normal', 'papers decided by a rule', false, 'pipeline', null::text, 'yesAgain.ts'),
    (121, '^📧 (.+ emailed |An email with )', 'normal', 'papers sent by email', false, 'pipeline', null::text, 'emailPapers.ts, proofRequests.ts'),
    (120, '^🔒 .+ sent a password in the chat', 'normal', 'passwords that did not work', false, 'pipeline', null::text, 'lockedPdfChat.ts'),
    (120, '^(✍️? .+ signed the promise|✅ Last check: )', 'normal', 'papers marked OK', false, 'pipeline', null::text, 'proofGuard.ts'),
    (120, '^(⏳ (.+ has NOT sent their info|LAST REMINDER: )|🗑️? Removed .+ request: they never sent|📎 (.+ was funded .+ but still has NOT sent|Our system asked ))', 'normal', 'papers that did not come', false, 'pipeline', null::text, 'proofGuard.ts'),
    (120, '^(🚫 .+ request.* was not sent to lenders and was removed|👀 Would be declined )', 'normal', 'requests removed by a rule', false, 'pipeline', null::text, 'requestDecline.ts'),
    (120, '^🎟️? Referral code .+ just used', 'normal', 'referral codes used', false, 'pipeline', null::text, 'loan-access'),
    (120, '^📎 New sign-ups who sent no papers: turned down', 'normal', 'turned down for no papers', false, 'pipeline', null::text, 'signupNoPapers.ts'),
    (120, '^⏰ "Remind me later"', 'normal', 'reminders sent', false, 'pipeline', null::text, 'intakeRemindLater.ts'),
    (120, '^(🚫 .+ tried to connect (Messenger|WhatsApp)|(🧪 )?(👥 .+ already has an account: |🙋 .+ tapped "This isn''t me"|🔀 .+ signed in to both accounts))', 'normal', 'accounts of the same person', false, 'pipeline', null::text, 'messengerOneAccount.ts, whatsappOneAccount.ts, duplicateAccount.ts'),
    (120, '^(▶️? Hold lifted|🏠 Same home: )', 'normal', 'same home checks', false, 'pipeline', null::text, 'linkedHold.ts'),
    (120, '^🐢 ', 'normal', 'people on small steps', false, 'pipeline', null::text, 'paceTeamAlert.ts'),
    (120, '^🏢 ', 'normal', 'agency news', false, 'pipeline', null::text, 'app_private.agency_team_line'),
    (130, '^📋 Call (in [0-9]+ min|starting now) — ', 'normal', 'calls about to start', false, 'calls', null::text, 'video-call-reminders'),
    (130, '^🛡️? Risk check before the call', 'normal', 'risk checks before a call', false, 'calls', null::text, 'riskVerdict.ts, under the call'),
    (130, '^⚠️? Couldn''t reach .+ for the ✅ — may not show', 'normal', 'people who may not show', false, 'calls', null::text, 'video-call-reminders'),
    (130, '^((✅|⚠️?) Call check — |📝 Call transcript in — )', 'normal', 'checks after a call', false, 'calls', null::text, 'callFormCheck.ts'),
    (130, '^📅 New Moodeng call booked', 'normal', 'calls booked', false, 'calls', null::text, 'callBooking.ts'),
    (130, '^🗓️? (Freed .+ slot |.+ cancelled their call)', 'normal', 'calls cancelled', false, 'calls', null::text, 'videoCallOutcome.ts, calcom-webhook'),
    (130, '^🔄 Call moved: ', 'normal', 'calls moved', false, 'calls', null::text, 'calcom-webhook'),
    (130, '^📅 (Call booked straight on Cal\.com|.+ booked (a second call )?straight on Cal\.com|.+ is rejected but booked a call straight)', 'normal', 'calls booked outside the app', false, 'calls', null::text, 'calcom-webhook/outside.ts'),
    (130, '^🤖 Auto-rejected — (missed|rescheduled) ', 'normal', 'turned down for missed calls', false, 'calls', null::text, 'callStrikes.ts'),
    (130, '^(📝|⏸️?) Booking bot · ', 'normal', 'notes for a call', false, 'calls', null::text, 'messengerBookingBot.ts'),
    (140, '^✅ (🇮🇩 )?Loan repaid', 'normal', 'loans repaid', false, 'money_in', null::text, 'loanNotifications.ts'),
    (140, '^🟡 .+ paid .+ \(partial\)$', 'normal', 'part payments', false, 'money_in', null::text, 'teamLoanFeed.ts'),
    (140, '^🤖 Next-loan read · ', 'normal', 'AI notes on a repayment', false, 'money_in', null::text, 'repayNextLoanRead.ts, under "Loan repaid"'),
    (140, '^💰 Money arrived in a borrower''s wallet', 'normal', 'money in a wallet', false, 'money_in', null::text, 'walletArrival.ts'),
    (140, '^(🤖 Auto-paid |✅ Auto-pay for |⚠️? Auto-pay failed for )', 'normal', 'auto-payments', false, 'money_in', null::text, 'autoRepayRun.ts'),
    (140, '^(🧭 (Money on the wrong network|Wrong-network money|.+ tapped "Get my money back")|🛠️? Instant Wallet contracts|⚠️? Wrong-network |✅ .+ is back on Base)', 'normal', 'money on the wrong network', false, 'money_in', null::text, 'wrongNetwork.ts'),
    (150, '^💸 New loan request', 'normal', 'requests on the board', false, 'money_out', null::text, 'lenderSuggestions.ts'),
    (150, '^💸 Cash-out: ', 'normal', 'cash-outs', false, 'money_out', null::text, 'cashoutAlert.ts'),
    (150, '^🎮 Cash-out check-in', 'normal', 'cash-out answers', false, 'money_out', null::text, 'cashoutCheckin.ts'),
    (150, '^(🛡️? Funded .+ although the risk check|🔓 Cap override: |⚠️? .+ was funded OVER their cap|⚠️? .+ chose to fund .+ WITHOUT the info)', 'normal', 'funded against a warning', false, 'money_out', null::text, 'admin-fund-loan, loanCap.ts, proofGuard.ts'),
    (150, '^((🎁|💸) Pay .+ USDC now — |🧾 .+ sent their .+ invoice — pay )', 'normal', 'partners to pay', false, 'money_out', null::text, 'referral-payout-telegram-notification'),
    (150, '^⛽ ', 'normal', 'low balances', false, 'money_out', null::text, 'selfGas.ts, openfort-gas-webhook'),
    (150, '^\S+ Fee discount', 'normal', 'fee discounts', false, 'money_out', null::text, 'feeDiscountHandler.ts, feeDiscountChain.ts'),
    (150, '^(🏦 Pay the vault|🤝 .+ said yes to the old loan plan|🟠 \[vault\])', 'normal', 'vault posts', false, 'money_out', null::text, 'idVaultBridge.ts, public.accept_old_loan_plan, securityAlerts.ts'),
    (150, '^💸 Bills due this week', 'normal', 'lists of bills', false, 'money_out', null::text, 'billsDigest.ts'),
    (160, '^💰 Loans due · ', 'normal', 'loans due lists', false, 'loans_due', null::text, 'teamLoansDue.ts'),
    (160, '^(📞 [0-9]+ calls? not made today|☎️? Wrong number: |📞 Call today — )', 'normal', 'calls to make', false, 'loans_due', null::text, 'public.call_queue_nudge, public.call_queue_mark, reminderAnswers.ts'),
    (160, '^(📅 Due today|⚠️? Overdue) \(', 'normal', 'loans due lists', false, 'loans_due', null::text, 'loanDueTeamFeed.ts'),
    (160, '^(📨 Messenger repay reminders to send by hand|🌙 Night-shift Messenger reminders|💜 Send on Viber by hand)', 'normal', 'reminders to send by hand', false, 'loans_due', null::text, 'private.messenger_reminder_watchdog, messenger_reminder_night_check, viber_watchdog'),
    (160, '^📅 (.+ moved the due date: |.+ extended .+ · fee |Loan extended$)', 'normal', 'due dates moved', false, 'loans_due', null::text, 'dueMove.ts, paidExtension.ts, admin-loan-notify'),
    (160, '^(🔔 Nudge sent|💚 Connect sent)$', 'normal', 'reminders sent', false, 'loans_due', null::text, 'admin-loan-notify'),
    (170, '^💬 (New Messenger chat from |.+ on Messenger:?$)', 'normal', 'messages from borrowers', false, 'reply', null::text, 'messengerSupport.ts'),
    (170, '^🎵 ', 'normal', 'messages from borrowers', false, 'reply', null::text, 'tiktokSupport.ts'),
    (170, '^💬 (Website chat|Viber) from ', 'normal', 'messages from borrowers', false, 'reply', null::text, 'ticketDoor.ts, public.viber_relay_inbound'),
    (120, '^📧 Email to support@ from ', 'normal', 'messages from borrowers', false, 'reply', null::text, 'ticketDoor.ts'),
    (170, '^(💬 Messenger message from .+ couldn''t (reach|be saved)|⚠️? A Discord reply to )', 'normal', 'messages that did not arrive', false, 'reply', null::text, 'messengerSupport.ts'),
    (170, '^⚠️? .+ May be gaming the limit', 'normal', 'questions about a new loan', false, 'reply', null::text, 'messengerLoanTiming.ts'),
    (170, '^🙋 .+ says they are not interested anymore', 'normal', 'people to win back', false, 'reply', null::text, 'stillInterested.ts'),
    (170, '^🩺 Check-in: ', 'normal', 'people to write to', false, 'reply', null::text, 'repayCheckInText.ts'),
    (180, '^📈 FX today', 'normal', 'daily reports', false, 'reports', null::text, 'fx-daily'),
    (180, '^(🟠|🟡|ℹ️?) \[', 'normal', 'security alerts', false, 'alarms', null::text, 'securityAlerts.ts'),
    (180, '^🛡️? KYC cross-check: ', 'normal', 'daily reports', false, 'reports', null::text, 'kyc-cross-check'),
    (180, '^(⚠️? Database is |✅ Database answering again|⚠️? The app''s server did not answer|⚠️? Moodeng sign-ups are busy|📱 First phone|📵 SMS codes|📨 Messenger reminder relay)', 'normal', 'system alarms', false, 'alarms', null::text, 'dbSizeAlarm.ts, private.check_auth_send_volume, check_phone_signups, sms_alert, public.messenger_relay_alert'),
    (180, '^💜 .+ turned on Viber', 'normal', 'people who turned on Viber', false, 'reports', null::text, 'public.set_my_viber_number'),
    (180, '^((📵|✅) (Gemini|The backup AI)|🤖⚠️? (Gemini|DeepSeek API) is failing|🔋 DeepSeek|Paid services$|📵 SendPulse plan)', 'normal', 'AI and paid services', false, 'alarms', null::text, 'geminiCredit.ts, geminiAlert.ts, deepseekAlert.ts, deepseekCredit.ts, serviceRules.ts, billingAlerts.ts'),
    (180, '^🔑 Auto-pay key runs out', 'normal', 'auto-pay keys that end', false, 'alarms', null::text, 'private.auto_repay_key_warn'),
    (180, '^(⚠️? 🇮🇩 USD/IDR not updated|🇮🇩 Rupiah moved)', 'normal', 'rupiah rate alarms', false, 'alarms', null::text, 'fxRates.ts'),
    (180, '^(🤖 .+: reached [0-9]+ borrowers?|📊 |🧠 )', 'normal', 'reports', false, 'reports', null::text, 'campaign-automations, signalReport.ts, aiBrainLearn.ts, uploadLessons.ts, preScreening.ts')
  ) as r(position, pattern, level, label, urgent, area, chat_key, note)
 where not exists (select 1 from public.team_post_rules t where t.pattern = r.pattern);

$mig$;

  v_at := clock_timestamp();
  update dry_kinds set off = public.team_post_plan(chat, line, '{}', '{}', cardinality(buttons) > 0, false, false, false, true, buttons),
                       on_all = public.team_post_plan(chat, line, '{}', '{}', cardinality(buttons) > 0, false, false, false, true, buttons, c_all);
  select value into v_was from public.telegram_bot_settings where key = 'team_post_plan';
  update public.telegram_bot_settings set value = jsonb_set(value::jsonb, '{night}', '{"from": 0, "to": 24}')::text where key = 'team_post_plan';
  select count(*) into v_loud from dry_kinds k
   where (k.id <> 'RO-22' and k.old_night - 'label' is distinct from public.team_post_plan(k.chat, k.line, p_count => false) - 'label' - 'chat' - 'area')
      or k.old_discord - 'label' is distinct from public.team_post_plan('discord:BOOKINGS', k.line, p_count => false) - 'label' - 'chat' - 'area';
  update public.telegram_bot_settings set value = v_was where key = 'team_post_plan';
  select jsonb_build_object(
    'rules', jsonb_build_object('before', (select count(*) from jsonb_object_keys(v_old)), 'after', (select count(*) from public.team_post_rules), 'new', (select count(*) from public.team_post_rules t where not v_old ? t.id::text)),
    'changed_but_area', (select count(*) from jsonb_each(v_old) b where not exists (select 1 from public.team_post_rules t where t.id::text = b.key and to_jsonb(t) - 'area' = b.value)),
    'with_area', (select count(*) from public.team_post_rules t where v_old ? t.id::text and t.area is not null),
    'groups', (select jsonb_object_agg(a, (select s.value from public.telegram_bot_settings s where s.key = 'area_' || a || '_chat_id')) from unnest(c_all) a),
    'areas', (select s.value::jsonb->'areas' from public.telegram_bot_settings s where s.key = 'team_post_plan'),
    'plan_on', (select s.value::jsonb->'on' from public.telegram_bot_settings s where s.key = 'team_post_plan'),
    'moves_while_off', (select count(*) from dry_kinds where off->>'chat' is not null),
    'other_level', (select count(*) from dry_kinds where id <> 'RO-22' and old->>'on' = 'true' and (old - 'label') is distinct from (off - 'label' - 'chat' - 'area')),
    'discord_or_night', v_loud,
    'wrong', (select coalesce(jsonb_agg(k.id || ': ' || coalesce(k.on_all->>'area', '-') || ' → ' || coalesce(k.on_all->>'chat', 'stays')), '[]') from dry_kinds k
               where k.on_all->>'area' is distinct from k.area
                  or k.on_all->>'chat' is distinct from (select nullif(s.value, k.chat) from public.telegram_bot_settings s where s.key = 'area_' || k.area || '_chat_id')),
    'functions', (select count(*) from pg_catalog.pg_proc where proname = 'team_post_plan'),
    'ms_a_post', round((extract(epoch from clock_timestamp() - v_at) * 1000 / (2 * (select count(*) from dry_kinds)))::numeric, 1),
    'kinds', (select jsonb_agg(x order by o) from (select min(n) as o, id || ' · ' || (on_all->>'label') || ' · ' || (on_all->>'level') || ' · ' || coalesce(on_all->>'area', '-') as x from dry_kinds group by 2) y)
  ) into v_out;
  raise exception 'DRYRUN %', v_out;
end;
$do$;
