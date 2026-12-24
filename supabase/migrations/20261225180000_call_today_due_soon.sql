-- "Call today": the team also sees new borrowers who have to pay in the next 7 days (George 2026-12-24). In our own
-- records 18 of 24 of them who still owed 3 days before the due day missed it, and a call to them could not be saved
-- anywhere. Same buttons, same call_outcomes.
--   * New borrower = joined since 1 Nov 2026, the rule of Money -> Coming due's "contact first" (comingDueModel.ts).
--   * One row a person, soonest first. "No answer" takes them off for today, a promised day until that day has passed.
--   * private.call_queue_rows() is NOT changed: the 3 pm "calls not made", the weekly count and the follow-up helper's
--     list stay as they are.
-- Nothing here messages a borrower or moves a due date. Read by src/lib/callQueue.ts (kind 'due').

-- Stop if somebody changed these two since: this file replaces them whole.
do $guard$
declare
  v_name text;
  v_old text;
begin
  for v_name, v_old in values ('public.call_queue_list()', 'e45c466c1307788403879931c2e59240'),
                              ('public.call_queue_mark(uuid, text, date, text)', 'd11624cce138559e53f6ac8d142384e9') loop
    if not exists (select 1 from pg_proc p where p.oid = to_regprocedure(v_name)
                    and (md5(p.prosrc) = v_old or p.prosrc like '%private.call_queue_due_rows()%')) then
      raise exception '% is not the version this migration was written for', v_name;
    end if;
  end loop;
end
$guard$;

create or replace function private.call_queue_due_rows()
returns table (loan_id uuid, user_id uuid, days_left int, owed numeric, r jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  with t as (select (now() at time zone 'Asia/Manila')::date d),
  listed as materialized (select q.user_id from private.call_queue_rows() q),
  soon as (
    select l.id, l.borrower_user_id uid, l.funded_at, l.repayment_schedule schedule,
           coalesce(l.total_repayment_amount, 0) total, coalesce(l.repaid_amount, 0) repaid,
           greatest(coalesce(l.total_repayment_amount, 0) - coalesce(l.repaid_amount, 0), 0) owed,
           n.due_on, n.due_on - (now() at time zone coalesce(nullif(l.due_timezone, ''), 'Asia/Manila'))::date days_left
      from public.loans l
      join public.users u on u.id = l.borrower_user_id
     cross join lateral (select app_private.loan_next_due_on(l.id) due_on) n
     where l.loan_status = 'Lent' and l.repayment_status in ('Unpaid', 'Partial') and l.refunded_at is null
       and not coalesce(l.is_test, false) and not coalesce(u.is_test, false) and coalesce(u.market, '') <> 'ID'
       and u.created_at >= timestamptz '2026-11-01 00:00:00+08'
       -- Our own team, and one loan George pays himself: NOT_COUNTED in moneyForecastModel.ts.
       and left(u.id::text, 8) not in ('56c16e1c', '57c83280', '866534c9', 'fc6f633e', '023a2836')
  ),
  one as (
    select distinct on (s.uid) s.*
      from soon s
     where s.owed > 0 and s.days_left between 0 and 7
       and not exists (select 1 from listed q where q.user_id = s.uid)
     order by s.uid, s.days_left, s.owed desc, s.id
  ),
  taps as (
    select one.uid, count(*)::int tried,
           bool_or(o.outcome = 'no_answer' and (o.created_at at time zone 'Asia/Manila')::date = t.d) no_answer_today,
           (array_agg(o.promised_on order by o.created_at desc, o.id desc) filter (where o.outcome = 'reached'))[1] promised_on
      from one
      join public.call_outcomes o on o.user_id = one.uid and o.created_at >= one.funded_at
     cross join t
     where o.outcome in ('reached', 'no_answer', 'wrong_number')
     group by one.uid
  ),
  w as (
    select one.*, coalesce(tp.tried, 0) tried, tp.promised_on, app_private.call_number_wrong_at(one.uid) is not null wrong
      from one
     cross join t
      left join taps tp on tp.uid = one.uid
     where not coalesce(tp.no_answer_today, false) and (tp.promised_on is null or tp.promised_on < t.d)
  )
  select w.id, w.uid, w.days_left, w.owed, jsonb_build_object(
           -- They gave a day, it passed, and the loan is not late yet: the page's "promised 26 Dec".
           'kind', case when w.promised_on is null then 'due' else 'promised' end,
           'loan_id', w.id, 'user_id', w.uid, 'name', app_private.reminder_name(w.uid), 'username', u.username, 'owed', w.owed,
           'days_late', 0, 'due_on', w.due_on, 'days_left', w.days_left,
           'phone', case when w.wrong then null else app_private.call_phone(w.uid) end, 'phone_wrong', w.wrong,
           'night', coalesce(u.reach ->> 'awake' = 'night', false), 'prefer', u.reach ->> 'prefer',
           'messenger', u.messenger_verified_at is not null and u.messenger_psid is not null,
           'whatsapp', u.whatsapp_verified_at is not null, 'tried', w.tried, 'promised_on', w.promised_on,
           'total', w.total, 'repaid', w.repaid, 'schedule', w.schedule,
           'discount_amount', d.amount, 'discount_state', d.state)
    from w
    join public.users u on u.id = w.uid
    left join public.loan_fee_discounts d on d.loan_id = w.id;
$$;
revoke all on function private.call_queue_due_rows() from public, anon, authenticated, service_role;

-- As in 20261220200000_call_queue.sql, plus the team's rows.
create or replace function public.call_queue_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rows jsonb;
  v_over_30 int;
begin
  if not app_private.call_page_allowed() then return jsonb_build_object('allowed', false, 'on', false, 'rows', '[]'::jsonb); end if;
  if not app_private.call_queue_on() then return jsonb_build_object('allowed', true, 'on', false, 'rows', '[]'::jsonb); end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'kind', case r.kind when 1 then 'asked' when 2 then 'promised' else 'silent' end,
           'loan_id', r.loan_id, 'user_id', r.user_id, 'name', r.name, 'username', r.username, 'owed', r.owed,
           'days_late', r.days_late, 'due_on', r.due_on, 'phone', r.phone, 'phone_wrong', r.phone_wrong, 'night', r.night,
           'prefer', r.prefer, 'messenger', r.messenger, 'whatsapp', r.whatsapp, 'tried', r.tried, 'promised_on', r.promised_on,
           'total', r.total, 'repaid', r.repaid, 'schedule', r.schedule,
           'discount_amount', r.discount_amount, 'discount_state', r.discount_state) order by r.ordinality), '[]'::jsonb)
    into v_rows
    from private.call_queue_rows() with ordinality r;
  select count(*)::int into v_over_30 from private.silent_late_borrowers() s
   where s.days_late > 30
     and not exists (select 1 from jsonb_array_elements(v_rows) x where x ->> 'user_id' = s.user_id::text);
  -- The team only: new borrowers who have to pay in the next 7 days, before "late, no reply". A follow-up helper keeps
  -- her own list (followup_call_list calls this function as her).
  if app_private.is_moodeng_admin() then
    select coalesce(jsonb_agg(a.r order by a.place, a.n), '[]'::jsonb)
      into v_rows
      from (select x.r, case when x.r ->> 'kind' in ('asked', 'promised') then 1 else 4 end place, x.n
              from jsonb_array_elements(v_rows) with ordinality x (r, n)
            union all
            select s.r, case when s.r ->> 'kind' = 'promised' then 2 else 3 end,
                   row_number() over (order by s.days_left, s.owed desc, s.user_id)
              from private.call_queue_due_rows() s) a;
  end if;
  return jsonb_build_object('allowed', true, 'on', true, 'rows', v_rows, 'over_30', v_over_30);
