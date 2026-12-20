-- Tests for 20261220210000_move_due_date.sql ("Move my due date"). Run with supabase/tests/move_due_date.sh:
--   1. reminder_answers.test.sql (stand-ins) + move_due_date_base.sql (live definitions of the due-date rules)
--   2. 20261220110000, 20261220130000, 20261220200000
--   3. this file with -v capture=1: the made-up people below, and what every re-created function returns BEFORE
--   4. 20261220210000 twice, then this file: the checks. Expected last line "N/N passed".
-- Made-up people and numbers only. Dates are relative to today in Manila.
\set ON_ERROR_STOP 1
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.l(n int) returns uuid language sql immutable as $$ select ('10000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(pg_temp.u(n)::text, ''), false) $$;
create or replace function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Manila')::date $$;
create or replace function pg_temp.d(n int) returns timestamptz language sql as $$ select ((pg_temp.today() + n)::timestamp at time zone 'UTC') $$;
-- What every re-created function returns for every person (and every loan), with the switch as it is now. The chat
-- taps are undone.
create or replace function pg_temp.snapshot() returns table(k text, v text) language plpgsql as $$
declare
  r record;
  lr public.loans;
  a text;
begin
  for r in select id from public.users order by id loop
    perform set_config('request.jwt.claim.sub', r.id::text, false);
    k := 'state ' || r.id; v := public.reminder_answer_state()::text; return next;
    k := 'warning ' || r.id; v := public.my_extension_warning()::text; return next;
    foreach a in array array['more_days', 'call', 'will_pay'] loop
      k := 'chat ' || a || ' ' || r.id;
      begin
        v := public.answer_reminder_from_chat(r.id, a, 'messenger')::text
             || ' card ' || coalesce((select public.reminder_answer_card(x.id)::text from public.reminder_answers x
                                       where x.user_id = r.id order by x.created_at desc limit 1), '-');
        raise exception using errcode = 'P0001', message = 'undo:' || v;
      exception when others then
        v := case when sqlerrm like 'undo:%' then substr(sqlerrm, 6) else 'error ' || sqlstate end;
      end;
      return next;
    end loop;
  end loop;
  perform set_config('request.jwt.claim.sub', '', false);
  k := 'state signed out'; v := public.reminder_answer_state()::text; return next;
  k := 'warning signed out'; v := public.my_extension_warning()::text; return next;
  for lr in select x.* from public.loans x order by x.id loop
    k := 'reward ' || lr.id;
    v := coalesce(app_private.loan_reward_from_at(lr)::text, '-') || ' affiliate ' || coalesce(app_private.loan_counts_for_affiliate(lr)::text, '-');
    return next;
  end loop;
end $$;

\if :{?capture}
select pg_temp.sw('reminder_answers', 'on');
insert into public.users (id, username, display_name, market, is_test) values
  (pg_temp.u(30), 'rae', 'Rae Lim', 'PH', false),       -- call page timing
  (pg_temp.u(31), 'sol', 'Sol Ramos', 'PH', false),     -- a due date at 16:00 UTC
  (pg_temp.u(32), 'tia', 'Tia Cruz', 'PH', false),      -- limits and settings
  (pg_temp.u(33), 'uma', 'Uma Diaz', 'PH', false),      -- credit line loan, team warning card
  (pg_temp.u(34), 'val', 'Val Ong', 'PH', false),       -- a plan set by hand
  (pg_temp.u(35), 'wes', 'Wes Tan', 'PH', false),       -- two taps at once
  (pg_temp.u(36), 'xia', 'Xia Go', 'PH', false),        -- refunded
  (pg_temp.u(37), 'yan', 'Yan Co', 'PH', false),        -- a 7-day loan moved on day 5, paid on day 6
  (pg_temp.u(38), 'zed', 'Zed Uy', 'PH', false),        -- the same loan, moved by the team instead
  (pg_temp.u(39), 'abe', 'Abe Sy', 'PH', false),        -- the team extended it after it was late
  (pg_temp.u(40), 'bea', 'Bea Lo', 'PH', false),        -- the team added 10 days before it was late
  (pg_temp.u(41), 'cy', 'Cy Ang', 'PH', false),         -- a 40-day loan on day 1
  (pg_temp.u(42), 'dee', 'Dee Yu', 'PH', false),        -- 16:00 UTC, its UTC day already over
  (pg_temp.u(43), 'eli', 'Eli Po', 'PH', false),        -- Los Angeles, the reminders' day already over
  (pg_temp.u(44), 'fay', 'Fay Ko', 'PH', false),        -- a stranger tries her loan
  (pg_temp.u(45), 'gus', 'Gus Ty', 'PH', false),        -- the affiliate rule
  (pg_temp.u(46), 'hal', 'Hal Wu', 'PH', false),        -- credit line loan, no team extension
  (pg_temp.u(47), 'ivy', 'Ivy Ng', 'PH', false),       -- Los Angeles, not late
  (pg_temp.u(48), 'gil', 'Gil Sy', 'PH', false),       -- taps "I need more days" in the chat ON the due day
  (pg_temp.u(49), 'joy', 'Joy Lu', 'PH', false);        -- two taps at once with different days (move_due_date.sh)
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, total_repayment_amount, repaid_amount, due_date, due_timezone, is_test) values
  (pg_temp.l(60), pg_temp.u(30), 'Lent', 'Unpaid', 30, 0, pg_temp.d(0), null, false),
  (pg_temp.l(61), pg_temp.u(31), 'Lent', 'Unpaid', 40, 0, pg_temp.d(1) + interval '16 hours', 'Asia/Manila', false),
  (pg_temp.l(62), pg_temp.u(32), 'Lent', 'Partial', 50, 10, pg_temp.d(1), null, false),
  (pg_temp.l(63), pg_temp.u(33), 'Lent', 'Unpaid', 60, 0, pg_temp.d(1), null, false),
  (pg_temp.l(64), pg_temp.u(34), 'Lent', 'Unpaid', 60, 0, pg_temp.d(1), null, false),
  (pg_temp.l(65), pg_temp.u(35), 'Lent', 'Unpaid', 30, 0, pg_temp.d(1), null, false),
  (pg_temp.l(66), pg_temp.u(36), 'Lent', 'Unpaid', 30, 0, pg_temp.d(1), null, false),
  (pg_temp.l(67), pg_temp.u(37), 'Lent', 'Unpaid', 30, 0, pg_temp.d(2), 'Asia/Manila', false),
  (pg_temp.l(68), pg_temp.u(38), 'Lent', 'Unpaid', 30, 0, pg_temp.d(2), 'Asia/Manila', false),
  (pg_temp.l(69), pg_temp.u(39), 'Lent', 'Unpaid', 30, 0, pg_temp.d(2), null, false),
  (pg_temp.l(70), pg_temp.u(40), 'Lent', 'Unpaid', 30, 0, pg_temp.d(3), null, false),
  (pg_temp.l(71), pg_temp.u(41), 'Lent', 'Unpaid', 30, 0, pg_temp.d(39), null, false),
  (pg_temp.l(72), pg_temp.u(42), 'Lent', 'Unpaid', 30, 0, pg_temp.d(-1) + interval '16 hours', 'Asia/Manila', false),
  (pg_temp.l(73), pg_temp.u(43), 'Lent', 'Unpaid', 30, 0,
     ((now() at time zone 'America/Los_Angeles')::date)::timestamp at time zone 'UTC', 'America/Los_Angeles', false),
  (pg_temp.l(74), pg_temp.u(44), 'Lent', 'Unpaid', 30, 0, pg_temp.d(1), null, false),
  (pg_temp.l(75), pg_temp.u(45), 'Lent', 'Unpaid', 30, 0, pg_temp.d(13), null, false),
  (pg_temp.l(76), pg_temp.u(46), 'Lent', 'Unpaid', 30, 0, pg_temp.d(1), null, false),
  (pg_temp.l(77), pg_temp.u(47), 'Lent', 'Unpaid', 30, 0,
     ((now() at time zone 'America/Los_Angeles')::date + 2)::timestamp at time zone 'UTC', 'America/Los_Angeles', false),
  (pg_temp.l(79), pg_temp.u(48), 'Lent', 'Unpaid', 30, 0, pg_temp.d(0), null, false),
  (pg_temp.l(80), pg_temp.u(49), 'Lent', 'Unpaid', 30, 0, pg_temp.d(2), null, false),
  -- Yan's previous loan: repaid, and he moved its date himself
  (pg_temp.l(78), pg_temp.u(37), 'Lent', 'Paid', 30, 30, pg_temp.d(-20), 'Asia/Manila', false);
