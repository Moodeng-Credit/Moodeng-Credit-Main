-- Tests for 20261220150000_move_due_date.sql ("Move my due date"). Run with supabase/tests/move_due_date.sh:
--   1. reminder_answers.test.sql (stand-ins) + move_due_date_base.sql (live definitions of the due-date rules)
--   2. 20261220110000, 20261220130000, 20261220140000
--   3. this file with -v capture=1: the made-up people below, and what every re-created function returns BEFORE
--   4. 20261220150000 twice, then this file: the checks. Expected last line "N/N passed".
-- Made-up people and numbers only. Dates are relative to today in Manila.
\set ON_ERROR_STOP 1
create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.l(n int) returns uuid language sql immutable as $$ select ('10000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create or replace function pg_temp.sw(p_key text, p_value text) returns void language sql as $$
  insert into public.telegram_bot_settings (key, value) values (p_key, p_value) on conflict (key) do update set value = excluded.value $$;
create or replace function pg_temp.as_user(n int) returns void language sql as $$ select set_config('request.jwt.claim.sub', coalesce(pg_temp.u(n)::text, ''), false) $$;
create or replace function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Asia/Manila')::date $$;
create or replace function pg_temp.d(n int) returns timestamptz language sql as $$ select ((pg_temp.today() + n)::timestamp at time zone 'UTC') $$;
-- What every re-created function returns for every person, with the switch as it is now. The chat taps are undone.
create or replace function pg_temp.snapshot() returns table(k text, v text) language plpgsql as $$
declare
  r record;
  a text;
begin
  for r in select id from public.users order by id loop
    perform set_config('request.jwt.claim.sub', r.id::text, false);
    k := 'state ' || r.id; v := public.reminder_answer_state()::text; return next;
    k := 'warning ' || r.id; v := public.my_extension_warning()::text; return next;
    foreach a in array array['more_days', 'call', 'will_pay'] loop
      k := 'chat ' || a || ' ' || r.id;
      begin
        v := public.answer_reminder_from_chat(r.id, a, 'messenger')::text;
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
  (pg_temp.u(36), 'xia', 'Xia Go', 'PH', false);        -- refunded
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, total_repayment_amount, repaid_amount, due_date, due_timezone, is_test) values
  (pg_temp.l(60), pg_temp.u(30), 'Lent', 'Unpaid', 30, 0, pg_temp.d(0), null, false),
  (pg_temp.l(61), pg_temp.u(31), 'Lent', 'Unpaid', 40, 0, pg_temp.d(1) + interval '16 hours', 'Asia/Manila', false),
  (pg_temp.l(62), pg_temp.u(32), 'Lent', 'Partial', 50, 10, pg_temp.d(1), null, false),
  (pg_temp.l(63), pg_temp.u(33), 'Lent', 'Unpaid', 60, 0, pg_temp.d(1), null, false),
  (pg_temp.l(64), pg_temp.u(34), 'Lent', 'Unpaid', 60, 0, pg_temp.d(1), null, false),
  (pg_temp.l(65), pg_temp.u(35), 'Lent', 'Unpaid', 30, 0, pg_temp.d(1), null, false),
  (pg_temp.l(66), pg_temp.u(36), 'Lent', 'Unpaid', 30, 0, pg_temp.d(1), null, false);
update public.loans set vault_address = '0x0000000000000000000000000000000000000001' where id = pg_temp.l(63);
update public.loans set repayment_plan_note = 'pays 20 a week' where id = pg_temp.l(64);
update public.loans set refunded_at = now() where id = pg_temp.l(66);
-- Uma: the team moved her date yesterday by one day and showed the one-time warning card
insert into public.loan_extensions (loan_id, extended_by, previous_due_date, new_due_date, days_extended, reason, created_at, borrower_warning)
values (pg_temp.l(63), pg_temp.u(7), pg_temp.d(0), pg_temp.d(1), 1, 'asked on a call', now() - interval '1 day', true);
-- Ana's payday is 3 days after her due day
update public.users set payday_days = array[extract(day from pg_temp.today() + 5)::smallint] where id = pg_temp.u(1);
create table public.before_results as select * from pg_temp.snapshot();
create table public.before_defs as
  select f, pg_get_functiondef(f::regprocedure) d
    from unnest(array['public.reminder_answer_state()', 'public.answer_reminder_from_chat(uuid, text, text)', 'public.my_extension_warning()']) f;
