-- Due dates on payday + 1 (George, 2026-12-13, after a borrower paid on the 20th had parts due Dec 15 / Jan 15:
-- "we need to improve the system so it matches your payday +1"). Her saved payday said 1st-5th; the ranges from
-- the old "About you" form are not paydays, so the request form now asks for the exact day once.
--
--   * users.payday_days: their payday(s) as days of the month, 1 or 2 of them (31 = the last day of the month).
--     NULL = never asked. '{}' = "My pay day changes" (asked; no fixed day, the loan stays 30 days).
--     The form writes it through public.set_my_payday (the borrower, for themselves); the check constraint holds
--     any other write too (borrowers keep their table-level update on their own row).
--   * app_private.payday_days: the exact days first; then the pre-screening answer ('d1530' = 15th + last day,
--     'end' = last day); nothing else. The old range end (users.payday_end) is no longer read as a payday.
--   * app_private.payday_due_at: the LATEST payday + 1 that is 7..40 days out (Manila dates), the borrower's pick
--     range (20261203050000_pick_due_date). Was: the first payday + 2 on day 28..40 (most monthly paydays missed
--     that 13-day window and got 30 days). Mirrored by src/lib/paydayDates.ts (paydayDueDay), checked by
--     src/test/paydayDates.test.ts and supabase/tests/payday_plus_one.test.sql.
--   * public.my_payday_due() also answers 'paydays' (what payday_days found) and 'exact' (true = they answered:
--     their exact day(s), "it changes", or any pre-screening payday answer; false = the request asks "Your payday?"
--     as its first screen, before the income screens).
--
--   * 2 parts: the first part goes on the payday + 1 nearest halfway (at least 7 days out and 7 days before the last
--     part), else halfway as before: app_private.payday_split_first, used by public.edit_loan_request (re-created
--     from its live body, one line changed) and mirrored by splitFirstDueDay for new requests.
--
-- Loan rules untouched: enforce_new_loan_terms already takes any day 7..40 out; the 2-part trigger
-- (private.enforce_loan_repayment_schedule) already takes any first-part day. No loan rows are changed.
-- SWITCH: the same telegram_bot_settings 'payday_due' (on live). Off = my_payday_due answers {"on": false} and the
-- form asks nothing and suggests 30 days.
-- ROLLBACK: set 'payday_due' off (payday_split_first then answers halfway); or re-run 20261202120000_payday_due.sql's three app_private functions and
-- my_payday_due, then drop function public.set_my_payday(int[]); re-run edit_loan_request from 20261203090000_edit_loan_request.sql;
-- drop function app_private.payday_split_first(uuid, date, date); alter table public.users drop column payday_days,
-- drop column payday_days_at.

alter table public.users add column if not exists payday_days smallint[];
alter table public.users add column if not exists payday_days_at timestamptz;
comment on column public.users.payday_days is
  'Exact payday(s), day of month (31 = last day), 1-2 of them. NULL = not asked, {} = pay day changes. Loans default to payday + 1 (20261213190000).';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'users_payday_days_check' and conrelid = 'public.users'::regclass) then
    alter table public.users add constraint users_payday_days_check check (
      payday_days is null
      or (coalesce(array_length(payday_days, 1), 0) <= 2
          and 1 <= all (payday_days) and 31 >= all (payday_days)
          and array_position(payday_days, null) is null)
    );
  end if;
end $$;

-- The borrower's own answer. Kept server-side: a plain update of public.users runs through many triggers and
-- column rules, and this is the only thing it may change.
create or replace function public.set_my_payday(p_days int[])
returns jsonb language plpgsql volatile security definer set search_path to '' as $function$
declare
  v_days smallint[];
begin
  if auth.uid() is null then
    raise exception 'set_my_payday: sign in first' using errcode = '42501';
  end if;
  select coalesce(array_agg(distinct d order by d), '{}')::smallint[] into v_days
  from unnest(coalesce(p_days, '{}')) d where d is not null;
  if coalesce(array_length(v_days, 1), 0) > 2 or exists (select 1 from unnest(v_days) d where d < 1 or d > 31) then
    raise exception 'set_my_payday: pick 1 or 2 days from 1 to 31' using errcode = '22023';
  end if;
  update public.users set payday_days = v_days, payday_days_at = now() where id = auth.uid();
  return jsonb_build_object('paydays', to_jsonb(v_days));
end;
$function$;

revoke all on function public.set_my_payday(int[]) from public, anon;
grant execute on function public.set_my_payday(int[]) to authenticated;

-- Their payday(s) as days of the month (31 = the last day); empty = no payday we can use.
create or replace function app_private.payday_days(p_user uuid)
returns int[] language plpgsql stable security definer set search_path to '' as $function$
declare
  v_exact smallint[];
  v_intake text;
