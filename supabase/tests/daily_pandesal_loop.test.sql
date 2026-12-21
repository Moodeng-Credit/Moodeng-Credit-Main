-- Behaviour tests for 20261201190000_daily_pandesal_loop, on ONE throwaway database (PGlite) with every migration
-- applied in order (once; then the file again for "twice"). Never against production.
-- Runner: scratchpad early-spin/sql/run.mjs with early-spin/sql/fixture.sql in front of this file (made-up people:
-- 01 B, 03 C tier-rule borrowers, 02 L lender, 04 D overdue, 05 I Indonesia, 06 Q gate-closed case; t_loan /
-- t_repay make and repay a full-limit loan, due 30 days after funding). Every check prints "ok <name>" or
-- "FAIL <name>". "Off = unchanged" is proven separately (base scenario + schema dump, before / after).

create or replace function public.t_limits() returns text language sql as $$
  select string_agg(id::text || '=' || coalesce(cs::text, '-'), ',' order by id) from public.users $$;
create or replace function public.t_limit_rows() returns bigint language sql as $$
  select (select count(*) from public.limit_boost_spins) + (select count(*) from public.limit_claims)
       + (select count(*) from public.limit_sure_events) + (select count(*) from public.limit_spin_bonus_bank) $$;
create or replace function public.t_rw(p int, p_kind text) returns bigint language sql as $$
  select count(*) from public.pandesal_rewards where user_id = public.t_u(p) and kind = p_kind $$;
create or replace function public.t_rw_sum(p int) returns numeric language sql as $$
  select coalesce(sum(amount), 0) / 1000000 from public.pandesal_rewards
  where user_id = public.t_u(p) and kind in ('daily_spin', 'come_back', 'waited_out') $$;
create or replace function public.t_spin(p int, p_at timestamptz, p_roll numeric default 0.5) returns jsonb language sql as $$
  select app_private.daily_spin_at(public.t_u(p), p_at, p_roll) $$;
create or replace function public.t_today(p int, p_at timestamptz) returns jsonb language sql as $$
  select app_private.today_at(public.t_u(p), p_at) $$;
-- a finished fiesta game for person p on Manila day d (what play_days_week counts)
create or replace function public.t_play(p int, d date) returns void language sql as $$
  insert into public.game_plays (user_id, game, play_day, started_at, seed, duration_s, rivals, status, finished_at)
  values (public.t_u(p), 'bamboo', d, (d + time '09:00') at time zone 'Asia/Manila', 1, 10, '[]', 'done', (d + time '09:01') at time zone 'Asia/Manila') $$;
create temp table t_snap as select public.t_limits() as limits, public.t_limit_rows() as rows;

-- ── A. pandesal_spend off (the default): nothing at all ────────────────────────────────────────────────
select public.t_check('A1 off: today says on=false', public.t_today(1, '2026-12-10 10:00+08') = '{"ok": true, "on": false}');
select public.t_check('A2 off: spin refused', public.t_spin(1, '2026-12-10 10:00+08')->>'reason' = 'off');
select public.t_check('A3 off: no row written anywhere', (select count(*) from public.daily_spins) = 0
  and (select count(*) from public.pandesal_wallets) = 0 and (select count(*) from public.pandesal_rewards) = 0
  and (select count(*) from public.daily_missions) = 0);
select public.t_check('A4 off: mission use refused', app_private.daily_mission_use_at(public.t_u(1), '2026-12-10 10:00+08', 0.1)->>'reason' = 'off');
select public.t_as(public.t_u(1));
select public.t_check('A5 off: the public read says off', public.today_state() = '{"ok": true, "on": false}');
select public.t_as(null);

