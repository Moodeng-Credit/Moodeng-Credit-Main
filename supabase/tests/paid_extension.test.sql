-- Tests for 20261221220000_paid_extension.sql ("Paid extension": a paid week or the paid month). Run with
-- supabase/tests/paid_extension.sh:
--   1. reminder_answers.test.sql + move_due_date_base.sql (stand-ins), 20261220110000, 130000, 200000, 210000
--   2. this file with -v capture=1: the made-up people below, and what every re-created function returns BEFORE
--   3. 20261221220000 twice, then this file: the checks. Expected last line "N/N passed".
-- Made-up people and numbers only. Dates are relative to today in Manila.
\set ON_ERROR_STOP 1
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.l(n int) returns uuid language sql immutable as $$ select ('10000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(pg_temp.u(n)::text, ''), false) $$;
create or replace function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Manila')::date $$;
create or replace function pg_temp.d(n int) returns timestamptz language sql as $$ select ((pg_temp.today() + n)::timestamp at time zone 'UTC') $$;
-- What every re-created function returns for every person, with the switches as they are now.
create or replace function pg_temp.snapshot() returns table(k text, v text) language plpgsql as $$
declare
  r record;
begin
  for r in select id from public.users order by id loop
    perform set_config('request.jwt.claim.sub', r.id::text, false);
    k := 'state ' || r.id; v := public.reminder_answer_state()::text; return next;
    perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000007', false);
    k := 'moves ' || r.id; v := public.admin_loan_due_moves(r.id)::text; return next;
  end loop;
  perform set_config('request.jwt.claim.sub', '', false);
  k := 'state signed out'; v := public.reminder_answer_state()::text; return next;
end $$;

\if :{?capture}
select pg_temp.sw('reminder_answers', 'on');
insert into public.users (id, username, display_name, market, is_test) values
  (pg_temp.u(60), 'pia', 'Pia Dela Cruz', 'PH', false),   -- the main one: $20 borrowed, $22 to pay, due in 2 days
  (pg_temp.u(61), 'quin', 'Quin Bautista', 'PH', false),  -- late by a day
  (pg_temp.u(62), 'ria', 'Ria Mendoza', 'PH', false),     -- due in 10 days (too early)
  (pg_temp.u(63), 'sam', 'Sam Wibowo', 'ID', false),      -- Indonesia
  (pg_temp.u(64), 'tom', 'Tom Garcia', 'PH', false),      -- two payments
  (pg_temp.u(65), 'uli', 'Uli Santos', 'PH', false),      -- $50, 3 days late: the team gives a paid month, own fee
  (pg_temp.u(66), 'vic', 'Vic Torres', 'PH', false),      -- partly paid, with a fee discount
  (pg_temp.u(67), 'wil', 'Wil Ramos', 'PH', false),       -- $30, due today: three paid weeks, the 4th refused
  (pg_temp.u(68), 'xan', 'Xan Lopez', 'PH', true),        -- a test account
  (pg_temp.u(69), 'yul', 'Yul Reyes', 'PH', false),       -- $25, 4 days of free moves: no month, weeks up to 25 days
  (pg_temp.u(70), 'zia', 'Zia Cruz', 'PH', false),        -- two taps at once (paid_extension.sh)
  (pg_temp.u(71), 'abi', 'Abi Flores', 'PH', false),      -- $40, the team added 14 days: 2 weeks ok, the 3rd refused
  (pg_temp.u(72), 'bo', 'Bo Aquino', 'PH', false);        -- $20, due today: the month, then a week refused
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, loan_amount, total_repayment_amount, repaid_amount, due_date, due_timezone, is_test) values
  (pg_temp.l(100), pg_temp.u(60), 'Lent', 'Unpaid', 20, 22, 0, pg_temp.d(2), null, false),
  (pg_temp.l(101), pg_temp.u(61), 'Lent', 'Unpaid', 20, 22, 0, pg_temp.d(-1), null, false),
  (pg_temp.l(102), pg_temp.u(62), 'Lent', 'Unpaid', 20, 22, 0, pg_temp.d(10), null, false),
  (pg_temp.l(103), pg_temp.u(63), 'Lent', 'Unpaid', 20, 22, 0, pg_temp.d(2), null, false),
  (pg_temp.l(104), pg_temp.u(64), 'Lent', 'Unpaid', 40, 44, 0, pg_temp.d(2), null, false),
  (pg_temp.l(105), pg_temp.u(65), 'Lent', 'Unpaid', 50, 55, 0, pg_temp.d(-3), null, false),
  (pg_temp.l(106), pg_temp.u(66), 'Lent', 'Partial', 20, 22, 10, pg_temp.d(1), 'Asia/Manila', false),
  (pg_temp.l(107), pg_temp.u(67), 'Lent', 'Unpaid', 30, 33, 0, pg_temp.d(0), null, false),
  (pg_temp.l(108), pg_temp.u(68), 'Lent', 'Unpaid', 10, 11, 0, pg_temp.d(3), null, true),
  (pg_temp.l(109), pg_temp.u(69), 'Lent', 'Unpaid', 25, 27.5, 0, pg_temp.d(2), null, false),
  (pg_temp.l(110), pg_temp.u(70), 'Lent', 'Unpaid', 20, 22, 0, pg_temp.d(2), null, false),
  (pg_temp.l(112), pg_temp.u(71), 'Lent', 'Unpaid', 40, 44, 0, pg_temp.d(2), null, false),
  (pg_temp.l(113), pg_temp.u(72), 'Lent', 'Unpaid', 20, 22, 0, pg_temp.d(0), null, false),
  -- Pia's previous loan, paid
  (pg_temp.l(111), pg_temp.u(60), 'Lent', 'Paid', 10, 11, 11, pg_temp.d(-30), null, false);