\else
create temp table results (name text, ok boolean, detail text);
create or replace function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into results values (p_name, coalesce(p_ok, false), p_detail) $$;
create or replace function pg_temp.due_on(p_loan uuid) returns date language sql as $$ select (due_date at time zone 'UTC')::date from public.loans where id = p_loan $$;
create or replace function pg_temp.mv(p_user int, p_loan uuid, p_days int, p_reason text default 'pay_late') returns jsonb language sql as $$
  select pg_temp.as_user(p_user); select public.move_my_due_date(p_loan, pg_temp.due_on(p_loan) + p_days, p_reason) $$;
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
create or replace function pg_temp.day_end(p_loan uuid) returns timestamptz language sql as $$
  select app_private.loan_past_due_at(l) from public.loans l where l.id = p_loan $$;

-- ── Switch off: nothing differs anywhere ──────────────────────────────────────────────────────────────────────────
select pg_temp.check('order: the migration ran (source column, all functions)',
  to_regprocedure('public.move_my_due_date(uuid, date, text)') is not null and to_regclass('public.loan_due_moves') is not null);
select pg_temp.check('old extensions are the team''s', (select bool_and(source = 'team') from public.loan_extensions));
select pg_temp.check('switch missing: every re-created function returns exactly what it did before', pg_temp.diff() = '', pg_temp.diff());
select pg_temp.check('switch missing: compared ' || (select count(*) from public.before_results) || ' results', (select count(*) from public.before_results) > 100);
-- The re-created bodies are the old ones plus only the marked additions (so the branches the snapshot did not reach,
-- e.g. reminder_answers off or test, are unchanged too).
create or replace function pg_temp.strip(p text) returns text language sql as $$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(p,
    E'\\n *-- "Move my due date" \\(switch move_due_date\\).*?else ''\\{\\}''::jsonb end', '', 'g'),
    E'\\n *-- due_date is the borrower''s calendar day at midnight UTC\\.', '', 'g'),
    E'\\n *and not exists \\(select 1 from public\\.loan_extensions b where b\\.loan_id = e\\.loan_id and b\\.source = ''borrower'' and b\\.created_at > e\\.created_at\\)', '', 'g'),
    E'\\n *-- [^\\n]*', '', 'g') $$;
select pg_temp.check('body: ' || b.f || ' = the old one + the move lines only',
  pg_temp.strip(b.d) = pg_temp.strip(pg_get_functiondef(b.f::regprocedure)) and b.d <> pg_get_functiondef(b.f::regprocedure),
  pg_temp.strip(pg_get_functiondef(b.f::regprocedure)))
  from public.before_defs b;
select pg_temp.check('switch missing: a move is refused as off', pg_temp.mv(1, pg_temp.l(1), 3) = '{"status": "off"}'::jsonb);
select pg_temp.sw('move_due_date', 'off');
select pg_temp.check('switch off: the same', pg_temp.diff() = '', pg_temp.diff());
select pg_temp.check('switch off: a move is refused as off', pg_temp.mv(1, pg_temp.l(1), 3)->>'status' = 'off');
select pg_temp.sw('move_due_date', 'garbage');
select pg_temp.check('switch garbage: the same', pg_temp.diff() = '' and pg_temp.mv(1, pg_temp.l(1), 3)->>'status' = 'off', pg_temp.diff());
select pg_temp.sw('move_due_date', 'test');
select pg_temp.check('switch test: everyone but test accounts gets exactly what they did before',
  (select count(*) from public.before_results b left join pg_temp.snapshot() a on a.k = b.k
    where a.v is distinct from b.v and b.k not like '%' || pg_temp.u(3)::text) = 0, pg_temp.diff());