-- ── switch on; gate CLOSED first (G) ───────────────────────────────────────────────────────────────────
update public.telegram_bot_settings set value = 'on' where key = 'pandesal_spend';
select public.t_check('G0 the gate is closed', not app_private.ladder_live());
-- Q: a quick repayment (day 3) while the gate is closed
select public.t_loan(60, 6, '2026-12-09 10:00+08');
select public.t_repay(60, '2026-12-12 12:00+08');
select public.t_check('G1 gate closed: no extra spin', (public.t_today(6, '2026-12-12 13:00+08')->'spin'->>'extra')::boolean = false);
select public.t_check('G2 gate closed: no goal, no mission', public.t_today(6, '2026-12-12 13:00+08')->'goal' = 'null'::jsonb
  and public.t_today(6, '2026-12-12 13:00+08')->'mission' = 'null'::jsonb);
select public.t_check('G3 gate closed: the daily spin is still there (Pandesal only)', (public.t_spin(6, '2026-12-12 13:00+08')->>'ok')::boolean);
select public.t_check('G4 gate closed: a second spin refused', public.t_spin(6, '2026-12-12 13:05+08')->>'reason' = 'done');
select public.t_check('G5 gate closed: the growth step still answers not_deployed',
  app_private.apply_loan_progression_roll_at(public.t_l(60), 'early', 15, null, null, '2026-12-12 13:10+08', 0.5)->>'reason' = 'not_deployed');
select public.t_check('G6 gate closed: no limit moved, no limit row', public.t_limits() = (select limits from t_snap) and public.t_limit_rows() = (select rows from t_snap));

-- ── open the gate ──────────────────────────────────────────────────────────────────────────────────────
update public.ladder_deploy_state set functions_deployed_at = '2026-12-01 00:00+07', backfill_done_at = '2026-12-01 00:05+07';
select public.t_check('B0 B is on the tier rule', app_private.daily_tier_rule(public.t_u(1)));

-- ── B. repaid on day 2 (50 hours) -> the daily spin + ONE extra Pandesal spin, no limit change ──────────
select public.t_loan(1, 1, '2026-12-09 10:00+08');
select public.t_repay(1, '2026-12-11 12:00+08');
select public.t_check('B1 the growth step: too_early, nothing (unchanged)',
  (select r->>'status' = 'none' and r->>'reason' = 'too_early'
   from (select app_private.apply_loan_progression_roll_at(public.t_l(1), 'early', 15, null, null, '2026-12-11 12:01+08', 0.5) r) x));
select public.t_check('B2 today: two spins (daily + extra)', (select t->'spin'->>'left' = '2' and (t->'spin'->>'extra')::boolean
  from (select public.t_today(1, '2026-12-11 13:00+08') t) x));
select public.t_spin(1, '2026-12-11 13:00+08', 0.0) as b_spin_1;
select public.t_spin(1, '2026-12-11 13:01+08', 0.99) as b_spin_2;
select public.t_check('B3 two spins taken: one daily, one early on loan 1',
  (select count(*) from public.daily_spins where user_id = public.t_u(1) and kind = 'daily' and day = '2026-12-11') = 1
  and (select count(*) from public.daily_spins where user_id = public.t_u(1) and kind = 'early' and loan_id = public.t_l(1)) = 1);
select public.t_check('B4 prizes from the table (roll 0 -> 2, roll .99 -> 10)',
  (select array_agg(prize order by created_at) from public.daily_spins where user_id = public.t_u(1)) = array[2, 10]);
select public.t_check('B5 a third spin refused (replay)', public.t_spin(1, '2026-12-11 13:02+08')->>'reason' = 'done');
select public.t_check('B6 credited as claimed rewards through the ledger',
  public.t_rw(1, 'daily_spin') = 2
  and (select bool_and(claimed_at is not null and ledger_id is not null) from public.pandesal_rewards where user_id = public.t_u(1) and kind = 'daily_spin')
  and (select sum(delta) from public.pandesal_ledger where user_id = public.t_u(1) and kind = 'claim' and note = 'daily_spin') = 12000000);
