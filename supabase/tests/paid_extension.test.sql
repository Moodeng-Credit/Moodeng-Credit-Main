-- Tests for 20261221180000_paid_extension.sql ("Paid extension"). Run with supabase/tests/paid_extension.sh:
--   1. reminder_answers.test.sql + move_due_date_base.sql (stand-ins), 20261220110000, 130000, 200000, 210000
--   2. this file with -v capture=1: the made-up people below, and what every re-created function returns BEFORE
--   3. 20261221180000 twice, then this file: the checks. Expected last line "N/N passed".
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
  (pg_temp.u(65), 'uli', 'Uli Santos', 'PH', false),      -- 3 days late: the team gives a paid month, own fee
  (pg_temp.u(66), 'vic', 'Vic Torres', 'PH', false),      -- partly paid, with a fee discount
  (pg_temp.u(67), 'wil', 'Wil Ramos', 'PH', false),       -- due today: paid month, then a free move and a second paid one
  (pg_temp.u(68), 'xan', 'Xan Lopez', 'PH', true),        -- a test account
  (pg_temp.u(69), 'yul', 'Yul Reyes', 'PH', false),       -- both moves used, still offered the paid month
  (pg_temp.u(70), 'zia', 'Zia Cruz', 'PH', false);        -- two taps at once (paid_extension.sh)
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
-- Pia asked for more days earlier (an open request)
insert into public.reminder_answers (user_id, loan_id, answer, days, reason) values (pg_temp.u(60), pg_temp.l(100), 'more_days', 5, 'pay_late');
create table public.paid_before as select * from pg_temp.snapshot();
\else
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.due_on(p_loan uuid) returns date language sql as $$
  select (due_date at time zone coalesce(nullif(due_timezone, ''), 'Asia/Manila'))::date from public.loans where id = p_loan $$;
create or replace function pg_temp.fee(p_user int, p_loan uuid) returns numeric language sql as $$
  select pg_temp.as_user(p_user); select (public.reminder_answer_state()->'paid'->p_loan::text->>'fee')::numeric $$;
-- The app's call: the due day and fee shown (default: the loan's due day now, and p_fee).
create or replace function pg_temp.ext(p_user int, p_loan uuid, p_fee numeric, p_reason text default 'pay_late', p_seen date default null) returns jsonb language sql as $$
  select pg_temp.as_user(p_user); select public.extend_my_loan_paid(p_loan, coalesce(p_seen, pg_temp.due_on(p_loan)), p_fee, p_reason) $$;
create or replace function pg_temp.state_of(p_user int) returns jsonb language plpgsql as $$
begin perform pg_temp.as_user(p_user); return public.reminder_answer_state(); end $$;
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
create or replace function pg_temp.diff() returns text language sql as $$
  select coalesce(string_agg(b.k || ': ' || b.v || ' -> ' || coalesce(a.v, '(missing)'), E'\n'), '')
    from public.paid_before b left join pg_temp.snapshot() a on a.k = b.k where a.v is distinct from b.v $$;
grant usage on schema public to authenticated;
grant select, insert, update on public.loans to authenticated;
grant select, insert, update, delete on public.loan_extensions to authenticated;

-- ── Switch off: nothing differs ───────────────────────────────────────────────────────────────────────────────────
select pg_temp.check('order: the migration ran', to_regprocedure('public.extend_my_loan_paid(uuid, date, numeric, text)') is not null
  and to_regclass('public.loan_paid_extensions') is not null);
select pg_temp.check('switch missing: every re-created function returns exactly what it did before',
  (select count(*) from public.paid_before b left join pg_temp.snapshot() a on a.k = b.k where a.v is distinct from b.v) = 0, pg_temp.diff());
select pg_temp.check('switch missing: compared ' || (select count(*) from public.paid_before) || ' results', (select count(*) from public.paid_before) > 30);
select pg_temp.check('switch missing: refused as off', pg_temp.ext(60, pg_temp.l(100), 3) = '{"status": "off"}'::jsonb);
select pg_temp.sw('paid_extension', 'off');
select pg_temp.check('switch off: the same', (select count(*) from public.paid_before b left join pg_temp.snapshot() a on a.k = b.k where a.v is distinct from b.v) = 0
  and pg_temp.ext(60, pg_temp.l(100), 3)->>'status' = 'off', pg_temp.diff());
select pg_temp.sw('paid_extension', 'garbage');
select pg_temp.check('switch garbage: the same', (select count(*) from public.paid_before b left join pg_temp.snapshot() a on a.k = b.k where a.v is distinct from b.v) = 0
  and pg_temp.ext(60, pg_temp.l(100), 3)->>'status' = 'off', pg_temp.diff());