update public.loans set vault_address = '0x0000000000000000000000000000000000000001' where id in (pg_temp.l(63), pg_temp.l(76));
update public.loans set repayment_plan_note = 'pays 20 a week' where id = pg_temp.l(64);
update public.loans set refunded_at = now() where id = pg_temp.l(66);
-- Yan and Zed: 7-day loans funded 5 days ago (due day = funding day + 7). Gus: a 30-day loan funded 17 days ago.
update public.loans set funded_at = now() - interval '5 days' where id in (pg_temp.l(67), pg_temp.l(68));
update public.loans set funded_at = now() - interval '17 days' where id = pg_temp.l(75);
update public.loans set funded_at = now() - interval '40 days', repaid_at = now() - interval '21 days' where id = pg_temp.l(78);
update public.loans set funded_at = now() - interval '1 day' where id = pg_temp.l(71);
-- Uma: the team moved her date yesterday by one day and showed the one-time warning card
insert into public.loan_extensions (loan_id, extended_by, previous_due_date, new_due_date, days_extended, reason, created_at, borrower_warning)
values (pg_temp.l(63), pg_temp.u(7), pg_temp.d(0), pg_temp.d(1), 1, 'asked on a call', now() - interval '1 day', true);
-- Abe: his loan was 2 days late when the team gave him 4 more days yesterday (no warning card)
insert into public.loan_extensions (loan_id, extended_by, previous_due_date, new_due_date, days_extended, reason, created_at, borrower_warning)
values (pg_temp.l(69), pg_temp.u(7), pg_temp.d(-2), pg_temp.d(2), 4, 'late, on a call', now() - interval '1 day', false);
-- Bea: the team added 10 days a week before her old due day (not late, no warning card)
insert into public.loan_extensions (loan_id, extended_by, previous_due_date, new_due_date, days_extended, reason, created_at, borrower_warning)
values (pg_temp.l(70), pg_temp.u(7), pg_temp.d(-7), pg_temp.d(3), 10, 'asked early', now() - interval '14 days', false);
-- Yan's previous loan: one move of his own (as a move writes it)
insert into public.loan_extensions (loan_id, extended_by, previous_due_date, new_due_date, days_extended, reason, created_at, borrower_warning)
values (pg_temp.l(78), pg_temp.u(37), pg_temp.d(-23), pg_temp.d(-20), 3, null, now() - interval '24 days', false);
-- Ana's payday is 3 days after her due day
update public.users set payday_days = array[extract(day from pg_temp.today() + 5)::smallint] where id = pg_temp.u(1);
create table public.before_results as select * from pg_temp.snapshot();
create table public.before_defs as
  select f, pg_get_functiondef(f::regprocedure) d
    from unnest(array['public.reminder_answer_state()', 'public.answer_reminder_from_chat(uuid, text, text)', 'private.reminder_answer_notify()',
                      'public.reminder_answer_card(uuid)', 'app_private.loan_reward_from_at(public.loans)',
                      'app_private.loan_counts_for_affiliate(public.loans)']) f;
\else
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
-- The due day as the reminders name it (the loan's zone).
create or replace function pg_temp.due_on(p_loan uuid) returns date language sql as $$
  select (due_date at time zone coalesce(nullif(due_timezone, ''), 'Asia/Manila'))::date from public.loans where id = p_loan $$;
create or replace function pg_temp.mv(p_user int, p_loan uuid, p_days int, p_reason text default 'pay_late') returns jsonb language sql as $$
  select pg_temp.as_user(p_user); select public.move_my_due_date(p_loan, pg_temp.due_on(p_loan) + p_days, p_reason, pg_temp.due_on(p_loan)) $$;
-- Runs p_sql as the app does (role authenticated); true = it raised p_code. The role ends with the statement.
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
-- Runs p_sql as the app does (role authenticated), then back.
create or replace function pg_temp.as_app(p_sql text) returns void language plpgsql as $$
begin
  set local role authenticated;
  execute p_sql;
  reset role;
end $$;
create or replace function pg_temp.raises(p_sql text, p_code text) returns boolean language plpgsql as $$
begin execute p_sql; return false;
exception when others then return sqlstate = p_code; end $$;
create or replace function pg_temp.moves(p_loan uuid) returns bigint language sql as $$
  select count(*) from public.loan_extensions where loan_id = p_loan and source = 'borrower' $$;
create or replace function pg_temp.diff() returns text language sql as $$
  select coalesce(string_agg(b.k || ': ' || b.v || ' -> ' || coalesce(a.v, '(missing)'), E'\n'), '')
    from public.before_results b left join pg_temp.snapshot() a on a.k = b.k where a.v is distinct from b.v $$;
-- Would the loan count as repaid on time if it were paid in full at p_at? (undone)
create or replace function pg_temp.on_time_if_paid(p_loan uuid, p_at timestamptz) returns boolean language plpgsql as $$
declare v boolean;
begin
  begin
    update public.loans set repayment_status = 'Paid', repaid_amount = total_repayment_amount, repaid_at = p_at where id = p_loan;
    select app_private.is_loan_repaid_on_time(l) into v from public.loans l where l.id = p_loan;
    raise exception using message = 'undo:' || v::text;
  exception when others then
    return substr(sqlerrm, 6)::boolean;
  end;
end $$;
-- Would the affiliate rule count it if it were paid in full at p_at? (undone)
create or replace function pg_temp.affiliate_if_paid(p_loan uuid, p_at timestamptz) returns boolean language plpgsql as $$
declare v boolean;
begin
  begin
    update public.loans set repayment_status = 'Paid', repaid_amount = total_repayment_amount, repaid_at = p_at where id = p_loan;
    select app_private.loan_counts_for_affiliate(l) into v from public.loans l where l.id = p_loan;
    raise exception using message = 'undo:' || v::text;
  exception when others then
    return substr(sqlerrm, 6)::boolean;
  end;
end $$;
create or replace function pg_temp.day_end(p_loan uuid) returns timestamptz language sql as $$
  select app_private.loan_past_due_at(l) from public.loans l where l.id = p_loan $$;
create or replace function pg_temp.reward_from(p_loan uuid) returns timestamptz language sql as $$
  select app_private.loan_reward_from_at(l) from public.loans l where l.id = p_loan $$;
-- The live loan_reward_from_at (before this file): what it would say about the loan as it is now.
create or replace function pg_temp.live_reward_from(p_loan uuid) returns timestamptz language sql as $$
  with l as (select * from public.loans where id = p_loan),
  z as (
    select case when app_private.is_usable_timezone(l.due_timezone) then l.due_timezone else 'Asia/Manila' end as zone,
      coalesce(l.funded_at, l.created_at) as funded,
      app_private.loan_day_end((l.due_date at time zone 'UTC')::date, l.due_timezone) as final_due from l
  ),
  h as (select z.*, z.funded + (z.final_due - z.funded) / 2 as halfway from z)
  select greatest(((h.halfway at time zone h.zone)::date)::timestamp at time zone h.zone, h.funded + interval '48 hours') from h $$;

-- ── Switch off: nothing differs anywhere ──────────────────────────────────────────────────────────────────────────
select pg_temp.check('order: the migration ran (source and due_moved_days columns, all functions)',
  to_regprocedure('public.move_my_due_date(uuid, date, text, date)') is not null and to_regclass('public.loan_due_moves') is not null
  and (select bool_and(due_moved_days = 0) from public.loans));
select pg_temp.check('old extensions are the team''s, except the one written as Yan''s for this test',
  (select bool_and(source = 'team') from public.loan_extensions where loan_id <> pg_temp.l(78)));
update public.loan_extensions set source = 'borrower' where loan_id = pg_temp.l(78);
update public.loans set due_moved_days = 3 where id = pg_temp.l(78);
select pg_temp.check('switch missing: every re-created function returns exactly what it did before (reward lines: Yan''s old loan aside)',
  (select count(*) from public.before_results b left join pg_temp.snapshot() a on a.k = b.k
    where a.v is distinct from b.v and b.k <> 'reward ' || pg_temp.l(78)) = 0, pg_temp.diff());
select pg_temp.check('switch missing: compared ' || (select count(*) from public.before_results) || ' results', (select count(*) from public.before_results) > 150);
-- The re-created bodies are the old ones plus only the marked additions (so the branches the snapshot did not reach,
-- e.g. reminder_answers off or test, are unchanged too).
create or replace function pg_temp.strip(p text) returns text language sql as $$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(p,
    E'\\n *?-- "Move my due date" \\(switch move_due_date\\): the chat''s reply.*?end if;', '', 'g'),
    E'\\n *?-- "Move my due date" \\(switch move_due_date\\).*?else ''\\{\\}''::jsonb end', '', 'g'),
    E'\\(app_private\\.loan_reward_due_date\\(p_loan\\) at time zone', '(p_loan.due_date at time zone', 'g'),
    E'\\n *-- [^\\n]*', '', 'g') $$;