select pg_temp.check('switch test: a normal account is off', pg_temp.mv(1, pg_temp.l(1), 3)->>'status' = 'off');
select pg_temp.as_user(3);
select pg_temp.check('switch test: a test account can move', public.reminder_answer_state()->'moves' ? pg_temp.l(30)::text, public.reminder_answer_state()::text);
select pg_temp.check('nothing was written while off', (select count(*) from public.loan_extensions where source = 'borrower') = 0
  and (select count(*) from public.loan_due_moves) = 0 and pg_temp.due_on(pg_temp.l(1)) = pg_temp.today() + 2);

-- ── Refused ───────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.sw('move_due_date', 'on');
select set_config('request.jwt.claim.sub', '', false);
select pg_temp.check('signed out: refused', pg_temp.raises(format('select public.move_my_due_date(%L, %L, %L)', pg_temp.l(1), pg_temp.today() + 4, 'pay_late'), '42501'));
select pg_temp.as_user(4);
select pg_temp.check('someone else''s loan: refused', pg_temp.raises(format('select public.move_my_due_date(%L, %L, %L)', pg_temp.l(1), pg_temp.today() + 4, 'pay_late'), '42501'));
select pg_temp.check('no such loan: refused', pg_temp.raises(format('select public.move_my_due_date(%L, %L, %L)', pg_temp.l(999), pg_temp.today() + 4, 'pay_late'), '42501'));
select pg_temp.as_user(1);
select pg_temp.check('bad answer refused: ' || coalesce(r, 'no reason') || coalesce(' ' || dd::text, ' no day'),
  pg_temp.raises(format('select public.move_my_due_date(%L, %L, %L)', pg_temp.l(1), dd, r), '22023'))
  from (values ('sick', pg_temp.today() + 4), (null, pg_temp.today() + 4), ('pay_late', null::date), ('', pg_temp.today() + 4)) t(r, dd);
select pg_temp.check('closed: ' || what, pg_temp.mv(who, pg_temp.l(n), 2)->>'status' = 'closed', pg_temp.mv(who, pg_temp.l(n), 2)::text)
  from (values ('paid', 1, 3), ('two payments', 1, 6), ('Indonesia', 2, 20), ('a plan set by hand', 34, 64), ('refunded', 36, 66)) t(what, who, n);
select pg_temp.check('late: the due day is over (2 days)', pg_temp.mv(1, pg_temp.l(7), 2)->>'status' = 'late');
select pg_temp.check('late: 5 days, Manila time zone set', pg_temp.mv(5, pg_temp.l(5), 2)->>'status' = 'late');
select pg_temp.check('too far: ' || n || ' day(s)', pg_temp.mv(1, pg_temp.l(1), n) = jsonb_build_object('status', 'too_far',
    'from', pg_temp.today() + 3, 'to', pg_temp.today() + 9))
  from unnest(array[-1, 0, 8, 30]) n;
select pg_temp.check('refusals wrote nothing', (select count(*) from public.loan_extensions where source = 'borrower') = 0
  and (select count(*) from public.loan_due_moves) = 0 and pg_temp.due_on(pg_temp.l(1)) = pg_temp.today() + 2);

-- ── What the card is told ─────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user(1);
select public.reminder_answer_state() as s \gset
select pg_temp.check('state: Ana can move her loan due in 2 days, 1..7 days, 2 moves, payday marked',
  (:'s'::jsonb)->'moves'->pg_temp.l(1)::text = jsonb_build_object('loan_id', pg_temp.l(1), 'due_on', pg_temp.today() + 2,
    'from', pg_temp.today() + 3, 'to', pg_temp.today() + 9, 'left', 2, 'owed', 60, 'payday', pg_temp.today() + 5), :'s');