select public.t_check('B7 nothing waits to be claimed', not exists (select 1 from public.pandesal_rewards where user_id = public.t_u(1) and claimed_at is null));
select public.t_check('B8 no limit moved, no limit row', public.t_limits() = (select limits from t_snap) and public.t_limit_rows() = (select rows from t_snap));
create or replace function public.t_dup() returns boolean language plpgsql as $$
begin
  insert into public.daily_spins (user_id, day, kind, drawn, prize) values (public.t_u(1), '2026-12-11', 'daily', 2, 2);
  return false;
exception when unique_violation then
  return true;
end $$;
select public.t_check('B9 a second daily row for the same day is refused by the schema', public.t_dup());
-- next day: a new daily spin; the extra one is used
select public.t_check('B10 next day: one spin (daily)', public.t_today(1, '2026-12-12 09:00+08')->'spin'->>'left' = '1');
-- a quick repayment under 48 hours (C2: 30 h) gives no extra spin
select public.t_loan(31, 3, '2026-12-09 10:00+08');
select public.t_repay(31, '2026-12-10 16:00+08');
select public.t_check('B11 repaid after 30 hours: no extra spin (48-hour rule)', (public.t_today(3, '2026-12-10 17:00+08')->'spin'->>'extra')::boolean = false);
-- an unused extra spin lasts the repayment day and the next, then goes
update public.loans set funded_at = '2026-12-20 10:00+08', due_date = '2027-01-19 10:00+08' where id = public.t_l(31);
update public.loans set repaid_at = '2026-12-23 10:00+08' where id = public.t_l(31);
select public.t_check('B12 extra spin on the repayment day', (public.t_today(3, '2026-12-23 11:00+08')->'spin'->>'extra')::boolean);
select public.t_check('B13 and the next day', (public.t_today(3, '2026-12-24 11:00+08')->'spin'->>'extra')::boolean);
select public.t_check('B14 not the day after', (public.t_today(3, '2026-12-25 11:00+08')->'spin'->>'extra')::boolean = false);
-- a self-funded quick loan: no extra spin
select public.t_loan(32, 3, '2026-12-26 10:00+08');
update public.loans set lender_user_id = public.t_u(3) where id = public.t_l(32);
select public.t_repay(32, '2026-12-29 10:00+08');
select public.t_check('B15 self-funded: no extra spin', (public.t_today(3, '2026-12-29 11:00+08')->'spin'->>'extra')::boolean = false);
-- a refunded quick loan: no extra spin
update public.loans set lender_user_id = public.t_u(2), refunded_at = '2026-12-29 12:00+08' where id = public.t_l(32);
select public.t_check('B16 refunded: no extra spin', (public.t_today(3, '2026-12-29 13:00+08')->'spin'->>'extra')::boolean = false);
-- a small loan (under the limit): no extra spin
update public.loans set refunded_at = null, loan_amount = 5 where id = public.t_l(32);
select public.t_check('B17 under the full limit: no extra spin', (public.t_today(3, '2026-12-29 14:00+08')->'spin'->>'extra')::boolean = false);
update public.loans set refunded_at = '2026-12-29 12:00+08' where id = public.t_l(32);

-- ── C. repaid on day 8 (early, not quick) -> the existing limit spin, unchanged; no extra Pandesal spin ─
select public.t_loan(33, 3, '2027-01-01 10:00+08');
select public.t_repay(33, '2027-01-09 12:00+08');
select public.t_check('C1 day 8: no extra Pandesal spin', (public.t_today(3, '2027-01-09 13:00+08')->'spin'->>'extra')::boolean = false);
select app_private.apply_loan_progression_roll_at(public.t_l(33), 'early', 15, null, null, '2027-01-09 12:01+08', 0.0) as c_core;
select public.t_check('C2 the existing limit spin row (kind early) is written as before',
  (select count(*) from public.limit_boost_spins where loan_id = public.t_l(33) and kind = 'early') = 1);
select public.t_check('C3 no Pandesal spin row for that loan', not exists (select 1 from public.daily_spins where loan_id = public.t_l(33)));