select pg_temp.check('body: ' || b.f || ' = the old one + the move lines only',
  pg_temp.strip(b.d) = pg_temp.strip(pg_get_functiondef(b.f::regprocedure)) and b.d <> pg_get_functiondef(b.f::regprocedure),
  pg_temp.strip(pg_get_functiondef(b.f::regprocedure)))
  from public.before_defs b;
select pg_temp.check('my_extension_warning is not re-created (a team warning keeps showing)',
  pg_get_functiondef('public.my_extension_warning()'::regprocedure) not like '%source%');
select pg_temp.check('switch missing: a move is refused as off', pg_temp.mv(1, pg_temp.l(1), 3) = '{"status": "off"}'::jsonb);
select pg_temp.sw('move_due_date', 'off');
select pg_temp.check('switch off: the same', (select count(*) from public.before_results b left join pg_temp.snapshot() a on a.k = b.k
    where a.v is distinct from b.v and b.k <> 'reward ' || pg_temp.l(78)) = 0, pg_temp.diff());
select pg_temp.check('switch off: a move is refused as off', pg_temp.mv(1, pg_temp.l(1), 3)->>'status' = 'off');
select pg_temp.sw('move_due_date', 'garbage');
select pg_temp.check('switch garbage: the same', (select count(*) from public.before_results b left join pg_temp.snapshot() a on a.k = b.k
    where a.v is distinct from b.v and b.k <> 'reward ' || pg_temp.l(78)) = 0 and pg_temp.mv(1, pg_temp.l(1), 3)->>'status' = 'off', pg_temp.diff());
select pg_temp.sw('move_due_date', 'test');
select pg_temp.check('switch test: everyone but test accounts gets exactly what they did before',
  (select count(*) from public.before_results b left join pg_temp.snapshot() a on a.k = b.k
    where a.v is distinct from b.v and b.k not like '%' || pg_temp.u(3)::text and b.k <> 'reward ' || pg_temp.l(78)) = 0, pg_temp.diff());
select pg_temp.check('switch test: a normal account is off', pg_temp.mv(1, pg_temp.l(1), 3)->>'status' = 'off');
select pg_temp.as_user(3);
select pg_temp.check('switch test: a test account can move', public.reminder_answer_state()->'moves' ? pg_temp.l(30)::text, public.reminder_answer_state()::text);
select pg_temp.check('nothing was written while off', (select count(*) from public.loan_extensions where source = 'borrower' and loan_id <> pg_temp.l(78)) = 0
  and (select count(*) from public.loan_due_moves) = 0 and pg_temp.due_on(pg_temp.l(1)) = pg_temp.today() + 2);

-- ── Refused ───────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.sw('move_due_date', 'on');
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.check('signed out: refused', pg_temp.raises(format('select public.move_my_due_date(%L, %L, %L, %L)', pg_temp.l(1), pg_temp.today() + 4, 'pay_late', pg_temp.today() + 2), '42501'));
select pg_temp.as_user(4);
select pg_temp.check('someone else''s loan: refused', pg_temp.raises(format('select public.move_my_due_date(%L, %L, %L, %L)', pg_temp.l(1), pg_temp.today() + 4, 'pay_late', pg_temp.today() + 2), '42501'));
select pg_temp.check('no such loan: refused', pg_temp.raises(format('select public.move_my_due_date(%L, %L, %L, %L)', pg_temp.l(999), pg_temp.today() + 4, 'pay_late', pg_temp.today() + 2), '42501'));
select pg_temp.check('M6 the lock is taken only on the caller''s own loan',
  pg_get_functiondef('public.move_my_due_date(uuid, date, text, date)'::regprocedure) like '%where l.id = p_loan and l.borrower_user_id = v_uid for update;%');
select pg_temp.as_user(1);
select pg_temp.check('bad answer refused: ' || coalesce(r, 'no reason') || coalesce(' ' || dd::text, ' no day') || coalesce(' seen ' || seen::text, ' no seen day'),
  pg_temp.raises(format('select public.move_my_due_date(%L, %L, %L, %L)', pg_temp.l(1), dd, r, seen), '22023'))
  from (values ('sick', pg_temp.today() + 4, pg_temp.today() + 2), (null, pg_temp.today() + 4, pg_temp.today() + 2),
               ('pay_late', null::date, pg_temp.today() + 2), ('', pg_temp.today() + 4, pg_temp.today() + 2),
               ('pay_late', pg_temp.today() + 4, null::date)) t(r, dd, seen);
select pg_temp.check('V4 the old 3-argument move is gone (no overload)', to_regprocedure('public.move_my_due_date(uuid, date, text)') is null
  and (select count(*) from pg_proc where proname = 'move_my_due_date') = 1);
select pg_temp.check('closed: ' || what, pg_temp.mv(who, pg_temp.l(n), 2)->>'status' = 'closed', pg_temp.mv(who, pg_temp.l(n), 2)::text)
  from (values ('paid', 1, 3), ('two payments', 1, 6), ('Indonesia', 2, 20), ('a plan set by hand', 34, 64), ('refunded', 36, 66)) t(what, who, n);
select pg_temp.check('late: the due day is over (2 days)', pg_temp.mv(1, pg_temp.l(7), 2)->>'status' = 'late');
select pg_temp.check('late: 5 days, Manila time zone set', pg_temp.mv(5, pg_temp.l(5), 2)->>'status' = 'late');
select pg_temp.check('too far: ' || n || ' day(s)', pg_temp.mv(1, pg_temp.l(1), n) = jsonb_build_object('status', 'too_far',
    'from', pg_temp.today() + 3, 'to', pg_temp.today() + 9))
  from unnest(array[-1, 0, 8, 30]) n;
select pg_temp.check('refusals wrote nothing', (select count(*) from public.loan_extensions where source = 'borrower' and loan_id <> pg_temp.l(78)) = 0
  and (select count(*) from public.loan_due_moves) = 0 and pg_temp.due_on(pg_temp.l(1)) = pg_temp.today() + 2);

-- ── M2: a loan the team already rescued ───────────────────────────────────────────────────────────────────────────
select pg_temp.check('M2a team extension made after the loan was late: closed', pg_temp.mv(39, pg_temp.l(69), 2)->>'status' = 'closed');
select pg_temp.check('M2a team extension with the one-time warning card: closed', pg_temp.mv(33, pg_temp.l(63), 2)->>'status' = 'closed');
select pg_temp.as_user(39);
select pg_temp.check('M2a not offered on the card either', not (public.reminder_answer_state()->'moves' ? pg_temp.l(69)::text));
select pg_temp.as_user(33);
select pg_temp.check('M2c Uma still sees the team''s warning', public.my_extension_warning()->>'show' = 'true');
select pg_temp.as_user(40);
select pg_temp.check('M2b the team''s 10 days count: 4 days left of 14 (one move may add 7)',
  public.reminder_answer_state()->'moves'->pg_temp.l(70)::text @> jsonb_build_object('from', pg_temp.today() + 4, 'to', pg_temp.today() + 7, 'left', 2),
  public.reminder_answer_state()::text);
select pg_temp.check('M2b 5 days is too far', pg_temp.mv(40, pg_temp.l(70), 5)->>'status' = 'too_far');
select pg_temp.check('M2b 4 days moves', pg_temp.mv(40, pg_temp.l(70), 4) @> '{"status": "moved", "days": 4, "moves_left": 1}');
select pg_temp.check('M2d her new day is 7 days away: too early for another move', pg_temp.mv(40, pg_temp.l(70), 1)->>'status' = 'too_early');
select pg_temp.sw('move_due_date_open_days', '30');
select pg_temp.check('M2b (window open) all 14 days are used: used up (a move left, no days)', pg_temp.mv(40, pg_temp.l(70), 1)->>'status' = 'used_up');
delete from public.telegram_bot_settings where key = 'move_due_date_open_days';