update public.loans set market = 'ID' where id = pg_temp.l(103);
update public.loans set repayment_schedule = jsonb_build_array(jsonb_build_object('due', pg_temp.today() + 2, 'amount', 22),
                                                              jsonb_build_object('due', pg_temp.today() + 16, 'amount', 22)) where id = pg_temp.l(104);
insert into public.loan_fee_discounts (loan_id, amount, state) values (pg_temp.l(106), 1, 'attached');
-- Yul moved his date twice himself already (2 + 2 days; as a move writes it)
insert into public.loan_extensions (loan_id, extended_by, previous_due_date, new_due_date, days_extended, source, created_at) values
  (pg_temp.l(109), pg_temp.u(69), pg_temp.d(-2), pg_temp.d(0), 2, 'borrower', now() - interval '3 days'),
  (pg_temp.l(109), pg_temp.u(69), pg_temp.d(0), pg_temp.d(2), 2, 'borrower', now() - interval '1 day');
insert into public.loan_due_moves (extension_id, loan_id, user_id, reason_code, days, created_at)
  select id, loan_id, pg_temp.u(69), 'pay_late', 2, created_at from public.loan_extensions where loan_id = pg_temp.l(109);
update public.loans set due_moved_days = 4 where id = pg_temp.l(109);
-- Abi: the team added 14 days long before his first due day (not a rescue)
insert into public.loan_extensions (loan_id, extended_by, previous_due_date, new_due_date, days_extended, reason, created_at) values
  (pg_temp.l(112), pg_temp.u(7), pg_temp.d(-12), pg_temp.d(2), 14, 'asked early', now() - interval '20 days');
-- Pia asked for more days earlier (an open request)
insert into public.reminder_answers (user_id, loan_id, answer, days, reason) values (pg_temp.u(60), pg_temp.l(100), 'more_days', 5, 'pay_late');
create table public.paid_before as select * from pg_temp.snapshot();
\else
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.due_on(p_loan uuid) returns date language sql as $$
  select (due_date at time zone coalesce(nullif(due_timezone, ''), 'Asia/Manila'))::date from public.loans where id = p_loan $$;
create or replace function pg_temp.state_of(p_user int) returns jsonb language plpgsql as $$
begin perform pg_temp.as_user(p_user); return public.reminder_answer_state(); end $$;
-- The offer for one loan (null = none).
create or replace function pg_temp.offer(p_user int, p_loan uuid) returns jsonb language plpgsql as $$
begin return pg_temp.state_of(p_user)->'paid'->p_loan::text; end $$;
-- The app's call: kind, the due day and fee shown (default: the loan's due day now).
create or replace function pg_temp.ext(p_user int, p_loan uuid, p_kind text, p_fee numeric, p_reason text default 'pay_late', p_seen date default null) returns jsonb language sql as $$
  select pg_temp.as_user(p_user); select public.extend_my_loan_paid(p_loan, p_kind, coalesce(p_seen, pg_temp.due_on(p_loan)), p_fee, p_reason) $$;
create or replace function pg_temp.mv(p_user int, p_loan uuid, p_days int) returns jsonb language sql as $$
  select pg_temp.as_user(p_user); select public.move_my_due_date(p_loan, pg_temp.due_on(p_loan) + p_days, 'pay_late', pg_temp.due_on(p_loan)) $$;
create or replace function pg_temp.raises(p_sql text, p_code text) returns boolean language plpgsql as $$
begin execute p_sql; return false;
exception when others then return sqlstate = p_code; end $$;
create or replace function pg_temp.app_raises(p_sql text, p_code text) returns boolean language plpgsql as $$
begin
  begin
    set local role authenticated;
    execute p_sql;
    reset role;
    return false;
  exception when others then
    return sqlstate = p_code;
  end;
end $$;
create or replace function pg_temp.as_app(p_sql text) returns void language plpgsql as $$
begin
  set local role authenticated;
  execute p_sql;
  reset role;
end $$;
create or replace function pg_temp.paid_rows(p_loan uuid) returns bigint language sql as $$
  select count(*) from public.loan_paid_extensions where loan_id = p_loan $$;