select pg_temp.check('state: the loan due in 10 days can be moved too (the card shows only in its window)', (:'s'::jsonb)->'moves' ? pg_temp.l(2)::text);
select pg_temp.check('state: not the late, paid or two-payment loans', not ((:'s'::jsonb)->'moves' ?| array[pg_temp.l(3)::text, pg_temp.l(6)::text, pg_temp.l(7)::text]));
select pg_temp.check('state: everything else as before', (:'s'::jsonb) - 'moves' = (select v::jsonb from public.before_results where k = 'state ' || pg_temp.u(1)));
select pg_temp.as_user(32);
select pg_temp.check('state: no payday known = payday null', public.reminder_answer_state()->'moves'->pg_temp.l(62)::text->'payday' = 'null'::jsonb
  and (public.reminder_answer_state()->'moves'->pg_temp.l(62)::text->>'owed')::numeric = 40);
select pg_temp.as_user(4);
select pg_temp.check('state: due today can still be moved (not late until the day ends)', public.reminder_answer_state()->'moves' ? pg_temp.l(4)::text);
select pg_temp.as_user(2);
select pg_temp.check('state: Indonesia has no moves', not (public.reminder_answer_state()->'moves' ? pg_temp.l(20)::text));

-- ── Moved ─────────────────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.as_user(1);
select public.answer_reminder(pg_temp.l(1), 'more_days', 5, 'pay_late') as r \gset
select pg_temp.check('setup: Ana also asked for more days the old way', :'r' = 'saved');
select due_date as old_due from public.loans where id = pg_temp.l(1) \gset
delete from net.calls;
select pg_temp.mv(1, pg_temp.l(1), 3, 'pay_late') as m \gset
select pg_temp.check('moved: 3 days, 1 move left, owed unchanged', :'m'::jsonb = jsonb_build_object('status', 'moved', 'due_on', pg_temp.today() + 5,
  'days', 3, 'moves_left', 1, 'owed', 60), :'m');
select pg_temp.check('moved: the due date is 3 days later, same time of day', (select due_date from public.loans where id = pg_temp.l(1)) = :'old_due'::timestamptz + interval '3 days');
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
select pg_temp.check('team line facts', public.due_move_card(:'move_id'::uuid) - 'id' - 'user_id' - 'loan_id' = jsonb_build_object('name', 'Ana R.',
  'from', pg_temp.today() + 2, 'to', pg_temp.today() + 5, 'days', 3, 'reason', 'pay_late', 'move_no', 1, 'max_moves', 2,
  'credit_line', false, 'chain_due_on', null), public.due_move_card(:'move_id'::uuid)::text);
select pg_temp.check('a second tap on the same day: already, nothing new', pg_temp.mv(1, pg_temp.l(1), 0)->>'status' = 'already'
  and pg_temp.moves(pg_temp.l(1)) = 1 and pg_temp.due_on(pg_temp.l(1)) = pg_temp.today() + 5);
select pg_temp.as_user(1);
select pg_temp.check('state after a move: 1 left, from the new date, 7 days (3 of 14 used)',
  public.reminder_answer_state()->'moves'->pg_temp.l(1)::text @> jsonb_build_object('due_on', pg_temp.today() + 5, 'from', pg_temp.today() + 6,
    'to', pg_temp.today() + 12, 'left', 1), public.reminder_answer_state()->'moves'->>pg_temp.l(1)::text);