select pg_temp.sw('paid_extension', 'test');
select pg_temp.check('switch test: everyone but the test account gets exactly what they did before',
  (select count(*) from public.paid_before b left join pg_temp.snapshot() a on a.k = b.k
    where a.v is distinct from b.v and b.k not in ('state ' || pg_temp.u(68), 'state ' || pg_temp.u(3))) = 0, pg_temp.diff());
select pg_temp.check('switch test: a normal account is off', pg_temp.ext(60, pg_temp.l(100), 3)->>'status' = 'off');
select pg_temp.as_user(68);
select pg_temp.check('switch test: the test account is offered ($10 borrowed: fee $1.50)',
  public.reminder_answer_state()->'paid'->pg_temp.l(108)::text = jsonb_build_object('due_on', pg_temp.today() + 3, 'new_due_on', pg_temp.today() + 33,
    'days', 30, 'fee', 1.50, 'owed_after', 12.50), public.reminder_answer_state()::text);
select pg_temp.check('nothing was written while off', (select count(*) from public.loan_paid_extensions) = 0
  and not exists (select 1 from public.loan_extensions where source in ('borrower_paid', 'team_paid')));

-- ── The offer ─────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.sw('paid_extension', 'on');
select pg_temp.as_user(60);
select public.reminder_answer_state() as s \gset
select pg_temp.check('offer: Pia, $20 borrowed, $22 due in 2 days: 1 month, fee $3, pay $25',
  (:'s'::jsonb)->'paid' = jsonb_build_object(pg_temp.l(100)::text, jsonb_build_object('due_on', pg_temp.today() + 2, 'new_due_on', pg_temp.today() + 32,
    'days', 30, 'fee', 3.00, 'owed_after', 25.00)), :'s');
select pg_temp.check('offer: the move switch off: no moves key (moves exactly as before)', not ((:'s'::jsonb) ? 'moves'));
select pg_temp.check('offer: everything else as before', (:'s'::jsonb) - 'paid' = (select v::jsonb from public.paid_before where k = 'state ' || pg_temp.u(60)));
select pg_temp.as_user(66);
select pg_temp.check('offer: partly paid with a $1 discount: owed $11 + $3 = $14',
  (public.reminder_answer_state()->'paid'->pg_temp.l(106)::text->>'owed_after')::numeric = 14, public.reminder_answer_state()::text);
select pg_temp.check('not offered: ' || what, not coalesce(pg_temp.state_of(who)->'paid' ? pg_temp.l(n)::text, false), pg_temp.state_of(who)::text)
  from (values ('late', 61, 101), ('too early (10 days)', 62, 102), ('two payments', 64, 104), ('3 days late', 65, 105)) t(what, who, n);
select pg_temp.as_user(63);
select pg_temp.check('Indonesia: no paid key at all', not (public.reminder_answer_state() ? 'paid'), public.reminder_answer_state()::text);
select pg_temp.sw('move_due_date', 'on');
select pg_temp.as_user(69);
select pg_temp.check('both free moves used: no move, still the paid month',
  not (public.reminder_answer_state()->'moves' ? pg_temp.l(109)::text) and public.reminder_answer_state()->'paid' ? pg_temp.l(109)::text
  and (public.reminder_answer_state()->'paid'->pg_temp.l(109)::text->>'fee')::numeric = 3.75, public.reminder_answer_state()::text);
select pg_temp.sw('move_due_date', 'off');

-- ── Refused ───────────────────────────────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.check('signed out: refused', pg_temp.raises(format('select public.extend_my_loan_paid(%L, %L, 3, %L)', pg_temp.l(100), pg_temp.today() + 2, 'pay_late'), '42501'));
select pg_temp.as_user(61);
select pg_temp.check('someone else''s loan: refused', pg_temp.raises(format('select public.extend_my_loan_paid(%L, %L, 3, %L)', pg_temp.l(100), pg_temp.today() + 2, 'pay_late'), '42501'));
select pg_temp.as_user(60);
select pg_temp.check('bad answer refused: ' || coalesce(r, 'no reason') || ' fee ' || coalesce(f::text, 'none') || coalesce(' seen ' || dd::text, ' no day'),
  pg_temp.raises(format('select public.extend_my_loan_paid(%L, %L, %L, %L)', pg_temp.l(100), dd, f, r), '22023'))
  from (values ('sick', 3::numeric, pg_temp.today() + 2), (null, 3, pg_temp.today() + 2), ('pay_late', null, pg_temp.today() + 2),
               ('pay_late', -1, pg_temp.today() + 2), ('pay_late', 3, null::date)) t(r, f, dd);