create or replace function pg_temp.past(p_loan uuid) returns int language sql as $$
  select pg_temp.due_on(p_loan) - coalesce((select (min(previous_due_date) at time zone 'Asia/Manila')::date from public.loan_extensions where loan_id = p_loan),
                                           pg_temp.due_on(p_loan)) $$;
create or replace function pg_temp.diff() returns text language sql as $$
  select coalesce(string_agg(b.k || ': ' || b.v || ' -> ' || coalesce(a.v, '(missing)'), E'\n'), '')
    from public.paid_before b left join pg_temp.snapshot() a on a.k = b.k where a.v is distinct from b.v $$;
grant usage on schema public to authenticated;
grant select, insert, update on public.loans to authenticated;
grant select, insert, update, delete on public.loan_extensions to authenticated;

-- ── Fees: whole dollars ───────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.check('fee table: $' || a || ' -> week $' || w || ' / month $' || m,
  app_private.paid_extension_fee(a, 5, 1) = w and app_private.paid_extension_fee(a, 15, 3) = m,
  app_private.paid_extension_fee(a, 5, 1) || ' / ' || app_private.paid_extension_fee(a, 15, 3))
  from (values (10, 1, 3), (15, 1, 3), (20, 1, 3), (25, 1, 4), (30, 2, 5), (40, 2, 6), (50, 3, 8), (60, 3, 9), (100, 5, 15)) t(a, w, m);

-- ── Switch off: nothing differs ───────────────────────────────────────────────────────────────────────────────────
select pg_temp.check('order: the migration ran', to_regprocedure('public.extend_my_loan_paid(uuid, text, date, numeric, text)') is not null
  and to_regclass('public.loan_paid_extensions') is not null);
select pg_temp.check('switch missing: every re-created function returns exactly what it did before',
  (select count(*) from public.paid_before b left join pg_temp.snapshot() a on a.k = b.k where a.v is distinct from b.v) = 0, pg_temp.diff());
select pg_temp.check('switch missing: compared ' || (select count(*) from public.paid_before) || ' results', (select count(*) from public.paid_before) > 30);
select pg_temp.check('switch missing: refused as off', pg_temp.ext(60, pg_temp.l(100), 'week', 1) = '{"status": "off"}'::jsonb);
select pg_temp.sw('paid_extension', 'off');
select pg_temp.check('switch off: the same', (select count(*) from public.paid_before b left join pg_temp.snapshot() a on a.k = b.k where a.v is distinct from b.v) = 0
  and pg_temp.ext(60, pg_temp.l(100), 'month', 3)->>'status' = 'off', pg_temp.diff());
select pg_temp.sw('paid_extension', 'garbage');
select pg_temp.check('switch garbage: the same', (select count(*) from public.paid_before b left join pg_temp.snapshot() a on a.k = b.k where a.v is distinct from b.v) = 0
  and pg_temp.ext(60, pg_temp.l(100), 'week', 1)->>'status' = 'off', pg_temp.diff());
select pg_temp.sw('paid_extension', 'test');
select pg_temp.check('switch test: everyone but the test accounts gets exactly what they did before',
  (select count(*) from public.paid_before b left join pg_temp.snapshot() a on a.k = b.k
    where a.v is distinct from b.v and b.k not in ('state ' || pg_temp.u(68), 'state ' || pg_temp.u(3))) = 0, pg_temp.diff());
select pg_temp.check('switch test: a normal account is off', pg_temp.ext(60, pg_temp.l(100), 'week', 1)->>'status' = 'off');
select pg_temp.check('switch test: the test account is offered ($10: week $1, month $3)',
  pg_temp.offer(68, pg_temp.l(108)) = jsonb_build_object('due_on', pg_temp.today() + 3,
    'week', jsonb_build_object('days', 7, 'fee', 1, 'new_due_on', pg_temp.today() + 10, 'owed_after', 12),
    'month', jsonb_build_object('days', 30, 'fee', 3, 'new_due_on', pg_temp.today() + 33, 'owed_after', 14)), pg_temp.offer(68, pg_temp.l(108))::text);
select pg_temp.check('nothing was written while off', (select count(*) from public.loan_paid_extensions) = 0
  and not exists (select 1 from public.loan_extensions where source in ('borrower_paid', 'team_paid')));

-- ── The offer ─────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.sw('paid_extension', 'on');
select pg_temp.as_user(60);
select public.reminder_answer_state() as s \gset
select pg_temp.check('offer: Pia, $20 borrowed, $22 due in 2 days: week $1 (pay $23), month $3 (pay $25)',
  (:'s'::jsonb)->'paid' = jsonb_build_object(pg_temp.l(100)::text, jsonb_build_object('due_on', pg_temp.today() + 2,
    'week', jsonb_build_object('days', 7, 'fee', 1, 'new_due_on', pg_temp.today() + 9, 'owed_after', 23),
    'month', jsonb_build_object('days', 30, 'fee', 3, 'new_due_on', pg_temp.today() + 32, 'owed_after', 25))), :'s');
