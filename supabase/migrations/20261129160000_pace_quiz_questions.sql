-- Pace engine, part 2 (George, 2026-11-29; docs/INCOME_INTAKE_AND_LADDER_SPEC_2026-11-29.md section 6f).
-- APPLY ORDER: after 20261129150000_pace_engine.sql (pace_quiz_questions, pace_state). Safe to run more than once.
--
-- 1. The money quiz's real questions: the three PLACEHOLDER rows go, twelve real ones come in (4 about paying on
--    time and the due date, 4 about sending USDC on the Base network only, 4 about simple budgeting). Plain
--    8th-grade English, three options, one clearly right, the right one spread over the three positions.
--    `correct` = position of the right option, counted from 0 (never sent to the app). All twelve are English
--    (pace_quiz_questions.lang = 'en'). pace_quiz_start() serves the caller's language and falls back to
--    English, so Filipino speakers get these until Filipino rows exist.
--    TODO (a native Filipino speaker): write the twelve questions in Filipino and insert them with
--    lang = 'fil' (same three topics, three options, the right one spread over the positions). None are
--    invented here on purpose.
-- 2. pace_state.told_at: when the team was told (Telegram, once) that this borrower first reached pace
--    level 2. Written by loan-access action=book_nudge (hourly cron, _shared/paceTeamAlert.ts) only after
--    the message went out. No new cron, no new function.
--
-- ROLLBACK: the questions can be switched off (update public.pace_quiz_questions set active = false); the
-- column can stay.
-- Tests: supabase/tests/pace_quiz_questions.test.sql.

delete from public.pace_quiz_questions where placeholder;

insert into public.pace_quiz_questions (question, options, correct, active, placeholder, lang)
select q.question, q.options, q.correct, true, false, 'en'
from (values
  -- paying on time and the due date
  ('Where can you see the due date of your loan?',
   '["In your Moodeng app", "Nowhere, you have to guess", "Only on the lender''s phone"]'::jsonb, 0),
  ('When should you pay back your loan?',
   '["Any time after the due date", "On or before the due date", "Only when someone reminds you"]'::jsonb, 1),
  ('Your loan is due next Friday. What is a good plan?',
   '["Wait until Saturday to start", "Spend the money and hope for the best", "Mark the day and pay on or before Friday"]'::jsonb, 2),
  ('Why does paying on time help you?',
   '["It builds trust, so you can borrow again", "It does not help at all", "It makes your loan longer"]'::jsonb, 0),
  -- USDC on the Base network only
  ('Which network do you use to send USDC to Moodeng?',
   '["Any network you like", "Base only", "The cheapest one you can find"]'::jsonb, 1),
  ('In GCrypto, which choice is USDC on the Base network?',
   '["USDT", "USDC on Ethereum", "USDCBASE"]'::jsonb, 2),
  ('What can happen if you send USDC on a network that is not Base?',
   '["The money can be lost", "It arrives a little later", "Nothing, it always arrives"]'::jsonb, 0),
  ('Before you press Send, what should you check?',
   '["The color of the button", "That the network says Base", "The time of day"]'::jsonb, 1),
  -- simple budgeting
  ('Payday is here. What is a smart first step?',
   '["Spend it all this weekend", "Lend it all to a friend", "Set aside the money for your due date"]'::jsonb, 2),
  ('How much should you borrow?',
   '["Only what you can pay back on time", "As much as you can get", "Enough to pay your other loans"]'::jsonb, 0),
  ('What is a budget?',
   '["A kind of loan", "A plan for how you spend and save your money", "A bank account"]'::jsonb, 1),
  ('You want something you do not need before your due date. What is best?',
   '["Buy it now and pay your loan late", "Borrow more money to buy it", "Wait until your loan is paid"]'::jsonb, 2)
) q(question, options, correct)
where not exists (select 1 from public.pace_quiz_questions x where x.question = q.question);
-- (Rows from a run before the language column existed are English too: the column's default.)

alter table public.pace_state add column if not exists told_at timestamptz;
create index if not exists pace_state_level2_untold_idx on public.pace_state (first_level2_at)
  where first_level2_at is not null and told_at is null;

notify pgrst, 'reload schema';
