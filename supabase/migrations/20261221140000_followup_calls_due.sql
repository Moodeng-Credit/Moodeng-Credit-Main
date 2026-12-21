-- The follow-up helper's "Calls" tab also lists who has to pay today and in the next 2 days (George 2026-12-21: "add the
-- people who are supposed to repay today and in the next 2 days on kaye's dashboard too"). They were only on her Soon tab.
-- Needs 20261220200000_call_queue.sql and 20261220250000_followup_hidden.sql first. Run alone, stop here.
do $$
begin
  if to_regprocedure('app_private.followup_open_loans(uuid)') is null
     or to_regprocedure('public.followup_call_list()') is null
     or to_regprocedure('private.call_queue_rows()') is null then
    raise exception 'Apply 20261220200000_call_queue.sql and 20261220250000_followup_hidden.sql first';
  end if;
end $$;

-- HER page only. private.call_queue_rows() is not touched, so the team's /admin/call-today, the morning count and the
-- 15:00 nudge stay exactly as they were.
--
-- Pieces:
--   app_private.followup_due_loans(uuid)  a helper's borrowers due today, tomorrow or the day after: one loan each, from
--                                         app_private.followup_open_loans (the same people, day and days_left as her Soon
--                                         cards; hidden people, test loans and Indonesia are already out). Nobody for
--                                         someone who is not a helper.
--   app_private.followup_due_rows(uuid)   those as call rows, kind 'due' (+ days_left), without who needs no call now:
--                                         no answer today, already contacted by her today, or said they pay today or later.
--   public.followup_call_list()           re-created from 20261220250000: her list + the due rows, after "asked" and
--                                         "promised", before "late, no reply". Someone already on the list stays one row.
--   public.call_queue_mark()              re-created from 20261220200000, one condition more (marked): a helper's tap on
--                                         a due row is taken. Everything else is word for word the same.
-- A tap is copied to her contacts by the trigger of 20261220220000, as for every other row.
-- Running 20261220200000 or 20261220250000 again puts the old versions back: run this one again after it.
--
-- Safe to run twice. ROLLBACK: re-run public.followup_call_list() from 20261220250000 and public.call_queue_mark() from
--   20261220200000, then drop function if exists app_private.followup_due_rows(uuid), app_private.followup_due_loans(uuid);

create or replace function app_private.followup_due_loans(v_me uuid)
returns table (loan_id uuid, user_id uuid, due_on date, days_left integer, funded_at timestamptz)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select distinct on (o.user_id) l.id, o.user_id, o.due_on, o.days_left, o.funded_at
  from (
    select f.user_id, f.past_due_at, f.funded_at,
           -- The two expressions of her Soon cards (followup_board_for): the last day to pay on time, in the loan's timezone.
           ((f.past_due_at - interval '1 second') at time zone f.tz)::date as due_on,
           greatest(0, ((f.past_due_at - interval '1 second') at time zone f.tz)::date - (now() at time zone f.tz)::date) as days_left
    from app_private.followup_open_loans(v_me) f
    where f.is_soon
      and exists (select 1 from app_private.followup_helpers h where h.user_id = v_me)
  ) o
  join public.loans l
    on l.borrower_user_id = o.user_id
   and l.loan_status = 'Lent'
   and l.repayment_status::text in ('Unpaid', 'Partial')
   and l.refunded_at is null
   and not coalesce(l.is_test, false)
   and l.market is distinct from 'ID'
   and coalesce(l.funded_at, l.created_at) = o.funded_at
   and app_private.loan_past_due_at(l) = o.past_due_at
  where o.days_left <= 2
  order by o.user_id, o.past_due_at, l.id;
$$;
revoke all on function app_private.followup_due_loans(uuid) from public, anon, authenticated;