select pg_temp.check('offer: the move switch off: no moves key (moves exactly as before)', not ((:'s'::jsonb) ? 'moves'));
select pg_temp.check('offer: everything else as before', (:'s'::jsonb) - 'paid' = (select v::jsonb from public.paid_before where k = 'state ' || pg_temp.u(60)));
select pg_temp.check('offer: partly paid with a $1 discount: owed $11 + $3 = $14 for the month',
  (pg_temp.offer(66, pg_temp.l(106))->'month'->>'owed_after')::numeric = 14, pg_temp.offer(66, pg_temp.l(106))::text);
select pg_temp.check('not offered: ' || what, pg_temp.offer(who, pg_temp.l(n)) is null, pg_temp.state_of(who)::text)
  from (values ('late', 61, 101), ('too early (10 days)', 62, 102), ('two payments', 64, 104), ('3 days late', 65, 105)) t(what, who, n);
select pg_temp.as_user(63);
select pg_temp.check('Indonesia: no paid key at all', not (public.reminder_answer_state() ? 'paid'), public.reminder_answer_state()::text);
select pg_temp.sw('move_due_date', 'on');
select pg_temp.check('Yul ($25; both free moves used, 4 days): no move, no month (4 + 30 > 30), the week at $1',
  not coalesce(pg_temp.state_of(69)->'moves' ? pg_temp.l(109)::text, false)
  and pg_temp.offer(69, pg_temp.l(109)) = jsonb_build_object('due_on', pg_temp.today() + 2, 'month', null,
    'week', jsonb_build_object('days', 7, 'fee', 1, 'new_due_on', pg_temp.today() + 9, 'owed_after', 28.5)), pg_temp.offer(69, pg_temp.l(109))::text);
select pg_temp.sw('move_due_date', 'off');
select pg_temp.check('Abi ($40; the team added 14 days): week $2 only', pg_temp.offer(71, pg_temp.l(112))->'month' = 'null'::jsonb
  and (pg_temp.offer(71, pg_temp.l(112))->'week'->>'fee')::numeric = 2);

-- ── Refused ───────────────────────────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.check('signed out: refused', pg_temp.raises(format('select public.extend_my_loan_paid(%L, %L, %L, 1, %L)', pg_temp.l(100), 'week', pg_temp.today() + 2, 'pay_late'), '42501'));
select pg_temp.as_user(61);
select pg_temp.check('someone else''s loan: refused', pg_temp.raises(format('select public.extend_my_loan_paid(%L, %L, %L, 1, %L)', pg_temp.l(100), 'week', pg_temp.today() + 2, 'pay_late'), '42501'));
select pg_temp.as_user(60);
select pg_temp.check('bad answer refused: ' || coalesce(k, 'no kind') || ' ' || coalesce(r, 'no reason') || ' fee ' || coalesce(f::text, 'none') || coalesce(' seen ' || dd::text, ' no day'),
  pg_temp.raises(format('select public.extend_my_loan_paid(%L, %L, %L, %L, %L)', pg_temp.l(100), k, dd, f, r), '22023'))
  from (values ('week', 'sick', 1::numeric, pg_temp.today() + 2), ('week', null, 1, pg_temp.today() + 2), ('week', 'pay_late', null, pg_temp.today() + 2),
               ('week', 'pay_late', -1, pg_temp.today() + 2), ('week', 'pay_late', 1, null::date), ('day', 'pay_late', 1, pg_temp.today() + 2),
               (null, 'pay_late', 1, pg_temp.today() + 2)) t(k, r, f, dd);
select pg_temp.check('late: refused', pg_temp.ext(61, pg_temp.l(101), 'week', 1) = '{"status": "late"}'::jsonb);
select pg_temp.check('too early: refused', pg_temp.ext(62, pg_temp.l(102), 'week', 1) = '{"status": "too_early"}'::jsonb);
select pg_temp.check('two payments: closed', pg_temp.ext(64, pg_temp.l(104), 'week', 2) = '{"status": "closed"}'::jsonb);
select pg_temp.check('Indonesia: closed', pg_temp.ext(63, pg_temp.l(103), 'week', 1) = '{"status": "closed"}'::jsonb);
select pg_temp.check('Yul asks for the month anyway: used up, nothing written', pg_temp.ext(69, pg_temp.l(109), 'month', 4) = '{"status": "used_up"}'::jsonb
  and pg_temp.paid_rows(pg_temp.l(109)) = 0);
select pg_temp.check('a fee no longer the one shown: changed, with the offer now, nothing written',
  pg_temp.ext(60, pg_temp.l(100), 'month', 2) @> jsonb_build_object('status', 'changed', 'due_on', pg_temp.today() + 2,
    'month', jsonb_build_object('fee', 3), 'week', jsonb_build_object('fee', 1)) and pg_temp.paid_rows(pg_temp.l(100)) = 0);