-- ── D. second half on time -> the step, unchanged; and "wait it out" (B: quick loan 1, then this) ──────
select public.t_loan(2, 1, '2026-12-12 10:00+08');
select public.t_repay(2, '2026-12-30 12:00+08');
select public.t_check('D1 the growth step: full, applied (unchanged)',
  (select r->>'status' = 'applied' and r->>'kind' = 'full'
   from (select app_private.apply_loan_progression_roll_at(public.t_l(2), 'full', 15, null, null, '2026-12-30 12:01+08', 0.5) r) x));
select public.t_check('D2 no extra Pandesal spin for a second-half loan', (public.t_today(1, '2026-12-30 13:00+08')->'spin'->>'extra')::boolean = false);
select public.t_check('D3 waited it out: what fits today (25 of 50), claimed', public.t_rw(1, 'waited_out') = 1
  and (select amount from public.pandesal_rewards where user_id = public.t_u(1) and kind = 'waited_out') = 25000000
  and (select claimed_at is not null from public.pandesal_rewards where user_id = public.t_u(1) and kind = 'waited_out'));
select public.t_check('D4 the card shows the whole bonus', (public.t_today(1, '2026-12-30 14:00+08')->'waited_out'->>'amount')::int = 50);
select public.t_today(1, '2026-12-31 09:00+08') is not null as d5_look_1;
select public.t_today(1, '2027-01-02 09:00+08') is not null as d5_look_2;
select public.t_check('D5 the rest the next day, then never more', public.t_rw(1, 'waited_out') = 2
  and (select sum(amount) from public.pandesal_rewards where user_id = public.t_u(1) and kind = 'waited_out') = 50000000);
select public.t_check('D6 the wait-it-out day has no room left for more', (public.t_today(1, '2026-12-30 15:00+08')->'spin'->>'full')::boolean);
select public.t_check('D7 and a spin that day is "full", nothing written', public.t_spin(1, '2026-12-30 15:00+08')->>'reason' = 'full'
  and not exists (select 1 from public.daily_spins where user_id = public.t_u(1) and day = '2026-12-30'));
select public.t_check('D9 never past the day''s ceiling, the bonus day included',
  (select max(t) from (select app_private.pe_day(created_at) d, sum(amount) / 1000000 t from public.pandesal_rewards
                       where user_id = public.t_u(1) and kind in ('daily_spin', 'come_back', 'waited_out') group by 1) x) <= 25);
-- C (03) has no quick loan just before its second-half loan: no bonus
select public.t_loan(34, 3, '2027-01-12 10:00+08');
select public.t_repay(34, '2027-01-30 12:00+08');
select public.t_check('D8 a second-half loan after a day-8 loan: no wait-it-out bonus', public.t_rw(3, 'waited_out') = 0
  and public.t_today(3, '2027-01-30 13:00+08')->'waited_out' = 'null'::jsonb);

-- ── E. overdue: "Pay first", nothing earned ────────────────────────────────────────────────────────────
select public.t_loan(40, 4, '2026-11-01 10:00+08');
select public.t_check('E1 overdue flagged', (public.t_today(4, '2026-12-10 10:00+08')->>'overdue')::boolean);
select public.t_check('E2 spin refused', public.t_spin(4, '2026-12-10 10:00+08')->>'reason' = 'overdue');
insert into public.moodeng_feeds (user_id, day, streak) values (public.t_u(4), '2026-12-08', 1), (public.t_u(4), '2026-12-09', 2), (public.t_u(4), '2026-12-10', 3);
select public.t_check('E3 a 3-day run while overdue earns nothing', public.t_today(4, '2026-12-10 11:00+08') is not null
  and public.t_rw(4, 'come_back') = 0 and public.t_rw(4, 'daily_spin') = 0);
select public.t_check('E4 no goal while overdue', public.t_today(4, '2026-12-10 11:00+08')->'goal' = 'null'::jsonb);
-- repaid: the waiting run bonus is paid at the next look (same run)
select public.t_repay(40, '2026-12-10 12:00+08');
select public.t_today(4, '2026-12-10 13:00+08') is not null as e5_look_1;
select public.t_today(4, '2026-12-10 13:30+08') is not null as e5_look_2;
select public.t_check('E5 repaid: the day-3 bonus is paid once', public.t_rw(4, 'come_back') = 1);