select pg_temp.check('second move: 7 days, none left', pg_temp.mv(1, pg_temp.l(1), 7, 'emergency') @> '{"status": "moved", "days": 7, "moves_left": 0}');
select pg_temp.check('third move: used up', pg_temp.mv(1, pg_temp.l(1), 1)->>'status' = 'used_up' and pg_temp.moves(pg_temp.l(1)) = 2);
select pg_temp.as_user(1);
select pg_temp.check('state: no moves left = not offered (the card shows "I need more days" again)', not (public.reminder_answer_state()->'moves' ? pg_temp.l(1)::text));
select pg_temp.check('team line: move 2 of 2', (select public.due_move_card(extension_id) @> '{"move_no": 2, "reason": "emergency", "days": 7}'
  from public.loan_due_moves where loan_id = pg_temp.l(1) and days = 7));

-- A due date at 16:00 UTC keeps its time and its time zone
select due_date as sol_due from public.loans where id = pg_temp.l(61) \gset
select pg_temp.check('16:00 UTC: moved by 2', pg_temp.mv(31, pg_temp.l(61), 2)->>'status' = 'moved');
select pg_temp.check('16:00 UTC: the same time, 2 days later, time zone kept', (select due_date = :'sol_due'::timestamptz + interval '2 days'
  and due_timezone = 'Asia/Manila' and extract(hour from due_date at time zone 'UTC') = 16 from public.loans where id = pg_temp.l(61)));

-- ── Settings ──────────────────────────────────────────────────────────────────────────────────────────────────────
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
select pg_temp.check('max days out of range = 7', (public.reminder_answer_state()->'moves'->pg_temp.l(4)::text->>'to')::date = pg_temp.today() + 7);
select pg_temp.sw('move_due_date_max_days', 'abc');
select pg_temp.check('max days not a number = 7', (public.reminder_answer_state()->'moves'->pg_temp.l(4)::text->>'to')::date = pg_temp.today() + 7);
select pg_temp.sw('move_due_date_max_moves', '0');
select pg_temp.as_user(4);
select pg_temp.check('max moves 0: nothing offered', public.reminder_answer_state()->'moves' = '{}'::jsonb);
select pg_temp.check('max moves 0: used up', pg_temp.mv(4, pg_temp.l(4), 2)->>'status' = 'used_up');
select pg_temp.sw('move_due_date_max_moves', '-3');
select pg_temp.check('max moves below 0 = 0', pg_temp.mv(4, pg_temp.l(4), 2)->>'status' = 'used_up');
select pg_temp.sw('move_due_date_max_moves', '1');
select pg_temp.as_user(4);
select pg_temp.check('max moves 1: told 1 left', (public.reminder_answer_state()->'moves'->pg_temp.l(4)::text->>'left')::int = 1);
delete from telegram_bot_settings where key like 'move_due_date_max%';

-- ── Reminders go out again for the new date, never "overdue" for the old one ─────────────────────────────────────
insert into public.loan_notifications values (pg_temp.l(4), 'due_today'), (pg_temp.l(4), 'urgent_reminder'), (pg_temp.l(4), 'final_reminder'),
  (pg_temp.l(4), 'overdue'), (pg_temp.l(4), 'team_due_today'), (pg_temp.l(4), 'funded');
insert into public.messenger_reminder_sends (loan_id, user_id, due_on, kind, contact_id, status, sent_at)
values (pg_temp.l(4), pg_temp.u(4), pg_temp.today(), 'due_today', 'psid-4', 'sent', now());
select pg_temp.check('before: Cara''s Meta reminder is "due today" for today (already sent)', exists (select 1 from private.messenger_reminder_candidates() c
  where c.loan_id = pg_temp.l(4) and c.due_on = pg_temp.today() and c.kind = 'due_today'));
select pg_temp.check('Cara moves 2 days', pg_temp.mv(4, pg_temp.l(4), 2)->>'status' = 'moved');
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

