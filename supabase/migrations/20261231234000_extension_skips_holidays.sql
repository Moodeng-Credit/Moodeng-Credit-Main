-- A paid week or month never ends on a bank holiday or on their birthday either (George, 2026-12-31, after the loan form:
-- 20261231233000). The new due day moves to the next free day, for the same fee. The contract, the date they see and the
-- date that is saved all come from these numbers, so they stay the same. The 30-day cap counts the days they pay for,
-- not the free days past a holiday. Tests: supabase/tests/extension_skips_holidays.sh. Safe to run twice.

-- The live functions must be the ones this file was written against (live read 2026-12-31) or its own versions.
do $$
declare
  v_bad text;
begin
  select string_agg(x.fn, ', ' order by x.fn) into v_bad
    from (values
      ('app_private.paid_extension_check(uuid, uuid)', 'a8eac34d7666decfe7d92828544c61ab', '02070d0d2eebe72c80e89421b18c72c8'),
      ('public.admin_paid_extension_quote(uuid)', '35fe08c2d71ec2d1493beba7d432f0df', '0b55ecca21ccdb923ab8200027948452'),
      ('public.admin_extend_loan_paid(uuid, text, numeric, text)', 'd9fe4c44b935cd83756e1c3125889514', 'cf2dc9e69f42ceec2e9a0ea18bc1f77f')
    ) as x (fn, was, ours)
   where coalesce((select md5(p.prosrc) from pg_proc p where p.oid = to_regprocedure(x.fn)), '-') not in (x.was, x.ours);
  if v_bad is not null then
    raise exception 'Live differs from what 20261231234000 was written against: %. Diff it first.', v_bad;
  end if;
end $$;