-- ── F. Indonesia: unchanged ────────────────────────────────────────────────────────────────────────────
select public.t_check('F1 Indonesia: off', public.t_today(5, '2026-12-10 10:00+08') = '{"ok": true, "on": false}'
  and public.t_spin(5, '2026-12-10 10:00+08')->>'reason' = 'off');
select public.t_check('F2 Indonesia: nothing written', not exists (select 1 from public.pandesal_wallets where user_id = public.t_u(5))
  and not exists (select 1 from public.daily_spins where user_id = public.t_u(5)));

-- ── H. the come-back streak and the weekly mission (07, fresh) ─────────────────────────────────────────
select public.t_spin(7, (d::date + time '10:00') at time zone 'Asia/Manila', 0.0) from generate_series(date '2027-01-04', date '2027-01-06', interval '1 day') d;
select public.t_check('H1 day 3 of the run: come-back bonus 3', public.t_rw(7, 'come_back') = 1
  and (select amount from public.pandesal_rewards where user_id = public.t_u(7) and kind = 'come_back') = 3000000
  and (select ref from public.pandesal_rewards where user_id = public.t_u(7) and kind = 'come_back') = '2027-01-04:3');
select public.t_today(7, '2027-01-06 18:00+08') is not null as h2_look;
select public.t_check('H2 looking again: not twice', public.t_rw(7, 'come_back') = 1);
select public.t_check('H3 streak 3, next at 7 (+6)', (select t->'streak'->>'days' = '3' and t->'streak'->'next' = '{"at": 7, "amount": 6}'
  from (select public.t_today(7, '2027-01-06 18:00+08') t) x));
-- a feed counts as the day's action (no spin on Jan 7)
insert into public.moodeng_feeds (user_id, day, streak) values (public.t_u(7), '2027-01-07', 1);
-- the mission counts PLAY days (games switch on): spins and feeds alone do not finish it
update public.telegram_bot_settings set value = 'on' where key = 'games';
select public.t_spin(7, '2027-01-08 10:00+08', 0.0);
select public.t_check('H3b five days of spins and feeds are not five play days', not exists (select 1 from public.daily_missions where user_id = public.t_u(7))
  and public.t_today(7, '2027-01-08 10:30+08')->'mission'->>'days' = '0');
select public.t_play(7, d::date) from generate_series(date '2027-01-04', date '2027-01-08', interval '1 day') d;
select public.t_today(7, '2027-01-08 10:45+08') is not null as h4_look;
select public.t_check('H4 mission: 5 play days this week (Mon Jan 4 .. Fri Jan 8)',
  exists (select 1 from public.daily_missions where user_id = public.t_u(7) and week = '2027-01-04')
  and (public.t_today(7, '2027-01-08 11:00+08')->'mission'->>'ready')::boolean);
select public.t_check('H5 the mission card: 5 of 5', (select t->'mission'->>'days' = '5' and t->'mission'->>'need' = '5' and (t->'mission'->>'done')::boolean
  from (select public.t_today(7, '2027-01-08 11:00+08') t) x));
-- the lucky try keeps ALL its rules: no counted repayment in 30 days -> refused, the mission waits
select app_private.daily_mission_use_at(public.t_u(7), '2027-01-08 12:00+08', 0.0) as h_use;
select public.t_check('H6 lucky try refused by its own rules; the mission still waits; no limit moved',
  (app_private.daily_mission_use_at(public.t_u(7), '2027-01-08 12:00+08', 0.0)->>'ok')::boolean = false
  and (select used_at is null from public.daily_missions where user_id = public.t_u(7) and week = '2027-01-04')
  and (select cs from public.users where id = public.t_u(7)) = 15);
-- a missed day: the run starts again (Jan 9 none, Jan 10 spin -> 1)
select public.t_spin(7, '2027-01-10 10:00+08', 0.0);
select public.t_check('H7 missed a day: run back to 1', public.t_today(7, '2027-01-10 11:00+08')->'streak'->>'days' = '1');