-- ── M2d: only from 5 days before the due day ─────────────────────────────────────────────────────────────────────
select pg_temp.check('M2d day 1 of a 40-day loan, called directly: too_early, nothing written', pg_temp.mv(41, pg_temp.l(71), 2) = '{"status": "too_early"}'::jsonb
  and pg_temp.moves(pg_temp.l(71)) = 0 and pg_temp.due_on(pg_temp.l(71)) = pg_temp.today() + 39);
select pg_temp.check('M2d due in 10 days: too_early', pg_temp.mv(1, pg_temp.l(2), 2)->>'status' = 'too_early');
select pg_temp.sw('move_due_date_open_days', '10');
select pg_temp.as_user(1);
select pg_temp.check('M2d open_days 10: the loan due in 10 days is offered', public.reminder_answer_state()->'moves' ? pg_temp.l(2)::text);
delete from public.telegram_bot_settings where key = 'move_due_date_open_days';

-- ── M5: either calendar says late = late; the day shown is the reminders' day ────────────────────────────────────
select pg_temp.check('M5 16:00 UTC, its UTC day over, Manila''s day = today: late (no move on a loan the money rule calls late)',
  pg_temp.due_on(pg_temp.l(72)) = pg_temp.today() and now() >= pg_temp.day_end(pg_temp.l(72)) and pg_temp.mv(42, pg_temp.l(72), 2)->>'status' = 'late');
select pg_temp.check('M5 Los Angeles: due day by the reminders = yesterday there, not over by the UTC calendar: late',
  now() < pg_temp.day_end(pg_temp.l(73)) and pg_temp.mv(43, pg_temp.l(73), 2)->>'status' = 'late');
select pg_temp.as_user(47);
select pg_temp.check('M5 Los Angeles, due tomorrow there: offered from the reminders'' day',
  public.reminder_answer_state()->'moves'->pg_temp.l(77)::text->>'due_on' = ((now() at time zone 'America/Los_Angeles')::date + 1)::text,
  public.reminder_answer_state()::text);
select pg_temp.mv(47, pg_temp.l(77), 2) as m \gset
select pg_temp.check('M5 Los Angeles: the Moved day = what the reminders now name (loan_next_due_on)',
  (:'m'::jsonb)->>'due_on' = app_private.loan_next_due_on(pg_temp.l(77))::text
  and app_private.loan_next_due_on(pg_temp.l(77)) = (now() at time zone 'America/Los_Angeles')::date + 3, :'m');

-- ── What the card is told ─────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user(1);
select public.reminder_answer_state() as s \gset
select pg_temp.check('state: Ana can move her loan due in 2 days, 1..7 days, 2 moves, payday marked',
  (:'s'::jsonb)->'moves'->pg_temp.l(1)::text = jsonb_build_object('loan_id', pg_temp.l(1), 'due_on', pg_temp.today() + 2,
    'from', pg_temp.today() + 3, 'to', pg_temp.today() + 9, 'left', 2, 'owed', 60, 'payday', pg_temp.today() + 5), :'s');
select pg_temp.check('state: not the loan due in 10 days (too early), nor the late, paid or two-payment loans',
  not ((:'s'::jsonb)->'moves' ?| array[pg_temp.l(2)::text, pg_temp.l(3)::text, pg_temp.l(6)::text, pg_temp.l(7)::text]));
select pg_temp.check('state: everything else as before', (:'s'::jsonb) - 'moves' = (select v::jsonb from public.before_results where k = 'state ' || pg_temp.u(1)));
select pg_temp.as_user(32);
select pg_temp.check('state: no payday known = payday null', public.reminder_answer_state()->'moves'->pg_temp.l(62)::text->'payday' = 'null'::jsonb
  and (public.reminder_answer_state()->'moves'->pg_temp.l(62)::text->>'owed')::numeric = 40);
select pg_temp.as_user(4);
select pg_temp.check('state: due today can still be moved (not late until the day ends)', public.reminder_answer_state()->'moves' ? pg_temp.l(4)::text);
select pg_temp.as_user(2);
select pg_temp.check('M8 Indonesia: no moves key at all', not (public.reminder_answer_state() ? 'moves'), public.reminder_answer_state()::text);

-- From here the window is 30 days, so second moves (their new day is further away) can be tested.
select pg_temp.sw('move_due_date_open_days', '30');
-- ── Moved ─────────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user(1);
select public.answer_reminder(pg_temp.l(1), 'more_days', 5, 'pay_late') as r \gset
select pg_temp.check('setup: Ana also asked for more days the old way (a card was posted)', :'r' = 'saved'
  and exists (select 1 from net.calls where body->>'action' = 'reminder_answer'));
select pg_temp.check('M7 that card''s facts say move_on (so it is remembered)', (select public.reminder_answer_card(id)->>'move_on' = 'true'
  from public.reminder_answers where loan_id = pg_temp.l(1) and answer = 'more_days'));
select due_date as old_due from public.loans where id = pg_temp.l(1) \gset
delete from net.calls;
select pg_temp.mv(1, pg_temp.l(1), 3, 'pay_late') as m \gset
select pg_temp.check('moved: 3 days, 1 move left, owed unchanged', :'m'::jsonb = jsonb_build_object('status', 'moved', 'due_on', pg_temp.today() + 5,
  'days', 3, 'moves_left', 1, 'owed', 60), :'m');
select pg_temp.check('moved: the due date is 3 days later, same time of day; 3 days kept out of rewards', (select due_date = :'old_due'::timestamptz + interval '3 days'
  and due_moved_days = 3 from public.loans where id = pg_temp.l(1)));
select pg_temp.check('moved: one extension row by the borrower, like the team''s', (select count(*) = 1 and bool_and(source = 'borrower' and extended_by = pg_temp.u(1)
  and previous_due_date = :'old_due'::timestamptz and new_due_date = :'old_due'::timestamptz + interval '3 days' and days_extended = 3 and reason is null and not borrower_warning)
  from public.loan_extensions where loan_id = pg_temp.l(1)));
select pg_temp.check('moved: the reason is kept for the team only', (select reason_code = 'pay_late' and days = 3 and user_id = pg_temp.u(1)
  from public.loan_due_moves where loan_id = pg_temp.l(1)));
select pg_temp.check('moved: the amount did not change', (select total_repayment_amount = 60 and repaid_amount = 0 from public.loans where id = pg_temp.l(1)));
select pg_temp.check('moved: the open "more days" request is closed', (select handled_at is not null and handled_by = 'the borrower moved the date'
  from public.reminder_answers where loan_id = pg_temp.l(1) and answer = 'more_days'));
select pg_temp.check('moved: one team line asked for', (select count(*) = 1 and bool_and(url = 'https://example.test/functions/v1/loan-request-telegram-notification'
  and body->>'action' = 'due_moved') from net.calls where body->>'action' = 'due_moved'));
select (body->>'moveId') as move_id from net.calls where body->>'action' = 'due_moved' \gset
select pg_temp.check('team line facts (the request it closed is listed, so its card is stamped)',
  public.due_move_card(:'move_id'::uuid) - 'id' - 'user_id' - 'loan_id' = jsonb_build_object('name', 'Ana R.',
  'from', pg_temp.today() + 2, 'to', pg_temp.today() + 5, 'days', 3, 'reason', 'pay_late', 'move_no', 1, 'max_moves', 2,
  'credit_line', false, 'chain_due_on', null, 'moved_last_loan', false,
  'closed_answers', (select jsonb_agg(id) from public.reminder_answers where loan_id = pg_temp.l(1) and answer = 'more_days')), public.due_move_card(:'move_id'::uuid)::text);
select pg_temp.as_user(1);
select pg_temp.check('a second tap (the sheet still shows the old day): already, nothing new',
  public.move_my_due_date(pg_temp.l(1), pg_temp.today() + 5, 'pay_late', pg_temp.today() + 2)->>'status' = 'already'
  and pg_temp.moves(pg_temp.l(1)) = 1 and pg_temp.due_on(pg_temp.l(1)) = pg_temp.today() + 5);
select pg_temp.check('W6 the due day itself (a fresh sheet cannot offer it): too_far, nothing new (the 10-minute rule is gone)',
  pg_temp.mv(1, pg_temp.l(1), 0)->>'status' = 'too_far' and pg_temp.moves(pg_temp.l(1)) = 1 and pg_temp.due_on(pg_temp.l(1)) = pg_temp.today() + 5
  and pg_get_functiondef('public.move_my_due_date(uuid, date, text, date)'::regprocedure) not like '%10 minutes%');
