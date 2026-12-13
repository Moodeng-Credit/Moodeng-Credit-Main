-- 2 parts only when both parts land the day after a payday, on the server too (George, 2026-12-13: "the repayment
-- dates should come after their payday"; then "fix the server edit fallback too").
--
-- #2190 stopped the request and edit forms offering 2 parts when the first part could not go on a payday + 1. The
-- server's public.edit_loan_request still put it halfway in that case (paid on the 20th, edited Dec 16 to end
-- Jan 21: first part Jan 3, 17 days before the salary). Now:
--   * app_private.payday_split_first answers NULL when they have a payday on file and no payday + 1 fits between
--     (at least 7 days out, a week before the last part). No payday on file ("it changes", never asked), Indonesia,
--     or the switch off: halfway, as before. Mirrors splitFitsPaydays / splitFirstDueDay in src/lib/paydayDates.ts.
--   * public.edit_loan_request refuses 2 parts then: "Pay all at once" (re-created from 20261213190000, one check added).
-- New requests: the client builds the schedule and already never sends such a split (#2190); the insert trigger is
-- unchanged. No loan rows are changed.
-- ROLLBACK: re-run app_private.payday_split_first and public.edit_loan_request from 20261213190000_payday_plus_one.sql.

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
  if coalesce(array_length(v_days, 1), 0) = 0 then
    return v_half;
  end if;
  select d into v_best
  from (
    select (least(make_date(extract(year from m)::int, extract(month from m)::int, 1) + (p - 1),
                  (date_trunc('month', m) + interval '1 month - 1 day')::date) + 1) as d
    from generate_series(date_trunc('month', p_today::timestamp) - interval '1 month', date_trunc('month', p_final::timestamp), interval '1 month') m,
         unnest(v_days) p
  ) x
  where d between p_today + 7 and p_final - 7
  order by abs(d - v_half), d
  limit 1;
  -- NULL = they have a payday, and no payday + 1 fits: no 2 parts.
  return v_best;
end;
$function$;

revoke all on function app_private.payday_split_first(uuid, date, date) from public, anon, authenticated;

-- ── public.edit_loan_request: the live body (= 20261213190000), 2 parts refused when no payday + 1 fits ──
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

