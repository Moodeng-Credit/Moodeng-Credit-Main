-- Edit a pending request (George, 2026-12-03: "add a request card edit button so people don't have to delete and
-- create a new one"). Deleting and re-posting counted toward the repost cooldown, sent the team a second "new
-- request" post and broke any share link to the old request.
--
-- public.edit_loan_request(loan, amount, due day, reason, split) changes the borrower's OWN request while it is
-- still 'Requested' with no lender. Borrowers have no UPDATE policy on loans, so this SECURITY DEFINER function is
-- the only way in, and it re-checks every rule the insert triggers check for these columns:
--   * Philippines only. Indonesia requests are priced in rupiah and paid out by the team: delete and re-post.
--   * Amount: more than 0, whole cents, and NEVER above what was first asked. Going higher would skip the checks a
--     bigger loan needs (credit limit, caps, income proof); for more, they delete and ask again.
--   * Due day: 7..40 days out (6..41 slack, same as app_private.enforce_new_loan_terms), stored as 00:00 UTC.
--   * Total: always 10% (7.5% in 2 parts), never under $1 more. Same formula as enforce_new_loan_terms.
--   * 2 parts: only over $60 and 28+ days; the parts are built here and checked again by
--     private.enforce_loan_repayment_schedule (it runs on UPDATE too).
--   * A fee discount on the request stays only while the fee is at least 2x the discount (the bind rule); an edit
--     that breaks that, or adds 2 parts to a discounted request, is refused with a plain message.
--   * Reason: 40..1000 characters after trimming (the form's REASON_MIN_LENGTH).
-- The row keeps its id, created_at (so the 7-day board life and share links stay), hold and limit_when_requested.
-- log_loan_state_events records the update like any other.
--
-- ROLLBACK: drop function public.edit_loan_request(uuid, numeric, date, text, boolean); (the card's Edit button
-- then shows the server's error and borrowers can still delete).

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
    v_first_due := v_today + round((p_due_day - v_today) / 2.0)::int;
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

revoke all on function public.edit_loan_request(uuid, numeric, date, text, boolean) from public, anon;
grant execute on function public.edit_loan_request(uuid, numeric, date, text, boolean) to authenticated;