select pg_temp.as_user(1);
select pg_temp.check('state after a move: 1 left, from the new date, 7 days (3 of 14 used)',
  public.reminder_answer_state()->'moves'->pg_temp.l(1)::text @> jsonb_build_object('due_on', pg_temp.today() + 5, 'from', pg_temp.today() + 6,
    'to', pg_temp.today() + 12, 'left', 1), public.reminder_answer_state()->'moves'->>pg_temp.l(1)::text);
select pg_temp.check('second move: 7 days, none left', pg_temp.mv(1, pg_temp.l(1), 7, 'emergency') @> '{"status": "moved", "days": 7, "moves_left": 0}');
select pg_temp.check('third move: used up', pg_temp.mv(1, pg_temp.l(1), 1)->>'status' = 'used_up' and pg_temp.moves(pg_temp.l(1)) = 2);
select pg_temp.as_user(1);
select pg_temp.check('state: no moves left = not offered (the card shows "I need more days" again)', not (public.reminder_answer_state()->'moves' ? pg_temp.l(1)::text));
select pg_temp.check('team line: move 2 of 2, nothing closed this time', (select public.due_move_card(extension_id) @> '{"move_no": 2, "reason": "emergency", "days": 7, "closed_answers": []}'
  from public.loan_due_moves where loan_id = pg_temp.l(1) and days = 7));

-- A due date at 16:00 UTC (Manila: midnight of the next day) keeps its time and its time zone; days are Manila's
select due_date as sol_due from public.loans where id = pg_temp.l(61) \gset
select pg_temp.as_user(31);
select pg_temp.check('M5 16:00 UTC: offered from Manila''s day (the day the reminders name)',
  public.reminder_answer_state()->'moves'->pg_temp.l(61)::text @> jsonb_build_object('due_on', pg_temp.today() + 2, 'from', pg_temp.today() + 3)
  and app_private.loan_next_due_on(pg_temp.l(61)) = pg_temp.today() + 2, public.reminder_answer_state()::text);
select pg_temp.mv(31, pg_temp.l(61), 2) as m \gset
select pg_temp.check('M5 16:00 UTC: moved by 2; the Moved day = loan_next_due_on after the move', (:'m'::jsonb) @> jsonb_build_object('status', 'moved', 'days', 2, 'due_on', pg_temp.today() + 4)
  and app_private.loan_next_due_on(pg_temp.l(61)) = pg_temp.today() + 4, :'m');
select pg_temp.check('16:00 UTC: the same time, 2 days later, time zone kept', (select due_date = :'sol_due'::timestamptz + interval '2 days'
  and due_timezone = 'Asia/Manila' and extract(hour from due_date at time zone 'UTC') = 16 from public.loans where id = pg_temp.l(61)));
select pg_temp.check('M5 16:00 UTC: the team line says the reminders'' days', (select public.due_move_card(extension_id) @> jsonb_build_object('from', pg_temp.today() + 2, 'to', pg_temp.today() + 4)
  from public.loan_due_moves where loan_id = pg_temp.l(61)));

-- ── Settings (M4: fail closed) ────────────────────────────────────────────────────────────────────────────────────
select pg_temp.sw('move_due_date_max_total_days', '10');
select pg_temp.check('total 10: first move 7', pg_temp.mv(32, pg_temp.l(62), 7)->>'status' = 'moved');
select pg_temp.check('total 10: then 4 is too far', pg_temp.mv(32, pg_temp.l(62), 4)->>'status' = 'too_far');
select pg_temp.check('total 10: 3 is fine', pg_temp.mv(32, pg_temp.l(62), 3)->>'status' = 'moved' and pg_temp.moves(pg_temp.l(62)) = 2);
select pg_temp.sw('move_due_date_max_total_days', '14');
select pg_temp.sw('move_due_date_max_days', '3');
select pg_temp.as_user(4);
select pg_temp.check('max days 3: the card is told 3', (public.reminder_answer_state()->'moves'->pg_temp.l(4)::text->>'to')::date = pg_temp.today() + 3);
select pg_temp.check('max days 3: 4 is too far', pg_temp.mv(4, pg_temp.l(4), 4)->>'status' = 'too_far');
select pg_temp.sw('move_due_date_max_days', '99');
select pg_temp.as_user(4);
select pg_temp.check('M4 max days above its ceiling = the ceiling (30), so the total (14) limits it', (public.reminder_answer_state()->'moves'->pg_temp.l(4)::text->>'to')::date = pg_temp.today() + 14);
create or replace function pg_temp.m4(p_key text, p_value text) returns boolean language plpgsql as $$
declare ok boolean;
begin
  perform pg_temp.sw(p_key, p_value);
  ok := pg_temp.mv(4, pg_temp.l(4), 2) = '{"status": "off"}'::jsonb;
  perform pg_temp.as_user(4);
  ok := ok and public.reminder_answer_state()->'moves' = '{}'::jsonb and app_private.move_due_rules() is null and pg_temp.moves(pg_temp.l(4)) = 0;
  delete from public.telegram_bot_settings where key = p_key;
  return ok;
end $$;
select pg_temp.check('M4 ' || k || ' = [' || v || ']: moves refused as off, nothing offered', pg_temp.m4(k, v))
  from unnest(array['move_due_date_max_moves', 'move_due_date_max_days', 'move_due_date_max_total_days', 'move_due_date_open_days']) k,
       unnest(array['0', 'abc', '', ' ', '-3', '1.5', 'five']) v;
delete from telegram_bot_settings where key like 'move_due_date_%';
select pg_temp.sw('move_due_date_max_moves', ' 1 ');
select pg_temp.as_user(4);
select pg_temp.check('max moves " 1 ": told 1 left', (public.reminder_answer_state()->'moves'->pg_temp.l(4)::text->>'left')::int = 1);
select pg_temp.check('max moves 1: the team line''s "of" is 1', (select app_private.move_due_rules()->>'max_moves') = '1');
delete from telegram_bot_settings where key like 'move_due_date_%';
select pg_temp.check('M4 all missing = the defaults', app_private.move_due_rules() = '{"max_moves": 2, "max_days": 7, "max_total": 14, "open_days": 5}'::jsonb);

-- ── Reminders go out again for the new date, never "overdue" for the old one ─────────────────────────────────────
insert into public.loan_notifications values (pg_temp.l(4), 'due_today'), (pg_temp.l(4), 'urgent_reminder'), (pg_temp.l(4), 'final_reminder'),
  (pg_temp.l(4), 'overdue'), (pg_temp.l(4), 'team_due_today'), (pg_temp.l(4), 'funded');
insert into public.messenger_reminder_sends (loan_id, user_id, due_on, kind, contact_id, status, sent_at)
values (pg_temp.l(4), pg_temp.u(4), pg_temp.today(), 'due_today', 'psid-4', 'sent', now());
select pg_temp.check('before: Cara''s Meta reminder is "due today" for today (already sent)', exists (select 1 from private.messenger_reminder_candidates() c
  where c.loan_id = pg_temp.l(4) and c.due_on = pg_temp.today() and c.kind = 'due_today'));
select pg_temp.check('Cara moves 2 days', pg_temp.mv(4, pg_temp.l(4), 2)->>'status' = 'moved');
-- V4: the app still showed the old due day (a second sheet, or two taps at once with different days): nothing moves
select pg_temp.as_user(4);
select public.move_my_due_date(pg_temp.l(4), pg_temp.today() + 3, 'other', pg_temp.today()) as m \gset
select pg_temp.check('V4 sent with the old due day: already, the loan''s real due day, nothing moved again',
  (:'m'::jsonb) = jsonb_build_object('status', 'already', 'due_on', pg_temp.today() + 2, 'moves_left', 1)
  and pg_temp.moves(pg_temp.l(4)) = 1 and pg_temp.due_on(pg_temp.l(4)) = pg_temp.today() + 2
  and (select due_moved_days = 2 from public.loans where id = pg_temp.l(4)), :'m');
select pg_temp.check('reminders for the old date are cleared (live trigger), others kept',
  (select string_agg(notification_type, ',' order by notification_type) from public.loan_notifications where loan_id = pg_temp.l(4)) = 'funded');
select pg_temp.check('Meta: "due in 2 days" goes again, for the new date', exists (select 1 from private.messenger_reminder_candidates() c
  where c.loan_id = pg_temp.l(4) and c.due_on = pg_temp.today() + 2 and c.kind = 'due_2d'));