select pg_temp.check('late: refused', pg_temp.ext(61, pg_temp.l(101), 3) = '{"status": "late"}'::jsonb);
select pg_temp.check('too early: refused', pg_temp.ext(62, pg_temp.l(102), 3) = '{"status": "too_early"}'::jsonb);
select pg_temp.check('two payments: closed', pg_temp.ext(64, pg_temp.l(104), 6) = '{"status": "closed"}'::jsonb);
select pg_temp.check('Indonesia: closed', pg_temp.ext(63, pg_temp.l(103), 3) = '{"status": "closed"}'::jsonb);
select pg_temp.check('a fee no longer the one shown: changed, with the fee now, nothing written',
  pg_temp.ext(60, pg_temp.l(100), 2) = jsonb_build_object('status', 'changed', 'due_on', pg_temp.today() + 2, 'new_due_on', pg_temp.today() + 32,
    'days', 30, 'fee', 3.00, 'owed_after', 25.00) and pg_temp.paid_rows(pg_temp.l(100)) = 0);
select pg_temp.check('a due day no longer the one shown: changed, nothing written',
  pg_temp.ext(60, pg_temp.l(100), 3, 'pay_late', pg_temp.today() + 1) @> jsonb_build_object('status', 'changed', 'due_on', pg_temp.today() + 2, 'fee', 3.00)
  and pg_temp.paid_rows(pg_temp.l(100)) = 0);
select pg_temp.sw('paid_extension_fee_pct', '0');
select pg_temp.check('a number setting set to 0: off for everyone', pg_temp.ext(60, pg_temp.l(100), 3)->>'status' = 'off');
select pg_temp.sw('paid_extension_fee_pct', '99');
select pg_temp.check('a number above its ceiling = the ceiling (50%: fee $10)', pg_temp.fee(60, pg_temp.l(100)) = 10);
delete from public.telegram_bot_settings where key = 'paid_extension_fee_pct';
select pg_temp.check('refusals wrote nothing', (select count(*) from public.loan_paid_extensions) = 0
  and not exists (select 1 from public.loan_extensions where source in ('borrower_paid', 'team_paid'))
  and (select total_repayment_amount = 22 and due_moved_days = 0 from public.loans where id = pg_temp.l(100)));

-- ── The write ─────────────────────────────────────────────────────────────────────────────────────────────────────
delete from net.calls;
select pg_temp.ext(60, pg_temp.l(100), 3, 'emergency') as r \gset
select pg_temp.check('extended: due in 32 days, fee $3, pay $25',
  (:'r'::jsonb) = jsonb_build_object('status', 'extended', 'due_on', pg_temp.today() + 32, 'days', 30, 'fee', 3.00, 'owed', 25.00), :'r');
select pg_temp.check('the loan: due date + 30 days (time kept), total $25, 30 days left out of rewards',
  (select due_date = pg_temp.d(2) + interval '30 days' and total_repayment_amount = 25 and due_moved_days = 30
          and repayment_status = 'Unpaid' and repaid_amount = 0 from public.loans where id = pg_temp.l(100)));
select pg_temp.check('one loan_extensions row, borrower_paid, 30 days, by Pia',
  (select count(*) = 1 and bool_and(source = 'borrower_paid' and days_extended = 30 and extended_by = pg_temp.u(60) and previous_due_date = pg_temp.d(2))
     from public.loan_extensions where loan_id = pg_temp.l(100)));
select pg_temp.check('one loan_paid_extensions row: fee 3, 15%, 22 -> 25, not the team, emergency',
  (select count(*) = 1 and bool_and(fee = 3 and fee_pct = 15 and total_before = 22 and total_after = 25 and not by_team and days = 30
                                    and reason_code = 'emergency' and user_id = pg_temp.u(60)) from public.loan_paid_extensions where loan_id = pg_temp.l(100)));
select pg_temp.check('her open "I need more days" is closed',
  (select handled_at is not null and handled_by = 'the due date was extended (paid)' from public.reminder_answers where loan_id = pg_temp.l(100) and answer = 'more_days'));
select pg_temp.check('the team line was asked for once, with the extension id',
  (select count(*) = 1 and bool_and(body->>'action' = 'paid_extended' and url like '%/functions/v1/loan-request-telegram-notification') from net.calls)
  and (select body->>'extensionId' from net.calls limit 1) = (select extension_id::text from public.loan_paid_extensions where loan_id = pg_temp.l(100)),
  (select string_agg(body::text, ' ') from net.calls));