-- C (03) repaid on time in its second half on Jan 30 (a counted repayment): five active days Feb 1-5 ->
-- the mission's lucky try is played through the lucky try's own function
select public.t_play(3, d::date) from generate_series(date '2027-02-01', date '2027-02-05', interval '1 day') d;
select public.t_spin(3, '2027-02-05 10:00+08', 0.0);
create temp table t_h8 as select app_private.daily_mission_use_at(public.t_u(3), '2027-02-05 12:00+08', 0.0) as r;
select r as h8_use from t_h8;
select public.t_check('H8 the mission''s lucky try is played (its result is the lucky try''s own view)',
  (select (r->>'ok')::boolean and r->'try' ? 'won' from t_h8)
  and exists (select 1 from public.game_lucky_tries where user_id = public.t_u(3))
  and (select used_at is not null from public.daily_missions where user_id = public.t_u(3) and week = '2027-02-01'));
select public.t_check('H9 used once: a second use finds nothing', app_private.daily_mission_use_at(public.t_u(3), '2027-02-05 18:00+08', 0.0)->>'reason' = 'none');
-- over the week boundary: five play days Mon Jan 11 .. Fri Jan 15, first looked at on Mon Jan 18
select public.t_play(6, d::date) from generate_series(date '2027-01-11', date '2027-01-15', interval '1 day') d;
select public.t_today(6, '2027-01-18 09:00+08') is not null as h10_look;
select public.t_check('H10 a week finished but first seen the next Monday still counts',
  exists (select 1 from public.daily_missions where user_id = public.t_u(6) and week = '2027-01-11')
  and (public.t_today(6, '2027-01-18 09:05+08')->'mission'->>'ready')::boolean);
update public.telegram_bot_settings set value = 'off' where key = 'games';
select public.t_check('H11 games off: no mission on the card', public.t_today(6, '2027-01-18 09:10+08')->'mission' = 'null'::jsonb);

-- ── I. the daily ceiling ───────────────────────────────────────────────────────────────────────────────
-- games on: their 10 is reserved; a ceiling of 12 leaves 2 for the spin
update public.telegram_bot_settings set value = 'on' where key = 'games';
update public.telegram_bot_settings set value = '{"daily": {"ceiling": 12}}' where key = 'pandesal_economy';
select public.t_check('I1 games reserved: a big draw is cut to the room (2)', (public.t_spin(8, '2027-01-04 10:00+08', 0.99)->>'prize')::int = 2);
update public.telegram_bot_settings set value = '{"daily": {"ceiling": 10}}' where key = 'pandesal_economy';
select public.t_check('I2 no room: "full", the day''s spin is not used', public.t_spin(8, '2027-01-05 10:00+08', 0.5)->>'reason' = 'full'
  and (public.t_today(8, '2027-01-05 10:00+08')->'spin'->>'full')::boolean
  and not exists (select 1 from public.daily_spins where user_id = public.t_u(8) and day = '2027-01-05'));
-- worst ordinary day with the defaults: spin + come-back + games + feed never pass 25
update public.telegram_bot_settings set value = '{"daily": {"prizes": [[100, 1]], "streak": {"2": 200}}}' where key = 'pandesal_economy';
select public.t_spin(9, '2027-01-04 10:00+08', 0.5);
select public.t_spin(9, '2027-01-05 10:00+08', 0.5);
select public.t_check('I3 a 100 prize and a 200 bonus are cut to the room: the day stays at 25 with games',
  (select coalesce(sum(amount), 0) / 1000000 from public.pandesal_rewards where user_id = public.t_u(9) and app_private.pe_day(created_at) = '2027-01-05') + 10 <= 25
  and (select coalesce(sum(amount), 0) / 1000000 from public.pandesal_rewards where user_id = public.t_u(9) and app_private.pe_day(created_at) = '2027-01-04') + 10 <= 25);