select pg_temp.check('Meta: nothing for the old date (no "overdue" tomorrow)', not exists (select 1 from private.messenger_reminder_candidates() c
  where c.loan_id = pg_temp.l(4) and c.due_on = pg_temp.today()));
select pg_temp.check('Meta: the new date''s key is free', not exists (select 1 from public.messenger_reminder_sends s
  where s.loan_id = pg_temp.l(4) and s.due_on = pg_temp.today() + 2));

-- ── On time: a move counts like a team extension before the due day ──────────────────────────────────────────────
select pg_temp.check('on time: paid after the OLD day ended but before the new one = on time',
  pg_temp.on_time_if_paid(pg_temp.l(4), pg_temp.d(1) + interval '1 hour'));
select pg_temp.check('on time: paid after the NEW day ended = late', not pg_temp.on_time_if_paid(pg_temp.l(4), pg_temp.day_end(pg_temp.l(4)) + interval '1 hour'));
select pg_temp.check('on time: the day end is the new date''s end in Manila', pg_temp.day_end(pg_temp.l(4)) = ((pg_temp.today() + 3)::timestamp at time zone 'Asia/Manila'));
select pg_temp.check('on time: an unmoved loan paid a day after its day = late', not pg_temp.on_time_if_paid(pg_temp.l(60), pg_temp.day_end(pg_temp.l(60)) + interval '1 hour'));

-- ── M3: the borrower's own move changes nothing about rewards; the team's extension does what it does today ───────
select pg_temp.reward_from(pg_temp.l(67)) as yan_before \gset
select pg_temp.check('M3 Yan (7-day loan, day 5): paying tomorrow (day 6) is in the 2nd half before any move',
  now() + interval '1 day' >= :'yan_before'::timestamptz, :'yan_before');
select pg_temp.check('M3 Yan moves 7 days on day 5', pg_temp.mv(37, pg_temp.l(67), 7)->>'status' = 'moved');
select pg_temp.check('M3 Yan: the 2nd half starts exactly where it did (moved date ignored)', pg_temp.reward_from(pg_temp.l(67)) = :'yan_before'::timestamptz);
select pg_temp.check('M3 Yan: paying on day 6 still counts (not "too early")', now() + interval '1 day' >= pg_temp.reward_from(pg_temp.l(67)));
select pg_temp.check('M3 the other way: the live rule on the moved date would call day 6 too early (what this fixes)',
  now() + interval '1 day' < pg_temp.live_reward_from(pg_temp.l(67)), pg_temp.live_reward_from(pg_temp.l(67))::text);
select pg_temp.reward_from(pg_temp.l(68)) as zed_before \gset
insert into public.loan_extensions (loan_id, extended_by, previous_due_date, new_due_date, days_extended, reason)
select pg_temp.l(68), pg_temp.u(7), due_date, due_date + interval '7 days', 7, 'team, day 5' from public.loans where id = pg_temp.l(68);
update public.loans set due_date = due_date + interval '7 days' where id = pg_temp.l(68);
select pg_temp.check('M3 Zed (the same loan, the TEAM added 7 days): exactly today''s rule, unchanged', pg_temp.reward_from(pg_temp.l(68)) = pg_temp.live_reward_from(pg_temp.l(68))
  and pg_temp.reward_from(pg_temp.l(68)) > :'zed_before'::timestamptz and (select due_moved_days = 0 from public.loans where id = pg_temp.l(68)));
select pg_temp.check('M3 Zed: day 6 is too early, as today', now() + interval '1 day' < pg_temp.reward_from(pg_temp.l(68)));
select pg_temp.check('M3 an unmoved loan: the same as the live rule', pg_temp.reward_from(pg_temp.l(60)) = pg_temp.live_reward_from(pg_temp.l(60)));
select pg_temp.check('M3 a loans record built by hand without due_moved_days (null): the same as the live rule, both functions',
  (select app_private.loan_reward_from_at(r) = pg_temp.live_reward_from(pg_temp.l(60))
          and app_private.loan_counts_for_affiliate(r) = pg_temp.affiliate_if_paid(pg_temp.l(60), now())
          and pg_temp.affiliate_if_paid(pg_temp.l(60), now()) is not null
     from public.loans l,
          jsonb_populate_record(null::public.loans, to_jsonb(l) - 'due_moved_days' || jsonb_build_object('repaid_at', now(), 'repayment_status', 'Paid')) r
    where l.id = pg_temp.l(60)));
select pg_temp.sw('move_due_date_open_days', '30');
select pg_temp.check('M3 affiliate (30-day loan, paid on day 17): counts before the move', pg_temp.affiliate_if_paid(pg_temp.l(75), now()));
select pg_temp.check('M3 Gus moves 7', pg_temp.mv(45, pg_temp.l(75), 7)->>'status' = 'moved');
select pg_temp.check('M3 affiliate: still counts after his own move (paid >= original due day - 14)', pg_temp.affiliate_if_paid(pg_temp.l(75), now()));
select pg_temp.check('M3 affiliate: a payment 16 days before the original due day still does not', not pg_temp.affiliate_if_paid(pg_temp.l(75), pg_temp.d(-3)));
delete from telegram_bot_settings where key = 'move_due_date_open_days';

-- ── Credit line + the team line's extras ──────────────────────────────────────────────────────────────────────────
select pg_temp.check('credit line: Hal moves 2', pg_temp.mv(46, pg_temp.l(76), 2)->>'status' = 'moved');
select pg_temp.check('credit line: the team line says the chain still counts from the first date',
  (select public.due_move_card(extension_id) @> jsonb_build_object('credit_line', true, 'chain_due_on', pg_temp.today() + 1, 'from', pg_temp.today() + 1)
     from public.loan_due_moves where loan_id = pg_temp.l(76)));
select pg_temp.check('M2e Yan also moved his last loan: the team line says so', (select public.due_move_card(extension_id)->>'moved_last_loan' = 'true'
  from public.loan_due_moves where loan_id = pg_temp.l(67)));
select pg_temp.check('M2e Hal did not', (select public.due_move_card(extension_id)->>'moved_last_loan' = 'false' from public.loan_due_moves where loan_id = pg_temp.l(76)));

-- ── M7: chat tap "I need more days" when they can move ───────────────────────────────────────────────────────────
delete from net.calls;
select public.answer_reminder_from_chat(pg_temp.u(35), 'more_days', 'messenger') as r \gset
select pg_temp.check('M7 chat: saved, can_move (the reply is the link)', (:'r'::jsonb) @> '{"status": "saved", "can_move": true}', :'r');
select pg_temp.check('M7 chat: the tap is kept, closed at once, no team card', (select count(*) = 1 and bool_and(handled_at is not null and handled_by = 'sent the link to move the date' and source = 'messenger')
  from public.reminder_answers where user_id = pg_temp.u(35)) and not exists (select 1 from net.calls where body->>'action' = 'reminder_answer'));
select pg_temp.as_user(35);
select pg_temp.check('M7 chat: nothing open on their card ("Move my due date" stays)', public.reminder_answer_state()->'open' = '[]'::jsonb
  and public.reminder_answer_state()->'moves' ? pg_temp.l(65)::text);
select public.answer_reminder_from_chat(pg_temp.u(35), 'call', 'messenger')->>'status' as r \gset
select pg_temp.check('M7 a "Call me" tap still gets its card', :'r' = 'saved' and exists (select 1 from net.calls where body->>'action' = 'reminder_answer'), :'r');
update public.reminder_answers set handled_at = now(), handled_by = 'test' where user_id = pg_temp.u(35) and handled_at is null;
-- Four days pass without a move: Wes's tap came the day before his due day, so he is "late, no reply" on day 3.
update public.loans set due_date = due_date - interval '4 days' where id = pg_temp.l(65);
update public.reminder_answers set created_at = created_at - interval '4 days' where user_id = pg_temp.u(35);
select pg_temp.check('M7 call page: a chat tap before the due day (no card), then late and silent = listed on day 3',
  exists (select 1 from private.silent_late_borrowers() s where s.loan_id = pg_temp.l(65) and s.days_late = 3));
update public.loans set due_date = due_date + interval '4 days' where id = pg_temp.l(65);  -- back (two taps at once, later)
select pg_temp.check('chat: a late loan = no can_move, a card', not (public.answer_reminder_from_chat(pg_temp.u(5), 'more_days', 'messenger') ? 'can_move'));
select pg_temp.check('chat: nothing in the window = no can_move', not (public.answer_reminder_from_chat(pg_temp.u(32), 'more_days', 'messenger') ? 'can_move'));