select pg_temp.check('the move''s team line was not', not exists (select 1 from net.calls where body->>'action' = 'due_moved'));
select public.paid_extension_card((select extension_id from public.loan_paid_extensions where loan_id = pg_temp.l(100))) as c \gset
select pg_temp.check('team line facts: name, days, fee, pay $25, from -> to, the closed request',
  (:'c'::jsonb) @> jsonb_build_object('name', 'Pia C.', 'from', pg_temp.today() + 2, 'to', pg_temp.today() + 32, 'days', 30, 'fee', 3.00,
    'total_after', 25, 'owed', 25, 'by_team', false, 'reason', 'emergency', 'credit_line', false)
  and jsonb_array_length((:'c'::jsonb)->'closed_answers') = 1, :'c');
select pg_temp.check('double tap: already, with the fee and what she pays, nothing new',
  pg_temp.ext(60, pg_temp.l(100), 3, 'emergency', pg_temp.today() + 2) = jsonb_build_object('status', 'already', 'due_on', pg_temp.today() + 32, 'fee', 3.00, 'owed', 25.00)
  and pg_temp.paid_rows(pg_temp.l(100)) = 1 and (select total_repayment_amount from public.loans where id = pg_temp.l(100)) = 25);
select pg_temp.as_user(60);
select pg_temp.check('after it: no paid offer for that loan', not (public.reminder_answer_state()->'paid' ? pg_temp.l(100)::text));
select pg_temp.check('the reward date is the old one (2 days), late reads the new one',
  (select app_private.loan_reward_due_date(l) = pg_temp.d(2) and app_private.loan_past_due_at(l) > now() + interval '31 days' from public.loans l where l.id = pg_temp.l(100)));

-- ── A second one, and the free move after it ──────────────────────────────────────────────────────────────────────
select pg_temp.check('Wil, due today: extended (fee $4.50)', pg_temp.ext(67, pg_temp.l(107), 4.5)->>'status' = 'extended');
select pg_temp.sw('move_due_date', 'on');
select pg_temp.sw('move_due_date_open_days', '30');
select pg_temp.check('a second paid month: used up (max 1)', pg_temp.ext(67, pg_temp.l(107), 4.5) = '{"status": "used_up"}'::jsonb);
select pg_temp.check('a free move after it: used up (its days count in the 14)', pg_temp.mv(67, pg_temp.l(107), 1) = '{"status": "used_up"}'::jsonb);
select pg_temp.check('the move''s count does not take it as a move', (app_private.due_move_check(pg_temp.u(67), pg_temp.l(107))->>'status') = 'used_up'
  and (select count(*) from public.loan_extensions where loan_id = pg_temp.l(107) and source = 'borrower') = 0);
select pg_temp.sw('paid_extension_max', '2');
select pg_temp.check('max 2: a second one is offered again', pg_temp.fee(67, pg_temp.l(107)) = 4.5);
select pg_temp.check('max 2: then taken', pg_temp.ext(67, pg_temp.l(107), 4.5)->>'status' = 'extended');
select pg_temp.check('max 2: total $33 + 4.50 + 4.50, 60 days', (select total_repayment_amount = 42 and due_moved_days = 60 from public.loans where id = pg_temp.l(107)));
delete from public.telegram_bot_settings where key in ('paid_extension_max', 'move_due_date_open_days', 'move_due_date');
select pg_temp.check('Yul (both moves used): extended', pg_temp.ext(69, pg_temp.l(109), 3.75)->>'status' = 'extended');
select pg_temp.check('Yul: his 4 moved days stay, 34 in all; $27.50 + 3.75', (select due_moved_days = 34 and total_repayment_amount = 31.25 from public.loans where id = pg_temp.l(109)));

-- ── The team ──────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user(60);
select pg_temp.check('not an admin: no quote, no paid month', pg_temp.raises(format('select public.admin_paid_extension_quote(%L)', pg_temp.l(105)), '42501')
  and pg_temp.raises(format('select public.admin_extend_loan_paid(%L)', pg_temp.l(105)), '42501'));
select pg_temp.as_user(7);
select pg_temp.check('quote: Uli, $50 borrowed, 3 days late: 30 days, 15%, fee $7.50, 55 -> 62.50',
  public.admin_paid_extension_quote(pg_temp.l(105)) = jsonb_build_object('loan_id', pg_temp.l(105), 'days', 30, 'fee_pct', 15, 'fee', 7.50,
    'due_on', pg_temp.today() - 3, 'new_due_on', pg_temp.today() + 27, 'total_before', 55, 'total_after', 62.50), public.admin_paid_extension_quote(pg_temp.l(105))::text);
