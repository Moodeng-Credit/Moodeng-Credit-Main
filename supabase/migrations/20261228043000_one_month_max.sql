-- A loan runs one month at most: 7 to 31 days (George, 2026-12-28: "not past a month, 31 days around there, but still
-- fit around their payday"). It was 7 to 40, and the form fills in the LATEST day after payday inside the limit, so it
-- suggested dates 35 to 40 days away by itself.
--
--   * Any day 7..31 days out. The form suggests the latest payday + 1 in there.
--   * Paid once a month and the next payday + 1 is under a week away: nothing fits, so up to the payday + 1 after that
--     one (32 to 37 days out). 31 days flat would be due just before their salary.
--   * Loans and requests already on file keep their date. Indonesia keeps its own rules.
--
-- Mirrors PICK_MAX_DAYS (src/lib/loanPricing.ts) and lastPickDay (src/lib/paydayDates.ts). Apply AFTER the website is
-- live: an old page still suggests up to 40 days, and "Refresh the page" only helps once the new page is there.
-- Tests: supabase/tests/one_month_max.test.sql. Safe to run twice.

-- The four live functions must be the ones this file was written against (live read 2026-12-28) or its own versions.
-- Anything else means live carries a change this file would overwrite: it stops, nothing is changed. md5 of prosrc.
do $$
declare
  v_bad text;
begin
  select string_agg(x.fn, ', ' order by x.fn) into v_bad
    from (values
      ('app_private.payday_due_at(uuid, timestamptz)', '63805078a53cdc830fc93ad932b9e0a4', '36ffcf7a2c0dfb5087f518c578950129'),
      ('app_private.enforce_new_loan_terms()', 'd60050822d765ad4459c1a2e5007ae90', 'f9396846d5d9077526fe98a6867d9c8c'),
      ('app_private.enforce_loan_deal()', 'ef1e2ce0bdc6c48602a9240507499b1d', '55542364bce8d21ef3e1dbf34844e9cf'),
      ('public.edit_loan_request(uuid, numeric, date, text, boolean)', '010e23828bfa6b94eb34c4335c7d710d', '8fcf894a57eec466e2d41cb2eac3e81b')
    ) as x (fn, was, ours)
   where coalesce((select md5(p.prosrc) from pg_proc p where p.oid = to_regprocedure(x.fn)), '-') not in (x.was, x.ours);
  if v_bad is not null then
    raise exception 'Live differs from what 20261228043000 was written against: %. Diff it first.', v_bad;
  end if;
end $$;

CREATE OR REPLACE FUNCTION app_private.payday_due_at(p_user uuid, p_now timestamp with time zone)
 RETURNS date
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- The latest one up to 31 days out (George, 2026-12-28; was 40). Paid once a month and the next one is under a week
  -- away: none fits, so the first one after that, 32 to 37 days out. Same as lastPickDay in src/lib/paydayDates.ts.
  select coalesce(max(d) filter (where d <= v_today + 31), min(d)) into v_best
  from (
    select (least(make_date(extract(year from m)::int, extract(month from m)::int, 1) + (p - 1),
                  (date_trunc('month', m) + interval '1 month - 1 day')::date) + 1) as d
    from generate_series(date_trunc('month', v_today::timestamp) - interval '1 month', date_trunc('month', v_today::timestamp) + interval '2 months', interval '1 month') m,
         unnest(v_days) p
  ) x
  where d between v_today + 7 and v_today + 38;
  return v_best;
end;
$function$;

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
  v_old_extra numeric := 0; -- old loan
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
    -- old loan (20261224100000): $1 more back while a plan pays their old loan off. Never on a 2-part loan.
    if auth.uid() is not null and not v_split then
      v_old_extra := coalesce(public.my_old_loan_extra(), 0);
      v_fixed := v_fixed + v_old_extra;
    end if;
    -- Borrower picks the date (George, 2026-12-03): any day 7..31 days out (2026-12-28, was 40), always 10%. 6..32
    -- leaves a day of slack: the date is stored as UTC midnight of the chosen day, so "7 days" can read as 6.3 in the
    -- evening. Later than that only up to their own payday + 1, when none falls inside the 31 days. Asked through
    -- public.my_payday_due: this trigger runs as the borrower, who can't call app_private (2026-11-25 outage).
    if new.total_repayment_amount <> v_fixed or v_days < 6
       or (v_days > 32 and (new.due_date at time zone 'UTC')::date > coalesce((public.my_payday_due() ->> 'due')::date, current_date)) then
      if v_old_extra > 0 then -- old loan
        raise exception 'loans: pick a repayment date 7 to 31 days away, with 10%% on top and $% for your old loan ($% back). Refresh the page and send it again.',
          to_char(v_old_extra, 'FM999999990.00'), to_char(v_fixed, 'FM999999990.00');
      end if;
      raise exception 'loans: pick a repayment date 7 to 31 days away, with 10%% on top ($% back). Refresh the page and send it again.', to_char(v_fixed, 'FM999999990.00');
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
  new.refund_hash := null;
  new.refunded_by := null;
  new.offplatform_settlement_note := null;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION app_private.enforce_loan_deal()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
   v_deal public.loan_deals;
   v_back numeric;
   v_days numeric := extract(epoch from (new.due_date - now())) / 86400;
begin
   if auth.uid() is null or auth.uid() is distinct from new.borrower_user_id then
      return new;
   end if;
   select * into v_deal from app_private.loan_deal_open(new.borrower_user_id);
   if not found then
      return new;
   end if;
   if v_deal.signed_at is null then
      raise exception 'loans: sign your agreement first. Refresh the page and open the loan form again.';
   end if;
   if jsonb_typeof(new.repayment_schedule) = 'array' and jsonb_array_length(new.repayment_schedule) > 0 then
      return new;
   end if;
   v_back := app_private.fixed_loan_repayment(new.loan_amount, false) + v_deal.extra;
   if new.total_repayment_amount is distinct from v_back or v_days < 6
      or (v_days > 32 and (new.due_date at time zone 'UTC')::date > coalesce(app_private.payday_due_at(new.borrower_user_id, now()), current_date)) then
      raise exception 'loans: pick a repayment date 7 to 31 days away, with 10%% on top and the $% you agreed to ($% back). Refresh the page and send it again.',
         to_char(v_deal.extra, 'FM999999990.00'), to_char(v_back, 'FM999999990.00');
   end if;
   return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.edit_loan_request(p_loan_id uuid, p_loan_amount numeric, p_due_day date, p_reason text, p_split boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  v_old_extra numeric := 0; -- old loan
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
  -- 31 days (20261228043000), or their own payday + 1 when none falls before that (payday_due_at).
  if v_days < 6 or (v_days > 32 and p_due_day > coalesce(app_private.payday_due_at(v_uid, now()), v_today)) then
    raise exception 'Pick a repayment date 7 to 31 days from today.' using errcode = 'P0001';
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
  -- old loan (20261224100000): $1 more back while a plan pays their old loan off. Never on a 2-part loan.
  if not coalesce(p_split, false) then
    v_old_extra := app_private.old_loan_extra(v_uid, v_loan.id);
    v_total := v_total + v_old_extra;
  end if;

  if coalesce(p_split, false) then
    -- Payday + 1 (20261213190000, 20261213210000): the payday + 1 nearest halfway; none fits = refused; no payday = halfway.
    v_first_due := app_private.payday_split_first(v_uid, v_today, p_due_day);
    if v_first_due is null then
      raise exception 'Your 2 parts can''t both fall the day after a payday. Pay all at once.' using errcode = 'P0001';
    end if;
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
    if v_total - v_old_extra - p_loan_amount < 2 * v_discount then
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

  -- old loan: this request carries the extra now, or no longer does
  delete from public.old_loan_plan_loans a where a.loan_id = v_loan.id;
  if v_old_extra > 0 then
    insert into public.old_loan_plan_loans (loan_id, plan_id, amount)
    select v_loan.id, p.id, v_old_extra from public.old_loan_plans p where p.user_id = v_uid and p.status = 'active';
  end if;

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