-- A chat tap ON the due day (a move is still possible): the link, and the team card as before, because from the due
-- day on an answer takes them off the call page (the card is then the only safety net).
delete from net.calls;
select public.answer_reminder_from_chat(pg_temp.u(48), 'more_days', 'messenger') as r \gset
select pg_temp.check('M7 chat tap on the due day: the link, and the team card is posted (left open)', (:'r'::jsonb) @> '{"status": "saved", "can_move": true}'
  and exists (select 1 from net.calls where body->>'action' = 'reminder_answer')
  and (select handled_at is null from public.reminder_answers where user_id = pg_temp.u(48)), :'r');
update public.loans set due_date = due_date - interval '3 days' where id = pg_temp.l(79);
update public.reminder_answers set created_at = created_at - interval '3 days' where user_id = pg_temp.u(48);
select pg_temp.check('M7 (as #2408) 3 days late after answering on the due day: not on the call page; the open card is the safety net',
  not exists (select 1 from private.silent_late_borrowers() s where s.loan_id = pg_temp.l(79))
  and (select handled_at is null from public.reminder_answers where user_id = pg_temp.u(48)));

-- ── Call page: a borrower who moved is "late, no reply" only 3 days after the NEW date; a chat tap before the due
--    day does not hide them ─────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.check('Rae taps "I need more days" in the chat on her due day (she can move: the link)',
  public.answer_reminder_from_chat(pg_temp.u(30), 'more_days', 'messenger') @> '{"status": "saved", "can_move": true}');
select pg_temp.check('Rae moves 2 days', pg_temp.mv(30, pg_temp.l(60), 2)->>'status' = 'moved');
-- Four days pass (both dates go back 4 days, and so does her tap): the old date is 4 days ago, the new one 2
update public.loans set due_date = due_date - interval '4 days' where id = pg_temp.l(60);
update public.reminder_answers set created_at = created_at - interval '4 days' where user_id = pg_temp.u(30);
select pg_temp.check('call page: 4 days after the OLD date, 2 after the new = not listed',
  not exists (select 1 from private.silent_late_borrowers() s where s.loan_id = pg_temp.l(60)));
update public.loans set due_date = due_date - interval '1 day' where id = pg_temp.l(60);
update public.reminder_answers set created_at = created_at - interval '1 day' where user_id = pg_temp.u(30);
select pg_temp.check('M7 call page: 3 days after the NEW date, silent since = listed (her tap came before the new due day)', exists (select 1 from private.silent_late_borrowers() s
  where s.loan_id = pg_temp.l(60) and s.days_late = 3));

-- ── M9: the person page (admins only) ─────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user(7);
select pg_temp.check('M9 admin: Ana''s two moves, oldest first, with the day the reminders name', public.admin_loan_due_moves(pg_temp.u(1)) @>
  jsonb_build_array(jsonb_build_object('loan_id', pg_temp.l(1), 'days', 3, 'reason', 'pay_late', 'to', pg_temp.today() + 5, 'move_no', 1, 'max_moves', 2),
                    jsonb_build_object('loan_id', pg_temp.l(1), 'days', 7, 'reason', 'emergency', 'to', pg_temp.today() + 12, 'move_no', 2))
  and jsonb_array_length(public.admin_loan_due_moves(pg_temp.u(1))) = 2, public.admin_loan_due_moves(pg_temp.u(1))::text);
select pg_temp.check('M9 admin: someone who never moved = []', public.admin_loan_due_moves(pg_temp.u(5)) = '[]'::jsonb);
select pg_temp.as_user(1);
select pg_temp.check('M9 not an admin: refused', pg_temp.raises(format('select public.admin_loan_due_moves(%L)', pg_temp.u(1)), '42501'));

-- ── V1: only the server writes due_moved_days (the app has table INSERT and UPDATE on loans) ───────────────────────
grant usage on schema public to authenticated;
grant select, insert, update on public.loans to authenticated;
grant select, insert, update, delete on public.loan_extensions to authenticated;
select pg_temp.as_user(4);
select pg_temp.as_app(format($q$insert into public.loans (id, borrower_user_id, loan_status, repayment_status, total_repayment_amount, repaid_amount,
  due_date, is_test, due_moved_days) values (%L, %L, 'Requested', 'Unpaid', 30, 0, %L, false, 30)$q$, pg_temp.l(81), pg_temp.u(4), pg_temp.d(30)));
select pg_temp.check('V1 a loan request from the app with due_moved_days 30: stored as 0',
  (select due_moved_days = 0 from public.loans where id = pg_temp.l(81)));
select pg_temp.check('V1 so its reward start is the plain rule''s (no head start)',
  pg_temp.reward_from(pg_temp.l(81)) = pg_temp.live_reward_from(pg_temp.l(81)));
select pg_temp.as_app(format('update public.loans set due_moved_days = 30 where id = %L', pg_temp.l(1)));
select pg_temp.as_app(format('update public.loans set due_moved_days = 0 where id = %L', pg_temp.l(4)));
select pg_temp.check('V1 an update from the app keeps the old value (up or down)',
  (select due_moved_days = 10 from public.loans where id = pg_temp.l(1)) and (select due_moved_days = 2 from public.loans where id = pg_temp.l(4)));
select pg_temp.as_user(46);
select pg_temp.as_app(format('select public.move_my_due_date(%L, %L, %L, %L)', pg_temp.l(76), pg_temp.due_on(pg_temp.l(76)) + 1, 'other', pg_temp.due_on(pg_temp.l(76))));
select pg_temp.check('V1 the move itself, called by the app (role authenticated): still writes it (2 + 1)',
  (select due_moved_days = 3 from public.loans where id = pg_temp.l(76)) and pg_temp.moves(pg_temp.l(76)) = 2);
select pg_temp.check('V1 the server (service role / SQL) is not touched by the guard',
  (select pg_get_functiondef('app_private.keep_due_moved_days()'::regprocedure) like '%current_user in (''authenticated'', ''anon'')%')
  and exists (select 1 from pg_trigger where tgname = 'trg_keep_loan_due_moved_days' and tgrelid = 'public.loans'::regclass and tgtype & 2 = 2
              and tgtype & 4 = 4 and tgtype & 16 = 16));

-- ── V7: a borrower's extension rows are written by the move only ──────────────────────────────────────────────────
select pg_temp.as_user(7);
select pg_temp.check('V7 the app cannot add a borrower row (an admin''s session included)', pg_temp.app_raises(format($q$insert into public.loan_extensions
  (loan_id, extended_by, previous_due_date, new_due_date, days_extended, source) values (%L, %L, now(), now() + interval '1 day', 1, 'borrower')$q$,
  pg_temp.l(60), pg_temp.u(7)), '42501'));
select pg_temp.check('V7 nor delete one', pg_temp.app_raises(format('delete from public.loan_extensions where loan_id = %L and source = %L', pg_temp.l(1), 'borrower'), '42501')
  and pg_temp.moves(pg_temp.l(1)) = 2);
select pg_temp.check('V7 nor change one', pg_temp.app_raises(format('update public.loan_extensions set days_extended = 1 where loan_id = %L and source = %L', pg_temp.l(1), 'borrower'), '42501'));
select pg_temp.check('V7 nor turn a team row into one', pg_temp.app_raises(format('update public.loan_extensions set source = %L where loan_id = %L', 'borrower', pg_temp.l(70)), '42501')
  and pg_temp.moves(pg_temp.l(70)) = 1);
select pg_temp.as_app(format($q$insert into public.loan_extensions (loan_id, extended_by, previous_due_date, new_due_date, days_extended, reason)
  values (%L, %L, now(), now() + interval '1 day', 1, 'v7 team row')$q$, pg_temp.l(60), pg_temp.u(7)));
select pg_temp.as_app(format('delete from public.loan_extensions where reason = %L', 'v7 team row'));
select pg_temp.check('V7 team rows from the app: added and deleted as before', not exists (select 1 from public.loan_extensions where reason = 'v7 team row')
  and (select count(*) from public.loan_extensions where loan_id = pg_temp.l(60) and source = 'team') = 0);

-- ── V6: whole days on the loan's clock; rewards undo exactly that ────────────────────────────────────────────────
create or replace function pg_temp.rdd(p_due timestamptz, p_tz text, p_days int) returns timestamptz language sql as $$
  select app_private.loan_reward_due_date(jsonb_populate_record(null::public.loans,
    jsonb_build_object('due_date', p_due, 'due_timezone', p_tz, 'due_moved_days', p_days))) $$;