select pg_temp.check('a due day no longer the one shown: changed, nothing written',
  pg_temp.ext(60, pg_temp.l(100), 'week', 1, 'pay_late', pg_temp.today() + 1) @> jsonb_build_object('status', 'changed', 'due_on', pg_temp.today() + 2)
  and pg_temp.paid_rows(pg_temp.l(100)) = 0);
select pg_temp.sw('paid_extension_week_fee_pct', '0');
select pg_temp.check('a number setting set to 0: off for everyone', pg_temp.ext(60, pg_temp.l(100), 'month', 3)->>'status' = 'off');
select pg_temp.sw('paid_extension_month_fee_pct', '99');
delete from public.telegram_bot_settings where key = 'paid_extension_week_fee_pct';
select pg_temp.check('a number above its ceiling = the ceiling (50% of $20: month $10)', (pg_temp.offer(60, pg_temp.l(100))->'month'->>'fee')::numeric = 10);
delete from public.telegram_bot_settings where key = 'paid_extension_month_fee_pct';
select pg_temp.check('refusals wrote nothing', (select count(*) from public.loan_paid_extensions) = 0
  and not exists (select 1 from public.loan_extensions where source in ('borrower_paid', 'team_paid'))
  and (select total_repayment_amount = 22 and due_moved_days = 0 from public.loans where id = pg_temp.l(100)));

-- ── The write ─────────────────────────────────────────────────────────────────────────────────────────────────────
delete from net.calls;
select pg_temp.ext(60, pg_temp.l(100), 'week', 1, 'emergency') as r \gset
select pg_temp.check('a week: due in 9 days, fee $1, pay $23',
  (:'r'::jsonb) = jsonb_build_object('status', 'extended', 'due_on', pg_temp.today() + 9, 'days', 7, 'fee', 1, 'owed', 23), :'r');
select pg_temp.check('the loan: due date + 7 days (time kept), total $23, 7 days left out of rewards',
  (select due_date = pg_temp.d(2) + interval '7 days' and total_repayment_amount = 23 and due_moved_days = 7
          and repayment_status = 'Unpaid' and repaid_amount = 0 from public.loans where id = pg_temp.l(100)));
select pg_temp.check('one loan_extensions row, borrower_paid, 7 days, by Pia',
  (select count(*) = 1 and bool_and(source = 'borrower_paid' and days_extended = 7 and extended_by = pg_temp.u(60) and previous_due_date = pg_temp.d(2))
     from public.loan_extensions where loan_id = pg_temp.l(100)));
select pg_temp.check('one loan_paid_extensions row: week, fee 1, 5%, 22 -> 23, not the team, emergency',
  (select count(*) = 1 and bool_and(kind = 'week' and fee = 1 and fee_pct = 5 and total_before = 22 and total_after = 23 and not by_team and days = 7
                                    and reason_code = 'emergency' and user_id = pg_temp.u(60)) from public.loan_paid_extensions where loan_id = pg_temp.l(100)));
select pg_temp.check('her open "I need more days" is closed',
  (select handled_at is not null and handled_by = 'the due date was extended (paid)' from public.reminder_answers where loan_id = pg_temp.l(100) and answer = 'more_days'));
select pg_temp.check('the team line was asked for once, with the extension id',
  (select count(*) = 1 and bool_and(body->>'action' = 'paid_extended' and url like '%/functions/v1/loan-request-telegram-notification') from net.calls)
  and (select body->>'extensionId' from net.calls limit 1) = (select extension_id::text from public.loan_paid_extensions where loan_id = pg_temp.l(100)),
  (select string_agg(body::text, ' ') from net.calls));
select pg_temp.check('the move''s team line was not', not exists (select 1 from net.calls where body->>'action' = 'due_moved'));
select public.paid_extension_card((select extension_id from public.loan_paid_extensions where loan_id = pg_temp.l(100))) as c \gset
select pg_temp.check('team line facts: name, kind, days, fee, pay $23, from -> to, the closed request',
  (:'c'::jsonb) @> jsonb_build_object('name', 'Pia C.', 'from', pg_temp.today() + 2, 'to', pg_temp.today() + 9, 'kind', 'week', 'days', 7, 'fee', 1,
    'total_after', 23, 'owed', 23, 'by_team', false, 'reason', 'emergency', 'credit_line', false)
  and jsonb_array_length((:'c'::jsonb)->'closed_answers') = 1, :'c');
select pg_temp.check('double tap (the same day shown): already, with the fee and what she pays, nothing new',
  pg_temp.ext(60, pg_temp.l(100), 'week', 1, 'emergency', pg_temp.today() + 2) = jsonb_build_object('status', 'already', 'due_on', pg_temp.today() + 9, 'fee', 1, 'owed', 23)
  and pg_temp.paid_rows(pg_temp.l(100)) = 1 and (select total_repayment_amount from public.loans where id = pg_temp.l(100)) = 23);