-- ── The team's one-time warning card stops once the borrower moved the date ──────────────────────────────────────
select pg_temp.as_user(33);
select pg_temp.check('warning: Uma sees the team''s warning before', public.my_extension_warning()->>'show' = 'true');
select pg_temp.check('Uma moves 2 days', pg_temp.mv(33, pg_temp.l(63), 2)->>'status' = 'moved');
select pg_temp.as_user(33);
select pg_temp.check('warning: gone after her own move', public.my_extension_warning() = '{"show": false}'::jsonb);
select pg_temp.check('credit line: the team line says the chain still counts from the first date',
  (select public.due_move_card(extension_id) @> jsonb_build_object('credit_line', true, 'chain_due_on', pg_temp.today(), 'from', pg_temp.today() + 1)
     from public.loan_due_moves where loan_id = pg_temp.l(63)));
insert into public.loan_extensions (loan_id, extended_by, previous_due_date, new_due_date, days_extended, reason, created_at, borrower_warning)
select pg_temp.l(63), pg_temp.u(7), due_date, due_date + interval '1 day', 1, 'team again', now() + interval '1 second', true from public.loans where id = pg_temp.l(63);
select pg_temp.as_user(33);
select pg_temp.check('warning: a later team warning shows again', public.my_extension_warning()->>'show' = 'true');

-- ── Chat tap: "I need more days" points to the app when the loan can be moved ─────────────────────────────────────
select pg_temp.check('chat: can move = can_move true (request still saved)', public.answer_reminder_from_chat(pg_temp.u(35), 'more_days', 'messenger')
  @> '{"status": "saved", "can_move": true}');
select pg_temp.check('chat: a late loan = no can_move', not (public.answer_reminder_from_chat(pg_temp.u(5), 'more_days', 'messenger') ? 'can_move'));
select pg_temp.check('chat: nothing in the window = no can_move', not (public.answer_reminder_from_chat(pg_temp.u(32), 'more_days', 'messenger') ? 'can_move'));
update public.reminder_answers set handled_at = now(), handled_by = 'test' where user_id = pg_temp.u(35);

-- ── Call page: a borrower who moved is "late, no reply" only 3 days after the NEW date ───────────────────────────
select pg_temp.check('Rae moves 2 days', pg_temp.mv(30, pg_temp.l(60), 2)->>'status' = 'moved');
-- Four days pass (both dates go back 4 days): the old date is 4 days ago, the new one 2
update public.loans set due_date = due_date - interval '4 days' where id = pg_temp.l(60);
select pg_temp.check('call page: 4 days after the OLD date, 2 after the new = not listed',
  not exists (select 1 from private.silent_late_borrowers() s where s.loan_id = pg_temp.l(60)));
update public.loans set due_date = due_date - interval '1 day' where id = pg_temp.l(60);
select pg_temp.check('call page: 3 days after the new date = listed', exists (select 1 from private.silent_late_borrowers() s
  where s.loan_id = pg_temp.l(60) and s.days_late = 3));

-- ── Who can call what ─────────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.check('the app can move; signed-out visitors cannot',
  has_function_privilege('authenticated', 'public.move_my_due_date(uuid, date, text)', 'execute')
  and not has_function_privilege('anon', 'public.move_my_due_date(uuid, date, text)', 'execute'));
select pg_temp.check('the team line facts: server only', has_function_privilege('service_role', 'public.due_move_card(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.due_move_card(uuid)', 'execute') and not has_function_privilege('anon', 'public.due_move_card(uuid)', 'execute'));
select pg_temp.check('reasons: no one outside the server reads them', not has_table_privilege('authenticated', 'public.loan_due_moves', 'select')
  and not has_table_privilege('anon', 'public.loan_due_moves', 'select')
  and (select relrowsecurity from pg_class where oid = 'public.loan_due_moves'::regclass));
select pg_temp.check('helpers: not callable from outside', not has_function_privilege('authenticated', 'app_private.due_move_offer(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app_private.move_due_date_on(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.due_move_notify()', 'execute'));

select name, detail from results where not ok;
select 'switch off: compared ' || count(*) || ' function results, before and after' from public.before_results;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from results;
\endif