create or replace function app_private.paid_extension_check(p_user uuid, p_loan uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  l public.loans%rowtype;
  v_move jsonb := app_private.due_move_check(p_user, p_loan);
  v_rules jsonb := app_private.paid_extension_rules();
  v_tz text;
  v_due date;
  v_first date;
  v_weeks int;
  v_months int;
  v_owed numeric;
  v_out jsonb := '{}'::jsonb;
  k text;
  r jsonb;
  v_fee numeric;
  v_ok boolean;
  v_days int; -- the days they get: past a holiday or their birthday at no extra fee (20261231234000)
  -- opened: a late loan the team opened for one kind.
  v_opened text;
begin
  if v_move is null then return null; end if;
  if v_rules is null then return jsonb_build_object('status', 'off'); end if;
  -- The move's closed / late / too_early (and 'off' when its own numbers are unusable). used_up is the free move's
  -- limits only: it is decided after the others, so here it means "allowed".
  if v_move ->> 'status' = 'late' then v_opened := app_private.extension_opened(p_loan); end if; -- opened
  if v_opened is null -- opened
     and v_move ->> 'status' not in ('ok', 'used_up') then return jsonb_build_object('status', v_move ->> 'status'); end if;
  select * into l from public.loans x where x.id = p_loan and x.borrower_user_id = p_user;
  if coalesce(l.loan_amount, 0) <= 0 then return jsonb_build_object('status', 'closed'); end if;
  v_tz := case when app_private.is_usable_timezone(l.due_timezone) then l.due_timezone else 'Asia/Manila' end;
  v_due := (l.due_date at time zone v_tz)::date;
  -- The first due day: before any extension of any kind (team, free move, paid).
  v_first := coalesce((select (min(e.previous_due_date) at time zone v_tz)::date from public.loan_extensions e where e.loan_id = l.id), v_due);
  select count(*) filter (where p.kind = 'week')::int, count(*) filter (where p.kind = 'month')::int
    into v_weeks, v_months
    from public.loan_paid_extensions p where p.loan_id = l.id;
  -- What the Repay screen asks now (an attached fee discount off), as the move's owed.
  v_owed := greatest(coalesce(l.total_repayment_amount, 0) - coalesce(l.repaid_amount, 0)
                     - coalesce((select d.amount from public.loan_fee_discounts d where d.loan_id = l.id and d.state = 'attached'), 0), 0);
  foreach k in array array['week', 'month'] loop
    r := v_rules -> k;
    -- Weeks or the month, never both; and never past max_total days from the first due day.
    v_ok := case when k = 'week' then v_months = 0 and v_weeks < (r ->> 'max')::int
                 else v_weeks = 0 and v_months < (r ->> 'max')::int end
            and (v_due + (r ->> 'days')::int) - v_first <= (v_rules ->> 'max_total')::int
            -- opened: only the kind the team picked, and only while the new due day is still ahead.
            and (v_opened is null or (k = v_opened and v_due + (r ->> 'days')::int > (now() at time zone v_tz)::date));
    if v_ok then
      v_fee := app_private.paid_extension_fee(l.loan_amount, (r ->> 'fee_pct')::int, (r ->> 'min_fee')::int);
      v_days := app_private.next_due_day(l.borrower_user_id, v_due + (r ->> 'days')::int) - v_due;
      v_out := v_out || jsonb_build_object(k, jsonb_build_object('days', v_days, 'fee', v_fee,
                 'new_due_on', v_due + v_days, 'owed_after', round(v_owed + v_fee, 2)));
    else
      v_out := v_out || jsonb_build_object(k, null);
    end if;
  end loop;
  if v_out -> 'week' = 'null'::jsonb and v_out -> 'month' = 'null'::jsonb then
    return jsonb_build_object('status', case when v_opened is null then 'used_up' else 'late' end); -- opened
  end if;
  return jsonb_build_object('status', 'ok', 'loan_id', l.id, 'due_on', v_due) || v_out
         || case when v_opened is null then '{}'::jsonb else jsonb_build_object('opened', true) end; -- opened
end;
$$;

create or replace function public.admin_paid_extension_quote(p_loan_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  l public.loans%rowtype;
  v_rules jsonb := app_private.paid_extension_rules();
  v_tz text;
  v_due date;
  v_first date;
  v_out jsonb;
  k text;
  r jsonb;
  v_fee numeric;
  v_days int; -- past a holiday or their birthday (20261231234000)
begin
  if not app_private.is_moodeng_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if v_rules is null then raise exception 'a paid_extension_* setting is not a whole number above 0' using errcode = '22023'; end if;
  select * into l from public.loans x where x.id = p_loan_id;
  if not found then raise exception 'loan not found' using errcode = '22023'; end if;
  v_tz := case when app_private.is_usable_timezone(l.due_timezone) then l.due_timezone else 'Asia/Manila' end;
  v_due := (l.due_date at time zone v_tz)::date;
  v_first := coalesce((select (min(e.previous_due_date) at time zone v_tz)::date from public.loan_extensions e where e.loan_id = l.id), v_due);
  v_out := jsonb_build_object('loan_id', l.id, 'due_on', v_due, 'first_due_on', v_first, 'max_total', (v_rules ->> 'max_total')::int,
                              'total_before', coalesce(l.total_repayment_amount, 0));
  foreach k in array array['week', 'month'] loop
    r := v_rules -> k;
    v_fee := app_private.paid_extension_fee(l.loan_amount, (r ->> 'fee_pct')::int, (r ->> 'min_fee')::int);
    v_days := app_private.next_due_day(l.borrower_user_id, v_due + (r ->> 'days')::int) - v_due;
    v_out := v_out || jsonb_build_object(k, jsonb_build_object('days', v_days, 'fee_pct', (r ->> 'fee_pct')::int,
               'min_fee', (r ->> 'min_fee')::int, 'fee', v_fee, 'new_due_on', v_due + v_days,
               'total_after', coalesce(l.total_repayment_amount, 0) + v_fee, 'past_days', v_due + v_days - v_first));
  end loop;
  return v_out;
end;
$$;

create or replace function public.admin_extend_loan_paid(p_loan_id uuid, p_kind text, p_fee numeric default null, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_loan public.loans%rowtype;
  v_rules jsonb := app_private.paid_extension_rules();
  r jsonb;
  v_fee numeric;
  v_days int;
  v_w jsonb;
  v_due date;
begin
  if not app_private.is_moodeng_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  if p_kind is null or p_kind not in ('week', 'month') then raise exception 'kind must be week or month' using errcode = '22023'; end if;
  if v_rules is null then raise exception 'a paid_extension_* setting is not a whole number above 0' using errcode = '22023'; end if;
  select * into v_loan from public.loans where id = p_loan_id for update;
  if not found then raise exception 'loan not found'; end if;
  if v_loan.loan_status::text is distinct from 'Lent' then raise exception 'only funded (Lent) loans can be extended'; end if;
  if v_loan.repayment_status::text = 'Paid' then raise exception 'this loan is already fully repaid'; end if;
  if v_loan.due_date is null then raise exception 'this loan has no due date to extend'; end if;
  if p_fee is not null and (p_fee < 0 or p_fee > coalesce(v_loan.loan_amount, 0)) then
    raise exception 'the fee must be between 0 and the amount borrowed' using errcode = '22023';
  end if;
  r := v_rules -> p_kind;
  v_fee := coalesce(round(p_fee, 2), app_private.paid_extension_fee(v_loan.loan_amount, (r ->> 'fee_pct')::int, (r ->> 'min_fee')::int));
  -- Past a holiday or their birthday, as admin_paid_extension_quote says (20261231234000).
  v_due := (v_loan.due_date at time zone case when app_private.is_usable_timezone(v_loan.due_timezone) then v_loan.due_timezone else 'Asia/Manila' end)::date;
  v_days := app_private.next_due_day(v_loan.borrower_user_id, v_due + (r ->> 'days')::int) - v_due;
  v_w := app_private.paid_extension_write(v_loan, auth.uid(), p_kind, v_days, v_fee,
                                          case when p_fee is null then (r ->> 'fee_pct')::numeric end, true, null, p_reason);
  return jsonb_build_object(
    'extension_id', v_w -> 'extension_id', 'loan_id', v_loan.id, 'tracking_id', v_loan.tracking_id,
    'borrower_user_id', v_loan.borrower_user_id, 'lender_user_id', v_loan.lender_user_id,
    'previous_due_date', v_loan.due_date, 'new_due_date', v_w -> 'new_due_date', 'days_extended', v_days,
    'kind', p_kind, 'fee', v_fee, 'total_before', v_w -> 'total_before', 'total_after', v_w -> 'total_after');
end;
$$;