select pg_temp.check('a month tap with the same day shown, right after: already, nothing new',
  pg_temp.ext(60, pg_temp.l(100), 'month', 3, 'emergency', pg_temp.today() + 2)->>'status' = 'already' and pg_temp.paid_rows(pg_temp.l(100)) = 1);
select pg_temp.check('the reward date is the old one (2 days), late reads the new one',
  (select app_private.loan_reward_due_date(l) = pg_temp.d(2) and app_private.loan_past_due_at(l) > now() + interval '8 days' from public.loans l where l.id = pg_temp.l(100)));

-- From here the window is 30 days, so second extensions (their new day is further away) can be tested.
select pg_temp.sw('move_due_date_open_days', '30');
select pg_temp.check('week then month: the month is no longer offered (weeks still are)', pg_temp.offer(60, pg_temp.l(100))->'month' = 'null'::jsonb
  and pg_temp.offer(60, pg_temp.l(100))->'week' <> 'null'::jsonb);
select pg_temp.check('week then month: asked anyway, used up', pg_temp.ext(60, pg_temp.l(100), 'month', 3) = '{"status": "used_up"}'::jsonb);

-- ── Weeks: up to 3; the cap from the first due day ───────────────────────────────────────────────────────────────
select pg_temp.check('Wil ($30): week ' || n || ' ($2)', pg_temp.ext(67, pg_temp.l(107), 'week', 2)->>'status' = 'extended')
  from generate_series(1, 3) n;
select pg_temp.check('Wil: 21 days, $33 + 3 x $2', (select due_moved_days = 21 and total_repayment_amount = 39 from public.loans where id = pg_temp.l(107))
  and pg_temp.past(pg_temp.l(107)) = 21);
select pg_temp.check('Wil: a 4th week refused (3 at most), nothing offered', pg_temp.ext(67, pg_temp.l(107), 'week', 2) = '{"status": "used_up"}'::jsonb
  and pg_temp.offer(67, pg_temp.l(107)) is null and pg_temp.paid_rows(pg_temp.l(107)) = 3);
select pg_temp.sw('move_due_date', 'on');
select pg_temp.check('Wil: a free move after it: used up (its days count in the 14), not counted as a move',
  pg_temp.mv(67, pg_temp.l(107), 1) = '{"status": "used_up"}'::jsonb
  and (select count(*) from public.loan_extensions where loan_id = pg_temp.l(107) and source = 'borrower') = 0);
select pg_temp.sw('move_due_date', 'off');
select pg_temp.check('Yul: week ' || n || ' ($1)', pg_temp.ext(69, pg_temp.l(109), 'week', 1)->>'status' = 'extended') from generate_series(1, 3) n;
select pg_temp.check('Yul: 4 + 21 = 25 days past his first due day, $27.50 + 3', pg_temp.past(pg_temp.l(109)) = 25
  and (select due_moved_days = 25 and total_repayment_amount = 30.5 from public.loans where id = pg_temp.l(109)));
select pg_temp.check('Yul: a 4th refused', pg_temp.ext(69, pg_temp.l(109), 'week', 1) = '{"status": "used_up"}'::jsonb);
select pg_temp.check('Abi: weeks 1 and 2 (14 + 7 + 7 = 28)', pg_temp.ext(71, pg_temp.l(112), 'week', 2)->>'status' = 'extended');
select pg_temp.check('Abi: week 2', pg_temp.ext(71, pg_temp.l(112), 'week', 2)->>'status' = 'extended' );
select pg_temp.check('Abi: at 28 days', pg_temp.past(pg_temp.l(112)) = 28);
select pg_temp.check('Abi: the 3rd would make 35: not offered, refused', pg_temp.offer(71, pg_temp.l(112)) is null
  and pg_temp.ext(71, pg_temp.l(112), 'week', 2) = '{"status": "used_up"}'::jsonb and pg_temp.paid_rows(pg_temp.l(112)) = 2);
select pg_temp.sw('paid_extension_max_total_days', '60');
select pg_temp.check('Abi: with the cap at 60, the 3rd is offered again', (pg_temp.offer(71, pg_temp.l(112))->'week'->>'fee')::numeric = 2);
delete from public.telegram_bot_settings where key = 'paid_extension_max_total_days';

-- ── The month: once, and no week after it ────────────────────────────────────────────────────────────────────────
select pg_temp.check('Bo ($20, due today): the month ($3)', pg_temp.ext(72, pg_temp.l(113), 'month', 3) @> '{"status": "extended", "days": 30, "fee": 3, "owed": 25}'::jsonb);
select pg_temp.check('Bo: then a week: refused, nothing offered', pg_temp.ext(72, pg_temp.l(113), 'week', 1) = '{"status": "used_up"}'::jsonb
  and pg_temp.offer(72, pg_temp.l(113)) is null);