-- unreadable settings fall back to the defaults
update public.telegram_bot_settings set value = '{"daily": {"prizes": "x", "ceiling": "lots"}}' where key = 'pandesal_economy';
select public.t_check('I4 unreadable settings -> defaults', app_private.daily_prizes() = app_private.daily_defaults()->'prizes'
  and (public.t_today(1, '2027-02-01 10:00+08')->>'ceiling')::int = 25);
update public.telegram_bot_settings set value = '{"daily": {"on": false}}' where key = 'pandesal_economy';
select public.t_check('I5 kill switch in the JSON', public.t_today(1, '2027-02-01 10:00+08') = '{"ok": true, "on": false}');
update public.telegram_bot_settings set value = '{}' where key = 'pandesal_economy';
update public.telegram_bot_settings set value = 'off' where key = 'games';

-- ── J. the next goal ───────────────────────────────────────────────────────────────────────────────────
select public.t_loan(3, 1, '2027-02-01 10:00+08');
select public.t_today(1, '2027-02-02 10:00+08')->'goal' as j_goal;
select public.t_check('J1 open loan: its second-half window in Manila dates', (select g->>'kind' = 'loan' and (g->>'from')::date between '2027-02-14' and '2027-02-17'
  and g->>'due' = '2027-03-03' and (g->>'now')::boolean = false
  from (select public.t_today(1, '2027-02-02 10:00+08')->'goal' g) x));
select public.t_check('J2 inside the window: now', (public.t_today(1, '2027-02-20 10:00+08')->'goal'->>'now')::boolean);
select public.t_repay(3, '2027-02-20 11:00+08');
select public.t_check('J3 no open loan: next', public.t_today(1, '2027-02-20 12:00+08')->'goal'->>'kind' = 'next');
-- a loan under the full limit never grows: no "sure +$1"
select public.t_loan(4, 1, '2027-02-21 10:00+08');
update public.loans set loan_amount = 10 where id = public.t_l(4);
select public.t_check('J4 a loan under the limit: no goal', public.t_today(1, '2027-02-22 10:00+08')->'goal' = 'null'::jsonb);
select public.t_repay(4, '2027-02-23 10:00+08');


-- ── K. the limit never moved because of this file ──────────────────────────────────────────────────────
select public.t_check('K1 every limit as the growth step left it (only D1 and C2 raised or spun)',
  (select cs from public.users where id = public.t_u(4)) = 15 and (select cs from public.users where id = public.t_u(7)) = 15
  and (select cs from public.users where id = public.t_u(8)) = 15 and (select cs from public.users where id = public.t_u(9)) = 15
  and (select cs from public.users where id = public.t_u(6)) = 15);
create or replace function public.t_signed_out() returns boolean language plpgsql as $$
begin
  perform public.t_as(null);
  perform public.daily_spin();
  return false;
exception when others then
  return sqlstate = '28000';
end $$;
select public.t_check('K2 signed out: refused', public.t_signed_out());
select public.t_check('K3 grants: borrowers can call the three public functions and nothing in app_private',
  has_function_privilege('authenticated', 'public.today_state()', 'execute')
  and has_function_privilege('authenticated', 'public.daily_spin()', 'execute')
  and not has_function_privilege('anon', 'public.daily_spin()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.daily_spin_at(uuid, timestamptz, numeric)', 'execute'));

-- ── N. not in good standing (pending): nothing to do, nothing earned ──────────────────────────────────
update public.users set loan_access_status = 'pending' where id = public.t_u(9);
select public.t_check('N1 pending: the card is told not_now', (public.t_today(9, '2027-03-01 10:00+08')->>'not_now')::boolean);
select public.t_check('N2 pending: spin refused, nothing written', public.t_spin(9, '2027-03-01 10:00+08')->>'reason' = 'not_now'
  and not exists (select 1 from public.daily_spins where user_id = public.t_u(9) and day = '2027-03-01'));
update public.users set loan_access_status = 'approved' where id = public.t_u(9);