create or replace function app_private.followup_due_rows(v_me uuid)
returns table (user_id uuid, days_left integer, r jsonb)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  with t as (select (now() at time zone 'Asia/Manila')::date as d),
  due as (select * from app_private.followup_due_loans(v_me)),
  -- Every tap on the call pages about them since that loan was funded (hers or the team's), and her own contacts.
  touch as (
    select o.user_id, o.created_at, o.outcome, o.promised_on, false as own
    from public.call_outcomes o join due on due.user_id = o.user_id and o.created_at >= due.funded_at
    where o.outcome in ('reached', 'no_answer', 'wrong_number')
    union all
    select c.borrower_user_id, c.created_at, c.result, case when c.result = 'will_pay' then c.promise_date end, true
    from app_private.followup_contacts c join due on due.user_id = c.borrower_user_id and c.created_at >= due.funded_at
    where c.helper_user_id = v_me
  ),
  seen as (
    select x.user_id,
           count(distinct (x.created_at at time zone 'Asia/Manila')::date)::integer as tried,
           -- A number marked wrong does not take the row off (its Undo must bring the number back).
           bool_or((x.created_at at time zone 'Asia/Manila')::date = t.d
                   and (x.outcome = 'no_answer' or (x.own and x.outcome is distinct from 'wrong_number'))) as done_today,
           (array_agg(x.promised_on order by x.created_at desc) filter (where x.promised_on is not null))[1] as promised_on
    from touch x cross join t
    group by x.user_id
  ),
  w as (
    select due.*, coalesce(s.tried, 0) as tried,
           app_private.call_number_wrong_at(due.user_id) is not null
           -- She marked it wrong on her own cards, they confirmed no number since, and nobody took the mark off.
           or exists (
             select 1 from app_private.followup_contacts c join public.users cu on cu.id = c.borrower_user_id
             where c.borrower_user_id = due.user_id and c.result = 'wrong_number'
               and (cu.whatsapp_verified_at is null or c.created_at > cu.whatsapp_verified_at)
               and not exists (select 1 from public.call_outcomes n
                               where n.user_id = due.user_id and n.outcome = 'number_right' and n.created_at >= c.created_at)
           ) as wrong
    from due cross join t left join seen s on s.user_id = due.user_id
    where not coalesce(s.done_today, false)
      and (s.promised_on is null or s.promised_on < t.d)
  )
  select w.user_id, w.days_left, jsonb_build_object(
    'kind', 'due', 'loan_id', w.loan_id, 'user_id', w.user_id, 'name', app_private.reminder_name(w.user_id), 'username', u.username,
    'owed', greatest(coalesce(l.total_repayment_amount, 0) - coalesce(l.repaid_amount, 0), 0),
    'days_late', 0, 'due_on', w.due_on, 'days_left', w.days_left,
    'phone', case when w.wrong then null else app_private.call_phone(w.user_id) end, 'phone_wrong', w.wrong,
    'night', coalesce(u.reach ->> 'awake' = 'night', false), 'prefer', u.reach ->> 'prefer',
    'messenger', u.messenger_verified_at is not null and u.messenger_psid is not null,
    'whatsapp', u.whatsapp_verified_at is not null, 'tried', w.tried, 'promised_on', null,
    'total', coalesce(l.total_repayment_amount, 0), 'repaid', coalesce(l.repaid_amount, 0), 'schedule', l.repayment_schedule,
    'discount_amount', d.amount, 'discount_state', d.state)
  from w
  join public.loans l on l.id = w.loan_id
  join public.users u on u.id = w.user_id
  left join public.loan_fee_discounts d on d.loan_id = w.loan_id;
$$;
revoke all on function app_private.followup_due_rows(uuid) from public, anon, authenticated;

-- From 20261220250000. Changed for a helper only: the due rows are added.
create or replace function public.followup_call_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := auth.uid();
  v_list jsonb := public.call_queue_list();
begin
  if v_me is null
     or app_private.is_moodeng_admin()
     or not exists (select 1 from app_private.followup_helpers h where h.user_id = v_me)
     or jsonb_typeof(v_list) <> 'object'
     or jsonb_typeof(v_list -> 'rows') is distinct from 'array' then
    return v_list;
  end if;
  return jsonb_set(v_list, '{rows}', coalesce((
    select jsonb_agg(a.r order by a.place, a.n)
    from (
      select x.r, case when x.r ->> 'kind' in ('asked', 'promised') then 1 else 3 end as place, x.n
      from jsonb_array_elements(v_list -> 'rows') with ordinality x(r, n)
      where not exists (select 1 from app_private.followup_hidden fh where fh.user_id::text = x.r ->> 'user_id')
      union all
      select q.r, 2, row_number() over (order by q.days_left, (q.r ->> 'owed')::numeric desc, q.user_id)
      from app_private.followup_due_rows(v_me) q
      -- The page is off or not hers yet (contract unsigned): no rows at all.
      where v_list ->> 'allowed' = 'true' and v_list ->> 'on' = 'true'
        and not exists (select 1 from jsonb_array_elements(v_list -> 'rows') y where y ->> 'user_id' = q.user_id::text)
    ) a
  ), '[]'::jsonb));
end;
$$;
revoke all on function public.followup_call_list() from public, anon;
grant execute on function public.followup_call_list() to authenticated;

-- From 20261220200000, one condition more (marked).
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
revoke all on function public.call_queue_mark(uuid, text, date, text) from public, anon;
grant execute on function public.call_queue_mark(uuid, text, date, text) to authenticated;