select pg_temp.check('Bo: a second month: refused', pg_temp.ext(72, pg_temp.l(113), 'month', 3) = '{"status": "used_up"}'::jsonb
  and (select kind = 'month' and fee_pct = 15 from public.loan_paid_extensions where loan_id = pg_temp.l(113)));
delete from public.telegram_bot_settings where key = 'move_due_date_open_days';

-- ── The team ──────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user(60);
select pg_temp.check('not an admin: no quote, no paid week or month', pg_temp.raises(format('select public.admin_paid_extension_quote(%L)', pg_temp.l(105)), '42501')
  and pg_temp.raises(format('select public.admin_extend_loan_paid(%L, %L)', pg_temp.l(105), 'month'), '42501'));
select pg_temp.as_user(7);
select pg_temp.check('quote: Uli, $50 borrowed, 3 days late: week $3 (7 days past his first due day), month $8 (30)',
  public.admin_paid_extension_quote(pg_temp.l(105)) = jsonb_build_object('loan_id', pg_temp.l(105), 'due_on', pg_temp.today() - 3,
    'first_due_on', pg_temp.today() - 3, 'max_total', 30, 'total_before', 55,
    'week', jsonb_build_object('days', 7, 'fee_pct', 5, 'min_fee', 1, 'fee', 3, 'new_due_on', pg_temp.today() + 4, 'total_after', 58, 'past_days', 7),
    'month', jsonb_build_object('days', 30, 'fee_pct', 15, 'min_fee', 3, 'fee', 8, 'new_due_on', pg_temp.today() + 27, 'total_after', 63, 'past_days', 30)),
  public.admin_paid_extension_quote(pg_temp.l(105))::text);
select pg_temp.check('quote: Abi after the team''s 14 days and 2 weeks: the month would be 58 days past (the form warns)',
  (public.admin_paid_extension_quote(pg_temp.l(112))->'month'->>'past_days')::int = 58
  and (public.admin_paid_extension_quote(pg_temp.l(112))->>'first_due_on')::date = pg_temp.today() - 12);
select pg_temp.check('a fee above the amount borrowed: refused', pg_temp.raises(format('select public.admin_extend_loan_paid(%L, %L, 51)', pg_temp.l(105), 'month'), '22023'));
select pg_temp.check('a bad kind: refused', pg_temp.raises(format('select public.admin_extend_loan_paid(%L, %L)', pg_temp.l(105), 'year'), '22023'));
select pg_temp.check('a paid loan: refused', pg_temp.raises(format('select public.admin_extend_loan_paid(%L, %L)', pg_temp.l(111), 'week'), 'P0001'));
select public.admin_extend_loan_paid(pg_temp.l(105), 'month', 5.5, 'agreed on a call') as t \gset
select pg_temp.check('the team''s paid month, late, own fee $5.50 (as typed): 55 -> 60.50, + 30 days',
  (:'t'::jsonb) @> jsonb_build_object('loan_id', pg_temp.l(105), 'kind', 'month', 'days_extended', 30, 'fee', 5.5, 'total_before', 55, 'total_after', 60.5), :'t');
select pg_temp.check('its loan: 60.50, due in 27 days, 30 days left out of rewards',
  (select total_repayment_amount = 60.5 and due_date = pg_temp.d(27) and due_moved_days = 30 from public.loans where id = pg_temp.l(105)));
select pg_temp.check('its rows: team_paid with the reason; month, by_team, no percent',
  (select source = 'team_paid' and reason = 'agreed on a call' and extended_by = pg_temp.u(7) from public.loan_extensions where loan_id = pg_temp.l(105))
  and (select kind = 'month' and by_team and fee = 5.5 and fee_pct is null and reason_code is null from public.loan_paid_extensions where loan_id = pg_temp.l(105)));
select pg_temp.sw('move_due_date_open_days', '30');
select pg_temp.check('the team''s month counts for the borrower: no week for Uli', pg_temp.ext(65, pg_temp.l(105), 'week', 3) = '{"status": "used_up"}'::jsonb);
delete from public.telegram_bot_settings where key = 'move_due_date_open_days';
select pg_temp.as_user(7);
select pg_temp.check('the team''s paid week, the rule''s fee (Ria, $1), whatever the switch says for her',
  (public.admin_extend_loan_paid(pg_temp.l(102), 'week')->>'fee')::numeric = 1);
select pg_temp.check('its percent is kept', (select kind = 'week' and fee_pct = 5 from public.loan_paid_extensions where loan_id = pg_temp.l(102)));
select pg_temp.check('the team may go past the cap: Abi''s month at 58 days', (public.admin_extend_loan_paid(pg_temp.l(112), 'month')->>'fee')::numeric = 6);
select pg_temp.check('person page: Pia''s paid week with its fee', public.admin_loan_due_moves(pg_temp.u(60)) = jsonb_build_array(jsonb_build_object(
  'loan_id', pg_temp.l(100), 'days', 7, 'reason', 'emergency', 'paid', true, 'kind', 'week', 'fee', 1, 'by_team', false, 'to', pg_temp.today() + 9,
  'created_at', (select created_at from public.loan_paid_extensions where loan_id = pg_temp.l(100)))), public.admin_loan_due_moves(pg_temp.u(60))::text);
