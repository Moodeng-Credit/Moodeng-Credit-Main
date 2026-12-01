-- Due date 2 days after payday (owner + Mahjid, 2026-12-01: "make sure the due date of the loan does not fall on
-- those dates and is 2 days after ... if it's 30 days and due the 30th, it will say the next month"). The owner left
-- the exact rule to us; this is it:
--
--   * Payday = the END of the window they gave ("About you": users.payday_type / payday_start / payday_end; paid
--     "25-30" -> the 30th, "10-15" -> the 15th), or the newer intake answer (pre_screenings.intake->payday):
--     'd1530' = the 15th and the last day of the month, 'end' = the last day. A 31 in a short month = its last day.
--     Irregular, weekly, "changes", nothing on file = no payday: the loan stays exactly 30 days, as today.
--   * Due = the FIRST "payday + 2 days" on day 28..40 after today (Manila dates). The loan only ever moves LATER
--     than 30 days (or at most 2 days earlier), never to a payday more than 40 days out; none in that range = 30 days.
--   * Same fee: 10% (7.5% split), whatever the length. Up to 10 extra days for the borrower, no extra charge.
--   * Two-part loans: the client builds the parts from the due date as before (the schedule rule needs 28+ days).
--
-- SWITCH: telegram_bot_settings 'payday_due' = off | test (only payday_due_test_users, a JSON list of ids) | on.
-- Created OFF here. Off = public.my_payday_due() answers {"on": false} and the loan rule accepts only 28-32 days,
-- exactly as before. ROLLBACK: set it 'off' (loans already made keep their date).
--
-- WHERE IT IS CHECKED: app_private.enforce_new_loan_terms (the borrower's own insert, NOT security definer, runs
-- as authenticated: it must not touch app_private, see 2026-11-25). It now also accepts a due date within a day of
-- public.my_payday_due_date() and up to 41 days out. That function is SECURITY DEFINER and only ever answers for
-- auth.uid() (nobody can read another person's payday through it). Everything else in the rule is the live body.
--
-- New: app_private.payday_due_on, app_private.payday_days, app_private.payday_due_at, public.my_payday_due_date(),
-- public.my_payday_due(). Re-created: app_private.enforce_new_loan_terms. No tables, no edge functions.

insert into public.telegram_bot_settings (key, value) values ('payday_due', 'off') on conflict (key) do nothing;

create or replace function app_private.payday_due_on(p_user uuid)
returns boolean language sql stable security definer set search_path to '' as $function$
  select case (select s.value from public.telegram_bot_settings s where s.key = 'payday_due')
    when 'on' then true
    when 'test' then coalesce((
      select (s.value::jsonb) ? p_user::text from public.telegram_bot_settings s
      where s.key = 'payday_due_test_users' and s.value ~ '^\s*\['), false)
    else false
  end;
$function$;

-- Their payday(s) as days of the month (31 = the last day); empty = no payday we can use.
create or replace function app_private.payday_days(p_user uuid)
returns int[] language plpgsql stable security definer set search_path to '' as $function$
declare
  v_type text;
  v_start int;
  v_end int;
  v_intake text;
begin
  select u.payday_type, u.payday_start, u.payday_end into v_type, v_start, v_end from public.users u where u.id = p_user;
  select s.intake->>'payday' into v_intake from public.pre_screenings s
  where s.user_id = p_user and s.intake ? 'payday' order by s.created_at desc limit 1;
  if v_intake = 'd1530' then
    return array[15, 31];
  elsif v_intake = 'end' then
    return array[31];
  elsif v_type in ('mid-month', 'end-of-month') and coalesce(v_end, v_start) between 1 and 31 then
    return array[case when coalesce(v_end, v_start) >= 28 then 31 else coalesce(v_end, v_start) end];
  end if;
  return '{}'::int[];
end;
$function$;

-- The due day (Manila date) for a loan asked for at p_now, or null (no payday, switch off, nothing in day 28..40).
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
  select min(d) into v_best
  from (
    select (least(make_date(extract(year from m)::int, extract(month from m)::int, 1) + (p - 1),
                  (date_trunc('month', m) + interval '1 month - 1 day')::date) + 2) as d
    from generate_series(date_trunc('month', v_today::timestamp), date_trunc('month', v_today::timestamp) + interval '2 months', interval '1 month') m,
         unnest(v_days) p
  ) x
  where d between v_today + 28 and v_today + 40;
  return v_best;
end;
$function$;

-- For the loan rule and the request form: the signed-in borrower's own payday due day (null = 30 days as usual).
create or replace function public.my_payday_due_date()
returns date language sql stable security definer set search_path to '' as $function$
  select app_private.payday_due_at(auth.uid(), now());
$function$;

create or replace function public.my_payday_due()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v date;
begin
  if auth.uid() is null or not app_private.payday_due_on(auth.uid()) then
    return jsonb_build_object('on', false);
  end if;
  v := app_private.payday_due_at(auth.uid(), now());
  return jsonb_build_object('on', true, 'due', v, 'days', case when v is not null then v - (now() at time zone 'Asia/Manila')::date end);
end;
$function$;

revoke all on function app_private.payday_due_on(uuid), app_private.payday_days(uuid), app_private.payday_due_at(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.my_payday_due_date(), public.my_payday_due() from public, anon;
grant execute on function public.my_payday_due_date(), public.my_payday_due() to authenticated;

-- ── the loan rule: the live body, plus the payday window ───────────────────────────────────────────────
CREATE OR REPLACE FUNCTION app_private.enforce_new_loan_terms()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_market text;
  v_access text;
  v_didit text;
  v_walt text;
  v_rules jsonb;
  v_max_days int;
  v_rate numeric;
  v_days numeric;
  v_split boolean;
  v_fixed numeric;
  v_payday date;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  select u.market, u.loan_access_status, u.is_didit,
         coalesce(u.walt_address, case when (u.walt_ready_at is not null and nullif(trim(coalesce(u.telegram_username, '')), '') is not null) then 'walt:@' || u.telegram_username end)
    into v_market, v_access, v_didit, v_walt
  from public.users u where u.id = new.borrower_user_id;

  new.repaid_idr := 0;
  new.fx_alerted_at := null;
  new.usd_total_at_request := null;
  if v_market = 'ID' then
    if new.repay_idr is null then
      raise exception 'loans: choose how many rupiah you will repay';
    end if;
    if new.repay_idr <= 0 or new.repay_idr <> trunc(new.repay_idr) or mod(new.repay_idr, 500) <> 0 then
      raise exception 'loans: the rupiah repayment must be whole rupiah in steps of Rp 500';
    end if;
    v_rate := public.current_usd_idr();
    if v_rate is null then
      raise exception 'loans: no exchange rate right now, try again later';
    end if;
    new.fx_rate_at_request := v_rate;
    new.total_repayment_amount := round(new.repay_idr / v_rate, 2);
    new.usd_total_at_request := new.total_repayment_amount;
  else
    new.repay_idr := null;
    new.fx_rate_at_request := null;
  end if;

  if new.total_repayment_amount is null or new.total_repayment_amount < new.loan_amount then
    raise exception 'loans: the repayment total can''t be less than the amount borrowed';
  end if;
  if new.total_repayment_amount < new.loan_amount + 1 then
    raise exception 'loans: the repayment must be at least $1 more than the amount borrowed';
  end if;
  if new.loan_amount <> round(new.loan_amount, 2) or new.total_repayment_amount <> round(new.total_repayment_amount, 2) then
    raise exception 'loans: amounts must be in whole cents';
  end if;
  if new.due_date is null or new.due_date < now() - interval '2 days' or new.due_date > now() + interval '122 days' then
    raise exception 'loans: the repayment date must be between today and 120 days from now';
  end if;

  if v_market is distinct from 'ID' then
    v_days := extract(epoch from (new.due_date - now())) / 86400;
    v_split := new.repayment_schedule is not null
      and jsonb_typeof(new.repayment_schedule) = 'array'
      and jsonb_array_length(new.repayment_schedule) > 0;
    v_fixed := greatest(ceil(round(new.loan_amount * (1 + 0.1 * case when v_split then 0.75 else 1 end) * 1000000) / 10000) / 100, round(new.loan_amount + 1, 2));
    -- Payday due (20261202120000_payday_due): their own payday + 2 days, up to 41 days out (public, auth.uid() only).
    v_payday := case when new.borrower_user_id = auth.uid() then public.my_payday_due_date() end;
    if new.total_repayment_amount <> v_fixed
       or not ((v_days >= 28 and v_days <= 32)
               or (v_payday is not null and v_days >= 26 and v_days <= 41
                   and abs((new.due_date at time zone 'Asia/Manila')::date - v_payday) <= 1)) then
      raise exception 'loans: every loan is now 30 days with 10%% on top ($% back). Refresh the page and send it again.', to_char(v_fixed, 'FM999999990.00');
    end if;
  end if;

  if v_market = 'ID' then
    v_rules := public.get_id_loan_rules();
    v_max_days := (v_rules ->> 'maxTermDays')::int;
    if v_access is distinct from 'approved' or v_didit is distinct from 'ACTIVE' or v_walt is null then
      raise exception 'loans: finish your Indonesia onboarding and call before requesting a loan';
    end if;
    if not exists (select 1 from jsonb_array_elements_text(v_rules -> 'amounts') a where a::numeric = new.loan_amount) then
      raise exception 'loans: Indonesia loans can only be %', (select string_agg('$' || a, ' or ') from jsonb_array_elements_text(v_rules -> 'amounts') a);
    end if;
    if new.due_date > now() + make_interval(days => v_max_days + 1) then
      raise exception 'loans: Indonesia loans must be repaid within % days', v_max_days;
    end if;
    if new.total_repayment_amount > new.loan_amount * 1.5 then
      raise exception 'loans: the repayment can be at most 1.5× the amount borrowed';
    end if;
  end if;

  new.credit_limit_at_repayment := null;
  new.refunded_at := null;
  new.refund_reason := null;
  new.refunded_by := null;
  new.refund_hash := null;
  new.offplatform_settlement_note := null;
  return new;
end;
$function$;