select pg_temp.check('V6 Los Angeles, 5 days back across the clock change of 14 March 2027: midnight there stays midnight (08:00 UTC, not 07:00)',
  pg_temp.rdd('2027-03-16 07:00:00+00', 'America/Los_Angeles', 5) = '2027-03-11 08:00:00+00'::timestamptz);
select pg_temp.check('V6 Manila (no clock change): 3 days = 72 hours, time kept', pg_temp.rdd('2026-12-23 16:00:00+00', 'Asia/Manila', 3) = '2026-12-20 16:00:00+00'::timestamptz
  and pg_temp.rdd('2026-12-23 16:00:00+00', null, 3) = '2026-12-20 16:00:00+00'::timestamptz);
select pg_temp.check('V6 nothing moved (0 or null): the due date itself', pg_temp.rdd('2027-03-10 07:00:00+00', 'America/Los_Angeles', 0) = '2027-03-10 07:00:00+00'::timestamptz
  and pg_temp.rdd('2027-03-10 07:00:00+00', 'America/Los_Angeles', null) = '2027-03-10 07:00:00+00'::timestamptz);
select pg_temp.check('V6 the move adds days the same way (the exact undo), so the reward date is the date before the move',
  pg_get_functiondef('public.move_my_due_date(uuid, date, text, date)'::regprocedure)
    like '%v_new := ((v_loan.due_date at time zone v_tz) + make_interval(days => v_days)) at time zone v_tz;%'
  and (('2027-03-11 08:00:00+00'::timestamptz at time zone 'America/Los_Angeles') + make_interval(days => 5)) at time zone 'America/Los_Angeles'
      = '2027-03-16 07:00:00+00'::timestamptz
  and pg_temp.rdd((('2027-03-11 08:00:00+00'::timestamptz at time zone 'America/Los_Angeles') + make_interval(days => 5)) at time zone 'America/Los_Angeles',
                  'America/Los_Angeles', 5) = '2027-03-11 08:00:00+00'::timestamptz);
select pg_temp.check('V6 every borrower move so far: loan_reward_due_date = the due date before the first move',
  (select bool_and(app_private.loan_reward_due_date(l) = (select e.previous_due_date from public.loan_extensions e
                                                          where e.loan_id = l.id and e.source = 'borrower' order by e.created_at limit 1))
     from public.loans l where l.due_moved_days > 0 and l.id <> pg_temp.l(60)  -- Rae's dates were shifted by hand above
      and not exists (select 1 from public.loan_extensions t where t.loan_id = l.id and t.source = 'team')));

-- ── W4: the team moved it after the sheet loaded: 'changed', not "already moved" ─────────────────────────────────
insert into public.users (id, username, display_name, market, is_test) values
  (pg_temp.u(50), 'kim', 'Kim Sy', 'PH', false),        -- the team moves her date while her sheet is open
  (pg_temp.u(51), 'lou', 'Lou Ang', 'PH', false);       -- a loan zone Postgres does not know
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, total_repayment_amount, repaid_amount, due_date, due_timezone, is_test) values
  (pg_temp.l(82), pg_temp.u(50), 'Lent', 'Unpaid', 30, 0, pg_temp.d(2), null, false),
  (pg_temp.l(83), pg_temp.u(51), 'Lent', 'Unpaid', 30, 0, pg_temp.d(2), 'Mars/Base', false);
select pg_temp.due_on(pg_temp.l(82)) as kseen \gset
insert into public.loan_extensions (loan_id, extended_by, previous_due_date, new_due_date, days_extended, reason)
values (pg_temp.l(82), pg_temp.u(7), pg_temp.d(2), pg_temp.d(3), 1, 'w4 asked on a call');
update public.loans set due_date = pg_temp.d(3) where id = pg_temp.l(82);
select pg_temp.as_user(50);
select public.move_my_due_date(pg_temp.l(82), :'kseen'::date + 3, 'other', :'kseen'::date) as m \gset
select pg_temp.check('W4 the team moved it meanwhile: changed (not "already"), the real due day, nothing moved',
  (:'m'::jsonb) @> jsonb_build_object('status', 'changed', 'due_on', :'kseen'::date + 1)
  and pg_temp.moves(pg_temp.l(82)) = 0 and (select due_moved_days = 0 from public.loans where id = pg_temp.l(82)), :'m');
select pg_temp.check('W4 then her own move from the fresh sheet: moved', pg_temp.mv(50, pg_temp.l(82), 2)->>'status' = 'moved');
select pg_temp.as_user(50);
select pg_temp.check('W4 a second tap after her own move: already',
  public.move_my_due_date(pg_temp.l(82), :'kseen'::date + 3, 'other', :'kseen'::date + 1)->>'status' = 'already' and pg_temp.moves(pg_temp.l(82)) = 1);

-- ── W5: a loan zone Postgres does not know reads as Manila (as is_usable_timezone does elsewhere), never an error ──
select pg_temp.as_user(51);
select pg_temp.check('W5 unknown zone: the card state still answers, with the move offered on the Manila day',
  public.reminder_answer_state()->'moves'->pg_temp.l(83)::text @> jsonb_build_object('due_on', (pg_temp.d(2) at time zone 'Asia/Manila')::date),
  public.reminder_answer_state()::text);
select pg_temp.check('W5 unknown zone: the check says ok', app_private.due_move_check(pg_temp.u(51), pg_temp.l(83))->>'status' = 'ok');
select public.move_my_due_date(pg_temp.l(83), (pg_temp.d(2) at time zone 'Asia/Manila')::date + 2, 'other', (pg_temp.d(2) at time zone 'Asia/Manila')::date) as m \gset
select pg_temp.check('W5 unknown zone: the move works on the Manila clock (2 days = 48 hours)',
  (:'m'::jsonb)->>'status' = 'moved' and (select due_date = pg_temp.d(2) + interval '2 days' and due_moved_days = 2 from public.loans where id = pg_temp.l(83)), :'m');
select pg_temp.check('W5 unknown zone: the reward date is the Manila undo', pg_temp.rdd('2026-12-23 16:00:00+00', 'Mars/Base', 3) = '2026-12-20 16:00:00+00'::timestamptz
  and (select app_private.loan_reward_due_date(l) = pg_temp.d(2) from public.loans l where l.id = pg_temp.l(83)));
select pg_temp.check('W5 the team line and the person page read it too', (select public.due_move_card(e.id)->>'to' from public.loan_extensions e
  where e.loan_id = pg_temp.l(83) and e.source = 'borrower') = ((pg_temp.d(2) + interval '2 days') at time zone 'Asia/Manila')::date::text);

-- ── W1: the last-four-days full step (20261215100000, not on live) ───────────────────────────────────────────────
select pg_temp.check('W1 where 20261215100000 is not applied (as on live): loan_full_from_at is not created by this file',
  to_regprocedure('app_private.loan_full_from_at(public.loans)') is null);

-- ── Who can call what ─────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.check('the app can move; signed-out visitors cannot',
  has_function_privilege('authenticated', 'public.move_my_due_date(uuid, date, text, date)', 'execute')
  and not has_function_privilege('anon', 'public.move_my_due_date(uuid, date, text, date)', 'execute'));
select pg_temp.check('the team line facts: server only', has_function_privilege('service_role', 'public.due_move_card(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.due_move_card(uuid)', 'execute') and not has_function_privilege('anon', 'public.due_move_card(uuid)', 'execute'));
select pg_temp.check('reasons: no one outside the server reads them', not has_table_privilege('authenticated', 'public.loan_due_moves', 'select')
  and not has_table_privilege('anon', 'public.loan_due_moves', 'select')
  and (select relrowsecurity from pg_class where oid = 'public.loan_due_moves'::regclass));
select pg_temp.check('helpers: not callable from outside', not has_function_privilege('authenticated', 'app_private.due_move_offer(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.due_move_check(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.move_due_rules()', 'execute')
  and not has_function_privilege('authenticated', 'app_private.move_due_date_on(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.due_move_notify()', 'execute')
  and not has_function_privilege('anon', 'public.admin_loan_due_moves(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.loan_reward_due_date(public.loans)', 'execute'));

select name, detail from results where not ok;
select 'switch off: compared ' || count(*) || ' function results, before and after' from public.before_results;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\endif