end;
$$;

-- As in 20261221140000_followup_calls_due.sql, plus one line: a tap on one of the team's rows is allowed.
create or replace function public.call_queue_mark(p_loan uuid, p_outcome text, p_promised_on date default null, p_note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_test boolean;
  v_market text;
  v_open boolean;
  v_phone text;
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 300), '');
begin
  if not app_private.call_page_allowed() then raise exception 'not allowed' using errcode = '42501'; end if;
  if not app_private.call_queue_on() then return 'off'; end if;
  if p_outcome is null or p_outcome not in ('reached', 'no_answer', 'wrong_number')
     or (p_outcome = 'reached' and (p_promised_on is null or p_promised_on < v_today or p_promised_on > v_today + 60))
     or (p_outcome <> 'reached' and p_promised_on is not null) then
    raise exception 'bad tap' using errcode = '22023';
  end if;
  select l.borrower_user_id, coalesce(l.is_test, false), u.market, l.loan_status = 'Lent' and l.repayment_status in ('Unpaid', 'Partial')
    into v_uid, v_test, v_market, v_open
    from public.loans l join public.users u on u.id = l.borrower_user_id
   where l.id = p_loan;
  if v_uid is null or v_test or v_market = 'ID' then raise exception 'not on the call list' using errcode = 'P0002'; end if;
  if not v_open then return 'closed'; end if;
  if not exists (select 1 from private.call_queue_rows() r where r.loan_id = p_loan)
     -- A follow-up helper's "due" rows (20261221140000): only a helper has any.
     and not exists (select 1 from app_private.followup_due_loans(auth.uid()) d where d.loan_id = p_loan)
     -- The team's own "due soon" rows (20261225180000).
     and not (app_private.is_moodeng_admin() and exists (select 1 from private.call_queue_due_rows() s where s.loan_id = p_loan))
     and not exists (select 1 from public.call_outcomes o where o.loan_id = p_loan and o.outcome <> 'number_right'
                      and (o.created_at at time zone 'Asia/Manila')::date = v_today) then
    raise exception 'not on the call list' using errcode = 'P0002';
  end if;
  if p_outcome = 'wrong_number' then
    -- Only a number we would call, and only once (a marked row shows no number).
    v_phone := app_private.call_phone(v_uid);
    if v_phone is null or app_private.call_number_wrong_at(v_uid) is not null then raise exception 'bad tap' using errcode = '22023'; end if;
  end if;
  insert into public.call_outcomes (loan_id, user_id, called_by, outcome, promised_on, phone, note)
  values (p_loan, v_uid, auth.uid(), p_outcome, p_promised_on, v_phone, v_note);
  if p_outcome = 'reached' then
    update public.reminder_answers set handled_at = now(), handled_by = 'call page'
     where user_id = v_uid and answer = 'call' and handled_at is null;
  elsif p_outcome = 'wrong_number' then
    perform private.call_queue_post('☎️ Wrong number: ' || app_private.reminder_name(v_uid)
      || '. Ask for a new number on Messenger: https://moodeng.app/admin/user/' || v_uid);
  end if;
  return 'saved';
end;
$$;