select pg_temp.check('a fee above the amount borrowed: refused', pg_temp.raises(format('select public.admin_extend_loan_paid(%L, 51)', pg_temp.l(105)), '22023'));
select pg_temp.check('a paid loan: refused', pg_temp.raises(format('select public.admin_extend_loan_paid(%L)', pg_temp.l(111)), 'P0001'));
select public.admin_extend_loan_paid(pg_temp.l(105), 5, 'agreed on a call') as t \gset
select pg_temp.check('the team''s paid month, late, own fee $5: 55 -> 60, + 30 days',
  (:'t'::jsonb) @> jsonb_build_object('loan_id', pg_temp.l(105), 'days_extended', 30, 'fee', 5, 'total_before', 55, 'total_after', 60)
  and (select total_repayment_amount = 60 and due_date = pg_temp.d(27) and due_moved_days = 30 from public.loans where id = pg_temp.l(105)), :'t');
select pg_temp.check('its rows: team_paid with the reason; by_team, no percent',
  (select source = 'team_paid' and reason = 'agreed on a call' and extended_by = pg_temp.u(7) from public.loan_extensions where loan_id = pg_temp.l(105))
  and (select by_team and fee = 5 and fee_pct is null and reason_code is null from public.loan_paid_extensions where loan_id = pg_temp.l(105)));
select pg_temp.sw('move_due_date_open_days', '30');
select pg_temp.check('the team''s one counts toward the borrower''s max: used up', pg_temp.ext(65, pg_temp.l(105), 7.5) = '{"status": "used_up"}'::jsonb);
delete from public.telegram_bot_settings where key = 'move_due_date_open_days';
select pg_temp.as_user(7);
select pg_temp.check('the team''s paid month with the rule''s fee (Ria, $3; not late, too early for her own)',
  (public.admin_extend_loan_paid(pg_temp.l(102))->>'fee')::numeric = 3);
select pg_temp.check('its percent is kept', (select fee_pct = 15 from public.loan_paid_extensions where loan_id = pg_temp.l(102)));
select pg_temp.check('person page: Pia''s paid month with its fee', public.admin_loan_due_moves(pg_temp.u(60)) = jsonb_build_array(jsonb_build_object(
  'loan_id', pg_temp.l(100), 'days', 30, 'reason', 'emergency', 'paid', true, 'fee', 3.00, 'by_team', false, 'to', pg_temp.today() + 32,
  'created_at', (select created_at from public.loan_paid_extensions where loan_id = pg_temp.l(100)))), public.admin_loan_due_moves(pg_temp.u(60))::text);
select pg_temp.check('person page: Yul''s two moves first, then the paid month', (select jsonb_agg(x->>'paid' order by o) from jsonb_array_elements(public.admin_loan_due_moves(pg_temp.u(69))) with ordinality a(x, o))
  = '[null, null, "true"]'::jsonb, public.admin_loan_due_moves(pg_temp.u(69))::text);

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
select pg_temp.check('nor turn a team row into one', pg_temp.app_raises(format('update public.loan_extensions set source = %L where loan_id = %L', 'borrower_paid', pg_temp.l(109)), '42501'));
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
  and pg_temp.app_raises(format('insert into public.loan_paid_extensions (extension_id, loan_id, user_id, days, fee, total_before, total_after) select id, loan_id, %L, 1, 0, 0, 0 from public.loan_extensions limit 1', pg_temp.u(7)), '42501'));
select pg_temp.check('the app can extend; signed-out visitors cannot', has_function_privilege('authenticated', 'public.extend_my_loan_paid(uuid, date, numeric, text)', 'execute')
  and not has_function_privilege('anon', 'public.extend_my_loan_paid(uuid, date, numeric, text)', 'execute'));
select pg_temp.check('team functions: not for signed-out visitors; the line facts: server only',
  not has_function_privilege('anon', 'public.admin_extend_loan_paid(uuid, numeric, text)', 'execute')
  and not has_function_privilege('anon', 'public.admin_paid_extension_quote(uuid)', 'execute')
  and has_function_privilege('service_role', 'public.paid_extension_card(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.paid_extension_card(uuid)', 'execute'));
select pg_temp.check('helpers: not callable from outside',
  not has_function_privilege('authenticated', 'app_private.paid_extension_check(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.paid_extension_offer(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.paid_extension_rules()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.paid_extension_on(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.paid_extension_write(public.loans, uuid, int, numeric, numeric, boolean, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'private.paid_extension_notify()', 'execute'));

select name, detail from results where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\endif