select pg_temp.check('person page: Yul''s two moves first, then the three paid weeks',
  (select jsonb_agg(coalesce(x->>'kind', 'move') order by o) from jsonb_array_elements(public.admin_loan_due_moves(pg_temp.u(69))) with ordinality a(x, o))
  = '["move", "move", "week", "week", "week"]'::jsonb, public.admin_loan_due_moves(pg_temp.u(69))::text);

-- ── Who can write what ────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user(7);
select pg_temp.check('the app cannot add a borrower_paid row (an admin''s session included)', pg_temp.app_raises(format($q$insert into public.loan_extensions
  (loan_id, extended_by, previous_due_date, new_due_date, days_extended, source) values (%L, %L, now(), now() + interval '1 day', 1, 'borrower_paid')$q$,
  pg_temp.l(110), pg_temp.u(7)), '42501'));
select pg_temp.check('nor a team_paid row', pg_temp.app_raises(format($q$insert into public.loan_extensions
  (loan_id, extended_by, previous_due_date, new_due_date, days_extended, source) values (%L, %L, now(), now() + interval '1 day', 1, 'team_paid')$q$,
  pg_temp.l(110), pg_temp.u(7)), '42501'));
select pg_temp.check('nor delete or change one', pg_temp.app_raises(format('delete from public.loan_extensions where loan_id = %L', pg_temp.l(100)), '42501')
  and pg_temp.app_raises(format('update public.loan_extensions set days_extended = 1 where loan_id = %L', pg_temp.l(105)), '42501')
  and (select count(*) from public.loan_extensions where loan_id in (pg_temp.l(100), pg_temp.l(105))) = 2);
select pg_temp.check('nor turn a team row into one', pg_temp.app_raises(format('update public.loan_extensions set source = %L where loan_id = %L and source = %L', 'borrower_paid', pg_temp.l(112), 'team'), '42501'));
select pg_temp.as_app(format($q$insert into public.loan_extensions (loan_id, extended_by, previous_due_date, new_due_date, days_extended, reason)
  values (%L, %L, now(), now() + interval '1 day', 1, 'team row')$q$, pg_temp.l(110), pg_temp.u(7)));
select pg_temp.as_app(format('delete from public.loan_extensions where reason = %L', 'team row'));
select pg_temp.check('team rows from the app: added and deleted as before', not exists (select 1 from public.loan_extensions where reason = 'team row'));
select pg_temp.check('a source that is not one of the four: refused', pg_temp.raises(format($q$insert into public.loan_extensions
  (loan_id, previous_due_date, new_due_date, days_extended, source) values (%L, now(), now(), 1, 'lender')$q$, pg_temp.l(110)), '23514'));
select pg_temp.check('loan_paid_extensions: no one outside the server reads or writes it',
  not has_table_privilege('authenticated', 'public.loan_paid_extensions', 'select') and not has_table_privilege('authenticated', 'public.loan_paid_extensions', 'insert')
  and not has_table_privilege('anon', 'public.loan_paid_extensions', 'select')
  and (select relrowsecurity from pg_class where oid = 'public.loan_paid_extensions'::regclass)
  and pg_temp.app_raises(format('insert into public.loan_paid_extensions (extension_id, loan_id, user_id, kind, days, fee, total_before, total_after) select id, loan_id, %L, %L, 1, 0, 0, 0 from public.loan_extensions limit 1', pg_temp.u(7), 'week'), '42501'));
select pg_temp.check('the app can extend; signed-out visitors cannot', has_function_privilege('authenticated', 'public.extend_my_loan_paid(uuid, text, date, numeric, text)', 'execute')
  and not has_function_privilege('anon', 'public.extend_my_loan_paid(uuid, text, date, numeric, text)', 'execute')
  and to_regprocedure('public.extend_my_loan_paid(uuid, date, numeric, text)') is null);
select pg_temp.check('team functions: not for signed-out visitors; the line facts: server only',
  not has_function_privilege('anon', 'public.admin_extend_loan_paid(uuid, text, numeric, text)', 'execute')
  and not has_function_privilege('anon', 'public.admin_paid_extension_quote(uuid)', 'execute')
  and has_function_privilege('service_role', 'public.paid_extension_card(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.paid_extension_card(uuid)', 'execute'));
select pg_temp.check('helpers: not callable from outside',
  not has_function_privilege('authenticated', 'app_private.paid_extension_check(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.paid_extension_offer(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.paid_extension_rules()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.paid_extension_fee(numeric, int, int)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.paid_extension_on(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.paid_extension_write(public.loans, uuid, text, int, numeric, numeric, boolean, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'private.paid_extension_notify()', 'execute'));

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\endif