begin
  select u.payday_days into v_exact from public.users u where u.id = p_user;
  if v_exact is not null then
    return v_exact::int[];
  end if;
  select s.intake->>'payday' into v_intake from public.pre_screenings s
  where s.user_id = p_user and s.intake ? 'payday' order by s.created_at desc limit 1;
  if v_intake = 'd1530' then
    return array[15, 31];
  elsif v_intake = 'end' then
    return array[31];
  end if;
  return '{}'::int[];
end;
$function$;

-- The due day (Manila date) for a loan asked for at p_now: the latest payday + 1 on day 7..40, or null.
create or replace function app_private.payday_due_at(p_user uuid, p_now timestamptz)
returns date language plpgsql stable security definer set search_path to '' as $function$
declare
  v_today date := (p_now at time zone 'Asia/Manila')::date;
  v_days int[];
  v_best date;
begin
  if p_user is null or not app_private.payday_due_on(p_user) then
    return null;
  end if;
  if exists (select 1 from public.users u where u.id = p_user and u.market is not distinct from 'ID') then
    return null;
  end if;
  v_days := app_private.payday_days(p_user);
  if coalesce(array_length(v_days, 1), 0) = 0 then
    return null;
  end if;
  select max(d) into v_best
  from (
    select (least(make_date(extract(year from m)::int, extract(month from m)::int, 1) + (p - 1),
                  (date_trunc('month', m) + interval '1 month - 1 day')::date) + 1) as d
    from generate_series(date_trunc('month', v_today::timestamp) - interval '1 month', date_trunc('month', v_today::timestamp) + interval '2 months', interval '1 month') m,
         unnest(v_days) p
  ) x
  where d between v_today + 7 and v_today + 40;
  return v_best;
end;
$function$;

create or replace function public.my_payday_due()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v date;
  v_exact boolean;
begin
  if auth.uid() is null or not app_private.payday_due_on(auth.uid()) then
    return jsonb_build_object('on', false);
  end if;
  v := app_private.payday_due_at(auth.uid(), now());
  -- Answered = their exact day(s), or any pre-screening payday answer (15th & 30th, end of month, weekly, daily,
  -- it changes): asked once, never twice.
  select u.payday_days is not null
         or exists (select 1 from public.pre_screenings s where s.user_id = u.id and s.intake ? 'payday')
    into v_exact
  from public.users u where u.id = auth.uid();
  return jsonb_build_object(
    'on', true,
    'due', v,
    'days', case when v is not null then v - (now() at time zone 'Asia/Manila')::date end,
    'paydays', to_jsonb(app_private.payday_days(auth.uid())),
    'exact', coalesce(v_exact, false)
  );
end;
$function$;

revoke all on function app_private.payday_days(uuid), app_private.payday_due_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.my_payday_due() from public, anon;
grant execute on function public.my_payday_due() to authenticated;

-- Where the first of 2 parts goes (src/lib/paydayDates.ts splitFirstDueDay): the payday + 1 nearest halfway between
-- today and the last part, at least 7 days out and 7 days before the last part (ties: the earlier); else halfway.
create or replace function app_private.payday_split_first(p_user uuid, p_today date, p_final date)
returns date language plpgsql stable security definer set search_path to '' as $function$
declare
  v_half date := p_today + round((p_final - p_today) / 2.0)::int;
  v_days int[];
  v_best date;
begin
  if p_user is null or not app_private.payday_due_on(p_user)
     or exists (select 1 from public.users u where u.id = p_user and u.market is not distinct from 'ID') then
    return v_half;
  end if;
  v_days := app_private.payday_days(p_user);
  select d into v_best
  from (
    select (least(make_date(extract(year from m)::int, extract(month from m)::int, 1) + (p - 1),
                  (date_trunc('month', m) + interval '1 month - 1 day')::date) + 1) as d
    from generate_series(date_trunc('month', p_today::timestamp) - interval '1 month', date_trunc('month', p_final::timestamp), interval '1 month') m,
         unnest(coalesce(v_days, '{}')) p
  ) x
  where d between p_today + 7 and p_final - 7
  order by abs(d - v_half), d
  limit 1;
  return coalesce(v_best, v_half);
end;
$function$;

revoke all on function app_private.payday_split_first(uuid, date, date) from public, anon, authenticated;

-- ── public.edit_loan_request: the live body (= 20261203090000_edit_loan_request.sql), first part on payday + 1 ──
create or replace function public.edit_loan_request(
  p_loan_id uuid,
  p_loan_amount numeric,
  p_due_day date,
  p_reason text,
  p_split boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_loan public.loans;
  v_market text;
  v_reason text := trim(coalesce(p_reason, ''));
  v_due timestamptz;
  v_days numeric;
  v_total numeric;
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_schedule jsonb := null;
  v_first_due date;
  v_first numeric;
  v_discount numeric;
begin
  if v_uid is null then
    raise exception 'Sign in to edit your request.' using errcode = 'P0001';
  end if;

  select l.* into v_loan from public.loans l where l.id = p_loan_id for update;
  if not found or v_loan.borrower_user_id is distinct from v_uid then
    raise exception 'This request isn''t yours to edit.' using errcode = 'P0001';
  end if;
  if v_loan.loan_status is distinct from 'Requested'::public.loan_status or v_loan.lender_user_id is not null or v_loan.funded_at is not null then
    raise exception 'A moo-lender already funded this request, so it can''t be changed.' using errcode = 'P0001';
  end if;
  if v_loan.on_hold_reason is not distinct from 'id_payout_in_progress' then
    raise exception 'This request is being paid out, so it can''t be changed.' using errcode = 'P0001';
  end if;
  select u.market into v_market from public.users u where u.id = v_uid;
  if v_market is not distinct from 'ID' or v_loan.market is not distinct from 'ID' then
    raise exception 'Indonesia requests can''t be edited. Delete it and ask again.' using errcode = 'P0001';
  end if;

  if p_loan_amount is null or p_loan_amount <= 0 or p_loan_amount <> round(p_loan_amount, 2) then
    raise exception 'Enter how much you want to borrow.' using errcode = 'P0001';
  end if;
  if p_loan_amount > v_loan.loan_amount then
    raise exception 'You can only lower the amount here (up to $%). To borrow more, delete this request and ask again.',
      to_char(v_loan.loan_amount, 'FM999999990.##') using errcode = 'P0001';
  end if;

  if p_due_day is null then
    raise exception 'Pick a repayment date.' using errcode = 'P0001';
  end if;
  v_due := (p_due_day::timestamp at time zone 'UTC');
  v_days := extract(epoch from (v_due - now())) / 86400;
  if v_days < 6 or v_days > 41 then
    raise exception 'Pick a repayment date 7 to 40 days from today.' using errcode = 'P0001';
  end if;

  if char_length(v_reason) < 40 then
    raise exception 'Tell moo-lenders a bit more about what the money is for (at least 40 characters).' using errcode = 'P0001';
  end if;
  if char_length(v_reason) > 1000 then
    raise exception 'Keep the reason under 1000 characters.' using errcode = 'P0001';
  end if;

  if coalesce(p_split, false) and (p_loan_amount <= 60 or p_due_day - v_today < 28) then
    raise exception 'Paying in 2 parts needs a loan over $60 and a date at least 28 days away.' using errcode = 'P0001';
  end if;

  v_total := round(greatest(
    ceil(round(p_loan_amount * (1 + 0.1 * case when coalesce(p_split, false) then 0.75 else 1 end) * 1000000) / 10000) / 100,
    round(p_loan_amount + 1, 2)), 2
  );

  if coalesce(p_split, false) then
    -- Payday + 1 (20261213190000): the payday + 1 nearest halfway, else halfway as before.
    v_first_due := app_private.payday_split_first(v_uid, v_today, p_due_day);
    v_first := floor(v_total * 50 + 0.000001) / 100;
    v_schedule := jsonb_build_array(
      jsonb_build_object('due', to_char(v_first_due, 'YYYY-MM-DD'), 'amount', v_first),
      jsonb_build_object('due', to_char(p_due_day, 'YYYY-MM-DD'), 'amount', round(v_total - v_first, 2))
    );
  end if;

  select d.amount into v_discount from public.loan_fee_discounts d where d.loan_id = v_loan.id and d.state = 'attached';
  if v_discount is not null and v_discount > 0 then
    if v_schedule is not null then
      raise exception 'Your fee discount only works when you pay all at once.' using errcode = 'P0001';
    end if;
    if v_total - p_loan_amount < 2 * v_discount then
      raise exception 'That amount is too small to keep your $% fee discount. Pick a bigger amount.',
        to_char(v_discount, 'FM999999990.00') using errcode = 'P0001';
    end if;
  end if;

  update public.loans
     set loan_amount = p_loan_amount,
         total_repayment_amount = v_total,
         due_date = v_due,
         reason = v_reason,
         repayment_schedule = v_schedule
   where id = v_loan.id;

  return jsonb_build_object(
    'id', v_loan.id,
    'loan_amount', p_loan_amount,
    'total_repayment_amount', v_total,
    'due_date', v_due,
    'reason', v_reason,
    'repayment_schedule', v_schedule
  );
end;
$function$;

