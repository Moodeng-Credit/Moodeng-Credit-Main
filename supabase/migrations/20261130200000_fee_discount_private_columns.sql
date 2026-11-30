-- Fee discount: the two loan columns move to a team-only table (privacy fix, 2026-11-30).
--
-- 20261130090000_fee_discount.sql put fee_discount_amount and fee_discount_state on public.loans, where anyone who
-- can read a loan row can read them (loans has a table-wide SELECT grant and an "anyone can read loans" policy, and
-- the app selects every column). They now live in public.loan_fee_discounts, like loan_request_tiers and
-- loan_pace_requests: row level security on, no policy, no grant to anon / authenticated. Only the service role and
-- the fee discount's own SECURITY DEFINER functions read or write it.
--
--   * A borrower (or the loan's lender) sees their own loans' discount through public.my_loan_fee_discounts().
--   * Edge functions (service role) merge the table onto the loan rows they read (_shared/feeDiscountRows.ts).
--   * Every function of 20261130090000 that read or wrote the columns is recreated here from its latest body with
--     only the column access changed (the trigger keeps the discount in variables and writes the row once before
--     each return). trg_keep_loan_fee_discount (which stopped borrowers writing the columns) is dropped: a
--     borrower cannot write the new table at all.
--   * Any values already on loans are copied over, then the columns are dropped (under one lock, so nothing is
--     written to them in between). The switch (telegram_bot_settings.fee_discount) is off, so on production
--     nothing changes for anyone.
--
-- Lock order stays as stated in 20261130090000: the loans row first; the discount row is only ever touched while
-- its loans row is held (the trigger: the row being updated; everything else locks the loan first).
-- No foreign key to loans, on purpose (same reason as loan_request_tiers): the row is written from the BEFORE
-- INSERT trigger, when the loan row is not there yet.
--
-- Safe to run twice: every step checks what is already there. Apply AFTER 20261130090000_fee_discount.sql. Do not
-- re-apply 20261130090000 after this file (it would add the columns and the old functions back).

create table if not exists public.loan_fee_discounts (
  loan_id uuid primary key,
  user_id uuid, -- the borrower
  amount numeric,
  state text,
  updated_at timestamptz not null default now()
);
create index if not exists loan_fee_discounts_user_idx on public.loan_fee_discounts (user_id);
alter table public.loan_fee_discounts enable row level security;
revoke all on public.loan_fee_discounts from public, anon, authenticated;
grant all on public.loan_fee_discounts to service_role;
comment on table public.loan_fee_discounts is
  'TEAM ONLY. The fee discount on a loan (was loans.fee_discount_amount / fee_discount_state). amount: while attached, what comes off the borrower''s side; once used, what the reserve covers. state: attached | top_up_pending | sent | absorbed | released | void (a copy of fee_discount_uses.state). Server-set. The borrower and lender of a loan read theirs through public.my_loan_fee_discounts().';

-- Writes a loan's discount row. p_user null = looked up from the loan; no such loan = nothing (like the UPDATE of
-- loans it replaces). p_set_amount false = the amount stays as it is.
create or replace function public.fee_discount_loan_set(p_loan uuid, p_user uuid, p_state text, p_set_amount boolean default false, p_amount numeric default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := p_user;
begin
  if p_loan is null then return; end if;
  if v_user is null then
    select l.borrower_user_id into v_user from public.loans l where l.id = p_loan;
    if not found then return; end if;
  end if;
  insert into public.loan_fee_discounts as d (loan_id, user_id, amount, state, updated_at)
  values (p_loan, v_user, case when p_set_amount then p_amount end, p_state, now())
  on conflict (loan_id) do update
     set state = excluded.state,
         amount = case when p_set_amount then excluded.amount else d.amount end,
         updated_at = now();
end $$;

-- ── recreated from 20261130090000_fee_discount.sql (their latest bodies); only the column access changed ──

create or replace function public.fee_discount_sweep()
returns void language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_loan public.loans;
  v_use public.fee_discount_uses;
  v_fd_state text;
begin
  for r in
    update public.fee_discount_uses u set state = 'void', updated_at = now(), last_error = 'hold expired'
     where u.state = 'held' and u.hold_expires_at <= now()
    returning u.*
  loop
    insert into public.fee_discount_events (kind, user_id, credit_id, amount, detail)
    values ('void', r.user_id, r.credit_id, r.amount, jsonb_build_object('why', 'hold expired'));
  end loop;

  for r in
    select u.id, u.loan_id
      from public.fee_discount_uses u
      left join public.loans l on l.id = u.loan_id
      left join public.loan_fee_discounts d on d.loan_id = u.loan_id
     where u.state = 'attached'
       and (l.id is null or l.refunded_at is not null
            or (l.loan_status::text = 'Requested' and l.created_at < now() - interval '8 days')
            -- closed by hand in a way the repayment trigger did not see (not the trigger's own fallback close)
            or (l.repayment_status::text = 'Paid' and d.state is distinct from 'top_up_pending'))
  loop
    v_loan := null;
    select l.* into v_loan from public.loans l where l.id = r.loan_id for update;
    select d.state into v_fd_state from public.loan_fee_discounts d where d.loan_id = r.loan_id for update;
    select u.* into v_use from public.fee_discount_uses u where u.id = r.id and u.state = 'attached' for update;
    continue when not found;
    if v_loan.id is not null and v_loan.refunded_at is null and v_loan.repayment_status::text = 'Paid' then
      continue when v_fd_state = 'top_up_pending';
      -- Nothing is owed by us; the credit goes back.
      update public.fee_discount_uses set state = 'released', top_up_amount = 0, used_at = now(), updated_at = now() where id = v_use.id;
      perform public.fee_discount_loan_set(v_loan.id, v_loan.borrower_user_id, 'released');
      insert into public.fee_discount_events (kind, user_id, loan_id, credit_id, amount, detail)
      values ('released', v_use.user_id, v_use.loan_id, v_use.credit_id, v_use.amount, jsonb_build_object('why', 'closed without it'));
    elsif v_loan.id is null or v_loan.refunded_at is not null
          or (v_loan.loan_status::text = 'Requested' and v_loan.created_at < now() - interval '8 days') then
      update public.fee_discount_uses set state = 'void', updated_at = now(), last_error = 'loan gone' where id = v_use.id;
      if v_loan.id is not null then
        perform public.fee_discount_loan_set(v_loan.id, v_loan.borrower_user_id, 'void', true, null);
      end if;
      insert into public.fee_discount_events (kind, user_id, loan_id, credit_id, amount, detail)
      values ('void', v_use.user_id, v_use.loan_id, v_use.credit_id, v_use.amount, jsonb_build_object('why', 'loan gone'));
    end if;
  end loop;

  for r in
    update public.fee_discount_credits c set expiry_logged_at = now()
     where c.expires_at <= now() and c.expiry_logged_at is null
       and not exists (select 1 from public.fee_discount_uses u
                        where u.credit_id = c.id and u.state in ('held', 'attached', 'top_up_pending', 'claimed', 'sent', 'absorbed'))
    returning c.*
  loop
    insert into public.fee_discount_events (kind, user_id, credit_id, amount, loan_id)
    values ('expired', r.user_id, r.id, r.amount, r.earned_loan_id);
  end loop;
end $$;

create or replace function public.fee_discount_bind_on_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_use public.fee_discount_uses;
begin
  -- Nobody inserts a loan with a discount already on it: a row left under this id (a deleted loan's) goes.
  begin
    delete from public.loan_fee_discounts where loan_id = new.id;
  exception when others then
    raise warning 'fee_discount_bind_on_insert (clear): %', sqlerrm;
  end;
  begin
    if new.borrower_user_id is null or new.id is null then return new; end if;
    -- Only the borrower's own insert binds their hold.
    if auth.uid() is distinct from new.borrower_user_id then return new; end if;
    select u.* into v_use from public.fee_discount_uses u
     where u.user_id = new.borrower_user_id and u.state = 'held' and u.hold_expires_at > now()
     for update;
    if not found then return new; end if;
    if new.market is not distinct from 'ID'
       or new.loan_status::text <> 'Requested'
       or public.fee_discount_has_plan(new.repayment_schedule)
       or coalesce(new.total_repayment_amount, 0) - coalesce(new.loan_amount, 0) < 2 * v_use.amount
    then
      return new; -- the hold simply expires
    end if;
    update public.fee_discount_uses
       set loan_id = new.id, state = 'attached', hold_expires_at = null, updated_at = now()
     where id = v_use.id;
    insert into public.fee_discount_events (kind, user_id, loan_id, credit_id, amount)
    values ('attached', v_use.user_id, new.id, v_use.credit_id, v_use.amount);
    perform public.fee_discount_loan_set(new.id, new.borrower_user_id, 'attached', true, v_use.amount);
  exception when others then
    -- everything in this block, the discount row included, is undone
    raise warning 'fee_discount_bind_on_insert: %', sqlerrm;
  end;
  return new;
end $$;

create or replace function public.fee_discount_on_repayment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_original public.loans;
  v_use public.fee_discount_uses;
  v_shortfall numeric;
  v_top_up numeric;
  v_reserve text;
  v_limit integer;
  v_absorbed boolean;
  v_repair boolean := coalesce(current_setting('moodeng.fee_discount_repair', true), '') = '1';
  v_min_days numeric;
  v_error text;
  -- The loan's discount (public.loan_fee_discounts; it used to be two loans columns): read once here,
  -- changed in these variables, written back once before each return.
  v_fd_amount numeric;
  v_fd_state text;
  v_fd_amount0 numeric;
  v_fd_state0 text;
  v_fd_amount_orig numeric;
  v_fd_state_orig text;
begin
  -- The loans row is held by this UPDATE; the discount row next, then the use row (the stated lock order).
  -- If it can't be read the loan is treated as having no discount (logged), never a failed payment.
  begin
    select d.amount, d.state into v_fd_amount, v_fd_state from public.loan_fee_discounts d where d.loan_id = new.id for update;
  exception when others then
    v_fd_amount := null;
    v_fd_state := null;
    perform public.fee_discount_log_error(new.id, 'loan_discount_row', sqlerrm, jsonb_build_object('read', true));
  end;
  v_fd_amount0 := v_fd_amount;
  v_fd_state0 := v_fd_state;

  -- A. The due date was pushed out when the loan was already overdue: it can never earn a discount.
  --    (Borrowers cannot change due_date at all; this is the team's extension or a hand edit.)
  if new.due_date is distinct from old.due_date and old.due_date is not null and new.due_date > old.due_date
     and old.loan_status::text = 'Lent' then
    begin
      if now() >= app_private.loan_past_due_at(old) then
        insert into public.fee_discount_no_earn (loan_id, why) values (new.id, 'extended after going overdue')
        on conflict (loan_id) do nothing;
      end if;
    exception when others then
      raise warning 'fee_discount_on_repayment (extension): %', sqlerrm;
    end;
  end if;

  -- B. A payment plan was added to a loan that has a discount: the discount goes back to them, unused.
  if v_fd_state = 'attached' and public.fee_discount_has_plan(new.repayment_schedule)
     and not public.fee_discount_has_plan(old.repayment_schedule) then
    begin
      select u.* into v_use from public.fee_discount_uses u where u.loan_id = new.id and u.state = 'attached' for update;
      if found then
        update public.fee_discount_uses set state = 'released', top_up_amount = 0, updated_at = now(), last_error = 'payment plan added' where id = v_use.id;
        insert into public.fee_discount_events (kind, user_id, loan_id, credit_id, amount, detail)
        values ('released', v_use.user_id, new.id, v_use.credit_id, v_use.amount, jsonb_build_object('why', 'payment plan added'));
      end if;
      v_fd_state := 'released';
    exception when others then
      raise warning 'fee_discount_on_repayment (plan): %', sqlerrm;
    end;
  end if;

  -- Only when money came in or the loan was closed (or the repair asks), never for a loan already Paid.
  if coalesce(old.repayment_status::text, '') = 'Paid' then
    if v_fd_state is distinct from v_fd_state0 or v_fd_amount is distinct from v_fd_amount0 then
      begin
        perform public.fee_discount_loan_set(new.id, new.borrower_user_id, v_fd_state, true, v_fd_amount);
      exception when others then
        perform public.fee_discount_log_error(new.id, 'loan_discount_row', sqlerrm, jsonb_build_object('state', v_fd_state, 'amount', v_fd_amount));
      end;
    end if;
    return new;
  end if;
  if not v_repair and coalesce(new.repaid_amount, 0) <= coalesce(old.repaid_amount, 0)
     and coalesce(new.repayment_status::text, '') <> 'Paid' then
    if v_fd_state is distinct from v_fd_state0 or v_fd_amount is distinct from v_fd_amount0 then
      begin
        perform public.fee_discount_loan_set(new.id, new.borrower_user_id, v_fd_state, true, v_fd_amount);
      exception when others then
        perform public.fee_discount_log_error(new.id, 'loan_discount_row', sqlerrm, jsonb_build_object('state', v_fd_state, 'amount', v_fd_amount));
      end;
    end if;
    return new;
  end if;
  -- Borrowers can't write repaid_amount / repayment_status at all: trg_enforce_loan_money_columns raises after
  -- this trigger and the whole statement, including anything written here, rolls back.
  v_original := new;
  v_fd_amount_orig := v_fd_amount;
  v_fd_state_orig := v_fd_state;

  begin
    -- 1. A discounted loan: does this payment settle the borrower's side?
    if v_fd_state = 'attached' then
      select u.* into v_use from public.fee_discount_uses u where u.loan_id = new.id and u.state = 'attached' for update;
      if found and new.loan_status::text = 'Lent' and new.refunded_at is null then
        v_shortfall := round(new.total_repayment_amount - coalesce(new.repaid_amount, 0), 6);
        if new.repayment_status::text = 'Paid' or v_shortfall <= 0.005 then
          -- They paid the whole total themselves: nothing to top up, and the discount goes back to them unused.
          update public.fee_discount_uses
             set state = 'released', borrower_paid = coalesce(new.repaid_amount, 0), top_up_amount = 0, used_at = now(), updated_at = now()
           where id = v_use.id;
          insert into public.fee_discount_events (kind, user_id, loan_id, credit_id, amount, detail)
          values ('released', v_use.user_id, new.id, v_use.credit_id, v_use.amount, jsonb_build_object('why', 'paid in full without it'));
          v_fd_state := 'released';
        elsif v_shortfall <= v_use.amount + 0.005 then
          v_top_up := least(v_use.amount, v_shortfall);
          v_reserve := lower(public.fee_discount_setting('fee_discount_reserve_wallet'));
          v_absorbed := v_reserve <> '' and lower(coalesce(new.lender_wallet, '')) = v_reserve;
          update public.fee_discount_uses
             set state = case when v_absorbed then 'absorbed' else 'top_up_pending' end,
                 borrower_paid = coalesce(new.repaid_amount, 0), top_up_amount = v_top_up,
                 destination = lower(new.lender_wallet), reserve_wallet = nullif(v_reserve, ''),
                 used_at = now(), settled_at = case when v_absorbed then now() end, updated_at = now()
           where id = v_use.id;
          insert into public.fee_discount_events (kind, user_id, loan_id, credit_id, amount, detail)
          values ('used', v_use.user_id, new.id, v_use.credit_id, v_top_up,
                  jsonb_build_object('borrower_paid', coalesce(new.repaid_amount, 0), 'total', new.total_repayment_amount)),
                 (case when v_absorbed then 'absorbed' else 'top_up_pending' end, v_use.user_id, new.id, v_use.credit_id, v_top_up,
                  jsonb_build_object('destination', lower(new.lender_wallet)));
          -- The borrower's obligation is met: the loan closes in full, now, whatever happens to our top-up.
          -- LIMIT FORMULA: the line below is a copy of the one in public.record_loan_payment (currently
          -- 20261129100000_ladder_five_groups.sql, section 10e: floor $10, cap $135). record_loan_payment sees
          -- this payment as a part payment and records no limit, so it is recorded here. The two copies in
          -- this function must stay identical to that one: src/test/feeDiscountLimitFormula.test.ts fails if
          -- they differ. APPLY this file after the ladder file, so both are live together.
          if new.credit_limit_at_repayment is null then
            select case when u.is_world_id::text = 'ACTIVE' or u.is_didit::text = 'ACTIVE'
                        then least(greatest(coalesce(nullif(greatest(u.cs, 0), 0), 15), 10), 135) end
              into v_limit from public.users u where u.id = new.borrower_user_id;
            new.credit_limit_at_repayment := v_limit;
          end if;
          new.repaid_amount := new.total_repayment_amount;
          new.repayment_status := 'Paid'::public.repayment_status;
          new.repaid_at := coalesce(new.repaid_at, now());
          v_fd_amount := v_top_up; -- from here on: what the reserve covers
          v_fd_state := case when v_absorbed then 'absorbed' else 'top_up_pending' end;
        end if;
        -- else: a part payment that leaves more than the discount. Nothing changes.
      end if;
    end if;

    -- 2. Earning: this loan just closed, in full and on time by the app's own rule
    --    (app_private.is_loan_repaid_on_time: paid by the borrower up to the total, not a test loan, not
    --    refunded, before the due day ends in the loan's zone, no part of a payment plan late), at least
    --    N days after it was funded, and never extended after going overdue.
    if new.repayment_status::text = 'Paid'
       and new.borrower_user_id is not null
       and new.market is distinct from 'ID'
       and new.total_repayment_amount - new.loan_amount > 0
       and public.fee_discount_enabled_for(new.borrower_user_id)
       and app_private.is_loan_repaid_on_time(new)
    then
      v_min_days := public.fee_discount_number('fee_discount_min_days_funded', 7);
      if new.funded_at is not null
         and coalesce(new.repaid_at, now()) >= new.funded_at + make_interval(secs => (v_min_days * 86400)::int)
         and not exists (select 1 from public.fee_discount_no_earn n where n.loan_id = new.id)
         and not exists (select 1 from public.loan_extensions e
                          where e.loan_id = new.id
                            and e.created_at >= app_private.loan_day_end((e.previous_due_date at time zone 'UTC')::date, new.due_timezone))
      then
        perform pg_catalog.pg_advisory_xact_lock(20261130, pg_catalog.hashtext(new.borrower_user_id::text));
        if not exists (select 1 from public.fee_discount_credits c
                        where c.user_id = new.borrower_user_id and c.earned_at > now() - interval '30 days') then
          insert into public.fee_discount_credits (user_id, earned_loan_id, amount, expires_at)
          values (new.borrower_user_id, new.id, 1, now() + interval '60 days')
          on conflict (earned_loan_id) do nothing;
          if found then
            insert into public.fee_discount_events (kind, user_id, loan_id, amount, credit_id)
            select 'earned', c.user_id, c.earned_loan_id, c.amount, c.id from public.fee_discount_credits c where c.earned_loan_id = new.id;
          end if;
        end if;
      end if;
    end if;
    if v_fd_state is distinct from v_fd_state0 or v_fd_amount is distinct from v_fd_amount0 then
      perform public.fee_discount_loan_set(new.id, new.borrower_user_id, v_fd_state, true, v_fd_amount);
    end if;
  exception when others then
    -- Everything written in the block above is undone. The borrower must not be stranded by OUR error.
    v_error := sqlerrm;
    raise warning 'fee_discount_on_repayment: %', v_error;
    new := v_original;
    v_fd_amount := v_fd_amount_orig;
    v_fd_state := v_fd_state_orig;
    v_shortfall := round(new.total_repayment_amount - coalesce(new.repaid_amount, 0), 6);
    if v_fd_state = 'attached' and new.loan_status::text = 'Lent' and new.refunded_at is null
       and coalesce(new.repayment_status::text, '') <> 'Paid'
       and v_shortfall > 0.005 and v_shortfall <= coalesce(v_fd_amount, 0) + 0.005
    then
      begin
        if new.credit_limit_at_repayment is null then
          select case when u.is_world_id::text = 'ACTIVE' or u.is_didit::text = 'ACTIVE'
                      then least(greatest(coalesce(nullif(greatest(u.cs, 0), 0), 15), 10), 135) end
            into v_limit from public.users u where u.id = new.borrower_user_id;
          new.credit_limit_at_repayment := v_limit;
        end if;
      exception when others then
        null;
      end;
      perform public.fee_discount_log_error(new.id, 'repayment', v_error,
        jsonb_build_object('closed_for_borrower', true, 'borrower_paid', coalesce(new.repaid_amount, 0), 'top_up', least(v_fd_amount, v_shortfall)));
      v_fd_amount := least(v_fd_amount, v_shortfall);
      new.repaid_amount := new.total_repayment_amount;
      new.repayment_status := 'Paid'::public.repayment_status;
      new.repaid_at := coalesce(new.repaid_at, now());
      v_fd_state := 'top_up_pending';
    else
      perform public.fee_discount_log_error(new.id, 'repayment', v_error, jsonb_build_object('closed_for_borrower', false));
    end if;
    if v_fd_state is distinct from v_fd_state0 or v_fd_amount is distinct from v_fd_amount0 then
      begin
        perform public.fee_discount_loan_set(new.id, new.borrower_user_id, v_fd_state, true, v_fd_amount);
      exception when others then
        perform public.fee_discount_log_error(new.id, 'loan_discount_row', sqlerrm, jsonb_build_object('state', v_fd_state, 'amount', v_fd_amount));
      end;
    end if;
    return new;
  end;
  return new;
end $$;

create or replace function public.fee_discount_repair()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_loan public.loans;
  v_use public.fee_discount_uses;
  v_top numeric;
  v_reserve text := lower(public.fee_discount_setting('fee_discount_reserve_wallet'));
  v_absorbed boolean;
  v_closed integer := 0;
  v_finished integer := 0;
  v_orphans integer := 0;
  v_fd_state text;
  v_fd_amount numeric;
begin
  perform public.fee_discount_lock();

  for r in
    select l.id from public.loans l join public.fee_discount_uses u on u.loan_id = l.id
      join public.loan_fee_discounts d on d.loan_id = l.id
     where u.state = 'attached' and d.state = 'attached' and l.loan_status::text = 'Lent'
       and l.refunded_at is null and coalesce(l.repayment_status::text, '') <> 'Paid'
       and l.total_repayment_amount - coalesce(l.repaid_amount, 0) <= u.amount + 0.005
  loop
    perform set_config('moodeng.fee_discount_repair', '1', true);
    -- repayment_status is named in SET on purpose: the trigger changes it to Paid, and the AFTER UPDATE OF
    -- repayment_status triggers (loan state events, risk, the pace engine's trg_pace_repaid) only fire when
    -- the statement names the column.
    update public.loans set repaid_amount = repaid_amount, repayment_status = repayment_status where id = r.id;
    perform set_config('moodeng.fee_discount_repair', '', true);
    v_closed := v_closed + 1;
  end loop;

  for r in
    select u.id, u.loan_id from public.fee_discount_uses u join public.loans l on l.id = u.loan_id
      join public.loan_fee_discounts d on d.loan_id = l.id
     where u.state = 'attached' and l.repayment_status::text = 'Paid' and d.state = 'top_up_pending'
  loop
    select l.* into v_loan from public.loans l where l.id = r.loan_id for update;
    select d.state, d.amount into v_fd_state, v_fd_amount from public.loan_fee_discounts d where d.loan_id = r.loan_id for update;
    select u.* into v_use from public.fee_discount_uses u where u.id = r.id and u.state = 'attached' for update;
    continue when not found or v_loan.id is null or v_fd_state is distinct from 'top_up_pending';
    v_top := least(v_use.amount, coalesce(v_fd_amount, v_use.amount));
    v_absorbed := v_reserve <> '' and lower(coalesce(v_loan.lender_wallet, '')) = v_reserve;
    update public.fee_discount_uses
       set state = case when v_absorbed then 'absorbed' else 'top_up_pending' end,
           borrower_paid = v_loan.total_repayment_amount - v_top, top_up_amount = v_top,
           destination = lower(v_loan.lender_wallet), reserve_wallet = nullif(v_reserve, ''),
           used_at = coalesce(v_loan.repaid_at, now()), settled_at = case when v_absorbed then now() end, updated_at = now()
     where id = v_use.id;
    if v_absorbed then
      perform public.fee_discount_loan_set(v_loan.id, v_loan.borrower_user_id, 'absorbed');
    end if;
    insert into public.fee_discount_events (kind, user_id, loan_id, credit_id, amount, detail)
    values ('repaired', v_use.user_id, v_loan.id, v_use.credit_id, v_top, jsonb_build_object('to', case when v_absorbed then 'absorbed' else 'top_up_pending' end));
    v_finished := v_finished + 1;
  end loop;

  for r in
    select l.id from public.loans l join public.loan_fee_discounts d on d.loan_id = l.id
     where d.state = 'top_up_pending'
       and not exists (select 1 from public.fee_discount_uses u where u.loan_id = l.id)
       and not exists (select 1 from public.fee_discount_errors e where e.loan_id = l.id and e.place = 'repair')
  loop
    perform public.fee_discount_log_error(r.id, 'repair', 'loan says top_up_pending but has no discount row', null);
    v_orphans := v_orphans + 1;
  end loop;

  return jsonb_build_object('closed', v_closed, 'finished', v_finished, 'orphans', v_orphans);
end $$;

create or replace function public.fee_discount_claim_top_up(
  p_loan_id uuid, p_allowance_micros bigint, p_balance_micros bigint, p_spender text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_use public.fee_discount_uses;
  v_loan public.loans;
  v_reserve text := lower(public.fee_discount_setting('fee_discount_reserve_wallet'));
  v_spender text := lower(public.fee_discount_setting('fee_discount_spender_wallet'));
  v_max numeric := public.fee_discount_number('fee_discount_max_top_up', 2);
  v_cap numeric := public.fee_discount_number('fee_discount_daily_cap', 20);
  v_amount numeric;
  v_dest text;
  v_error text;
  v_first boolean;
  v_attempt public.fee_discount_top_up_attempts;
  v_no integer;
begin
  perform public.fee_discount_lock();
  select l.* into v_loan from public.loans l where l.id = p_loan_id for update;
  select u.* into v_use from public.fee_discount_uses u where u.loan_id = p_loan_id for update;
  if not found then return jsonb_build_object('error', 'no_discount'); end if;
  if v_use.state <> 'top_up_pending' then return jsonb_build_object('error', 'not_pending', 'state', v_use.state); end if;
  if v_use.needs_person_at is not null then return jsonb_build_object('error', 'needs_person'); end if;
  if exists (select 1 from public.fee_discount_top_up_attempts a
              where a.loan_id = p_loan_id and a.outcome in ('prepared', 'broadcast', 'confirmed')) then
    return jsonb_build_object('error', 'in_flight');
  end if;
  v_amount := v_use.top_up_amount;
  v_dest := lower(coalesce(v_loan.lender_wallet, ''));

  -- The lender wallet changed since the borrower's side was settled: a person decides where the dollar goes.
  if v_use.destination is not null and v_dest <> v_use.destination then
    update public.fee_discount_uses
       set needs_person_at = now(), needs_person_note = 'the lender wallet changed after the repayment (was ' || v_use.destination || ', now ' || v_dest || ')',
           last_error = 'destination_changed', updated_at = now()
     where id = v_use.id;
    insert into public.fee_discount_events (kind, user_id, loan_id, credit_id, amount, detail)
    values ('needs_person', v_use.user_id, p_loan_id, v_use.credit_id, v_amount, jsonb_build_object('why', 'destination_changed', 'was', v_use.destination, 'now', v_dest));
    return jsonb_build_object('error', 'destination_changed', 'alert', true, 'amount', v_amount, 'destination', v_use.destination);
  end if;

  -- The lender wallet IS the reserve: nothing to move.
  if v_reserve <> '' and v_dest = v_reserve then
    update public.fee_discount_uses set state = 'absorbed', settled_at = now(), updated_at = now(), last_error = null where id = v_use.id;
    perform public.fee_discount_loan_set(p_loan_id, null, 'absorbed');
    insert into public.fee_discount_events (kind, user_id, loan_id, credit_id, amount, detail)
    values ('absorbed', v_use.user_id, p_loan_id, v_use.credit_id, v_amount, jsonb_build_object('destination', v_dest));
    return jsonb_build_object('absorbed', true);
  end if;

  v_error := case
    when v_loan.id is null then 'loan_missing'
    when v_loan.market is not distinct from 'ID' then 'market'
    when v_reserve !~ '^0x[0-9a-f]{40}$' then 'no_reserve'
    when v_spender !~ '^0x[0-9a-f]{40}$' or lower(coalesce(p_spender, '')) <> v_spender then 'spender_mismatch'
    when v_dest !~ '^0x[0-9a-f]{40}$' then 'bad_destination'
    when v_amount is null or v_amount <= 0 then 'bad_amount'
    when v_amount > v_max then 'over_max'
    when public.fee_discount_used_today() + v_amount > v_cap then 'daily_cap'
    when coalesce(p_allowance_micros, 0) < round(v_amount * 1000000) then 'allowance_low'
    when coalesce(p_balance_micros, 0) < round(v_amount * 1000000) then 'balance_low'
    else null end;

  if v_error is not null then
    v_first := v_use.alerted_at is null;
    update public.fee_discount_uses set last_error = v_error, alerted_at = coalesce(alerted_at, now()), updated_at = now() where id = v_use.id;
    insert into public.fee_discount_events (kind, user_id, loan_id, credit_id, amount, detail)
    values ('top_up_failed', v_use.user_id, p_loan_id, v_use.credit_id, v_amount, jsonb_build_object('why', v_error));
    return jsonb_build_object('error', v_error, 'alert', v_first, 'amount', v_amount, 'destination', v_dest);
  end if;

  select coalesce(max(a.attempt_no), 0) + 1 into v_no from public.fee_discount_top_up_attempts a where a.loan_id = p_loan_id;
  insert into public.fee_discount_top_up_attempts (use_id, loan_id, attempt_no, amount, from_wallet, to_wallet, spender)
  values (v_use.id, p_loan_id, v_no, v_amount, v_reserve, v_dest, v_spender)
  returning * into v_attempt;
  update public.fee_discount_uses set state = 'claimed', destination = v_dest, updated_at = now() where id = v_use.id;
  insert into public.fee_discount_events (kind, user_id, loan_id, credit_id, amount, detail)
  values ('top_up_claimed', v_use.user_id, p_loan_id, v_use.credit_id, v_amount, jsonb_build_object('attempt', v_no, 'destination', v_dest));
  return jsonb_build_object('claim', jsonb_build_object(
    'attempt_id', v_attempt.id, 'attempt_no', v_no, 'from', v_reserve, 'to', v_dest,
    'amount_micros', round(v_amount * 1000000)::bigint, 'vault', v_loan.vault_address is not null,
    'tracking_id', v_loan.tracking_id));
end $$;

create or replace function public.fee_discount_attempt_result(
  p_attempt uuid, p_outcome text, p_detail text default null,
  p_expect_outcome text default null, p_expect_tx_hash text default null, p_proof jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_attempt public.fee_discount_top_up_attempts;
  v_use public.fee_discount_uses;
  v_loan_id uuid;
begin
  if p_outcome not in ('confirmed', 'reverted', 'dead') then return jsonb_build_object('error', 'bad_outcome'); end if;
  perform public.fee_discount_lock();
  select a.loan_id into v_loan_id from public.fee_discount_top_up_attempts a where a.id = p_attempt;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
  -- loans row, use row, then the attempt row
  perform 1 from public.loans l where l.id = v_loan_id for update;
  select u.* into v_use from public.fee_discount_uses u where u.loan_id = v_loan_id for update;
  select a.* into v_attempt from public.fee_discount_top_up_attempts a where a.id = p_attempt for update;
  if v_attempt.outcome = p_outcome then return jsonb_build_object('ok', true, 'already', true); end if;
  if v_attempt.outcome not in ('prepared', 'broadcast') then return jsonb_build_object('error', 'settled', 'outcome', v_attempt.outcome); end if;
  if p_expect_outcome is null
     or v_attempt.outcome <> p_expect_outcome
     or v_attempt.tx_hash is distinct from lower(p_expect_tx_hash) then
    return jsonb_build_object('error', 'moved', 'outcome', v_attempt.outcome, 'tx_hash', v_attempt.tx_hash);
  end if;
  if p_outcome in ('confirmed', 'reverted') and v_attempt.tx_hash is null then return jsonb_build_object('error', 'no_hash'); end if;
  if p_outcome = 'dead' and v_attempt.tx_hash is null and v_attempt.created_at > now() - interval '15 minutes' then
    return jsonb_build_object('error', 'too_soon');
  end if;

  -- "reverted" and "dead (with a hash)" both allow a second transfer: both need the proof.
  if p_outcome in ('dead', 'reverted') and v_attempt.tx_hash is not null then
    if p_proof is null
       or (p_outcome = 'dead' and (coalesce(p_proof ->> 'nonce_used_by', '') !~* '^0x[0-9a-f]{64}$'
                                   or lower(p_proof ->> 'nonce_used_by') = v_attempt.tx_hash))
       or (p_outcome = 'reverted' and coalesce(p_proof ->> 'receipt_reverted', '') <> 'true')
       or coalesce((p_proof ->> 'blocks_since_signed')::numeric, 0) < 20
       or coalesce((p_proof ->> 'scan1_unexplained')::numeric, 1) <> 0
       or coalesce((p_proof ->> 'scan2_unexplained')::numeric, 1) <> 0
       or (p_proof ->> 'scan1_at') is null or (p_proof ->> 'scan2_at') is null
       or (p_proof ->> 'scan2_at')::timestamptz < (p_proof ->> 'scan1_at')::timestamptz + interval '30 seconds'
       or (p_proof ->> 'scan1_at')::timestamptz < v_attempt.signed_at
       or v_attempt.signed_at is null or v_attempt.signed_at > now() - interval '10 minutes'
    then
      return jsonb_build_object('error', 'proof_required');
    end if;
  end if;

  update public.fee_discount_top_up_attempts set outcome = p_outcome, detail = p_detail, proof = p_proof, updated_at = now() where id = p_attempt;

  if p_outcome = 'confirmed' then
    update public.fee_discount_uses
       set state = 'sent', tx_hash = v_attempt.tx_hash, settled_at = now(), last_error = null,
           needs_person_at = null, needs_person_note = null, updated_at = now()
     where id = v_use.id;
    perform public.fee_discount_loan_set(v_attempt.loan_id, null, 'sent');
    insert into public.used_payment_hashes (hash, loan_id) values (v_attempt.tx_hash, v_attempt.loan_id) on conflict (hash) do nothing;
    insert into public.fee_discount_events (kind, user_id, loan_id, credit_id, amount, tx_hash, detail)
    values ('top_up_sent', v_use.user_id, v_attempt.loan_id, v_use.credit_id, v_attempt.amount, v_attempt.tx_hash,
            jsonb_build_object('from', v_attempt.from_wallet, 'to', v_attempt.to_wallet, 'attempt', v_attempt.attempt_no));
  else
    update public.fee_discount_uses
       set state = 'top_up_pending', last_error = coalesce(p_detail, p_outcome), updated_at = now()
     where id = v_use.id and state = 'claimed';
    insert into public.fee_discount_events (kind, user_id, loan_id, credit_id, amount, tx_hash, detail)
    values ('top_up_failed', v_use.user_id, v_attempt.loan_id, v_use.credit_id, v_attempt.amount, v_attempt.tx_hash,
            jsonb_build_object('why', p_outcome, 'detail', p_detail, 'attempt', v_attempt.attempt_no, 'proof', p_proof));
  end if;
  return jsonb_build_object('ok', true);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
  return jsonb_build_object('error', 'proof_required');
end $$;

create or replace function public.fee_discount_admin_resolve(p_loan_id uuid, p_note text, p_tx_hash text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_use public.fee_discount_uses;
  v_hash text := nullif(lower(btrim(coalesce(p_tx_hash, ''))), '');
begin
  if not exists (select 1 from public.admin_users a where a.user_id = auth.uid() and a.active and a.role = 'owner') then
    raise exception 'Only the owner can resolve a top-up by hand' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_note, ''))) < 5 then return jsonb_build_object('error', 'note_required'); end if;
  if v_hash is not null and v_hash !~ '^0x[0-9a-f]{64}$' then return jsonb_build_object('error', 'bad_hash'); end if;
  perform public.fee_discount_lock();
  perform 1 from public.loans l where l.id = p_loan_id for update;
  select u.* into v_use from public.fee_discount_uses u where u.loan_id = p_loan_id for update;
  if not found or v_use.state not in ('top_up_pending', 'claimed') then return jsonb_build_object('error', 'not_pending'); end if;
  if v_hash is not null and public.fee_discount_hash_explained(v_hash, p_loan_id) then return jsonb_build_object('error', 'hash_belongs_to_another_loan'); end if;

  update public.fee_discount_top_up_attempts a
     set outcome = case when v_hash is not null and a.tx_hash = v_hash then 'confirmed' else 'dead' end,
         detail = 'resolved by hand: ' || left(p_note, 300), updated_at = now()
   where a.loan_id = p_loan_id and a.outcome in ('prepared', 'broadcast');
  update public.fee_discount_uses
     set state = 'sent', tx_hash = v_hash, settled_at = now(), resolved_note = left(p_note, 500),
         needs_person_at = null, last_error = null, updated_at = now()
   where id = v_use.id;
  perform public.fee_discount_loan_set(p_loan_id, null, 'sent');
  if v_hash is not null then
    insert into public.used_payment_hashes (hash, loan_id) values (v_hash, p_loan_id) on conflict (hash) do nothing;
  end if;
  insert into public.fee_discount_events (kind, user_id, loan_id, credit_id, amount, tx_hash, detail)
  values ('resolved_by_hand', auth.uid(), p_loan_id, v_use.credit_id, v_use.top_up_amount, v_hash, jsonb_build_object('note', left(p_note, 500)));
  return jsonb_build_object('ok', true);
end $$;

-- Messenger repay-reminder template (latest body: 20261130090000): the attached discount now comes from the table.
create or replace function private.messenger_reminder_candidates()
returns table (
   loan_id uuid, user_id uuid, due_on date, kind text, contact_id text,
   first_name text, facebook_name text, username text, amount_text text, due_text text
)
language sql stable security definer set search_path = ''
as $$
   with open_loans as (
      select l.id, l.borrower_user_id, coalesce(nullif(l.due_timezone, ''), 'Asia/Manila') tz,
             coalesce(l.repaid_amount, 0) repaid, l.total_repayment_amount total, l.due_date, l.repayment_schedule,
             -- fee discount: what comes off the borrower's side while it is attached (else 0)
             coalesce((select d.amount from public.loan_fee_discounts d where d.loan_id = l.id and d.state = 'attached'), 0) discount
        from public.loans l
       where l.loan_status = 'Lent' and l.repayment_status in ('Unpaid', 'Partial')
         and l.total_repayment_amount > coalesce(l.repaid_amount, 0)
   ),
   due as (
      -- single-payment loans
      select o.id, o.borrower_user_id, o.tz, (o.due_date at time zone o.tz)::date due_on, greatest(o.total - o.repaid - o.discount, 0) owed
        from open_loans o
       where o.repayment_schedule is null or jsonb_typeof(o.repayment_schedule) <> 'array' or jsonb_array_length(o.repayment_schedule) = 0
      union all
      -- two-payment loans: the first part not yet covered by what they repaid
      (select distinct on (o.id) o.id, o.borrower_user_id, o.tz, (p.part ->> 'due')::date, least(p.cum - o.repaid, greatest(o.total - o.repaid - o.discount, 0))
        from open_loans o
        cross join lateral (
           select s.part, sum((s.part ->> 'amount')::numeric) over (order by s.n) cum
             from jsonb_array_elements(o.repayment_schedule) with ordinality s (part, n)
        ) p
       where jsonb_typeof(o.repayment_schedule) = 'array' and p.cum > o.repaid
       order by o.id, (p.part ->> 'due')::date)
   ),
   kinds as (
      select d.*, case ((d.due_on - (now() at time zone d.tz)::date))
                     when 2 then 'due_2d' when 0 then 'due_today' when -1 then 'overdue_1' end kind
        from due d
   )
   select k.id, u.id, k.due_on, k.kind, u.messenger_psid,
          split_part(trim(coalesce(nullif(trim(u.display_name), ''), nullif(trim(u.facebook_name), ''), u.username, 'there')), ' ', 1),
          u.facebook_name, u.username,
          '$' || rtrim(rtrim(round(k.owed, 2)::text, '0'), '.'),
          to_char(k.due_on, 'Dy FMDD Mon')
     from kinds k
     join public.users u on u.id = k.borrower_user_id
    where k.kind is not null
      and k.owed > 0
      and u.messenger_psid is not null and u.messenger_verified_at is not null
      -- Outside Messenger's 24h window (no message to the Page in the last 23h): Meta refuses the plain
      -- reminder, so the template goes. Inside it, loan-due-notifications' own message still arrives.
      and not exists (
             select 1 from public.messenger_contacts mc
              where mc.contact_id = u.messenger_psid and mc.last_seen_at > now() - interval '23 hours');
$$;
revoke all on function private.messenger_reminder_candidates() from public, anon, authenticated;

-- ── the borrower's (and lender's) own view ─────────────────────────────────────────────────────────────
-- The discount on the loans the caller borrowed or funded. Nothing for anyone else's loans, nothing signed out.
create or replace function public.my_loan_fee_discounts()
returns table (loan_id uuid, amount numeric, state text)
language sql stable security definer set search_path = '' as $$
  select d.loan_id, d.amount, d.state
    from public.loan_fee_discounts d
    join public.loans l on l.id = d.loan_id
   where auth.uid() is not null
     and (l.borrower_user_id = auth.uid() or l.lender_user_id = auth.uid());
$$;

-- ── the columns go: borrowers can't write the new table, so their guard trigger goes too ───────────────
do $$
declare
  v_has_amount boolean;
  v_has_state boolean;
  v_copied integer := 0;
begin
  select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'loans' and column_name = 'fee_discount_amount'),
         exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'loans' and column_name = 'fee_discount_state')
    into v_has_amount, v_has_state;
  -- Short lock waits: if loans is busy this fails fast and can be run again, instead of queueing every borrower.
  perform set_config('lock_timeout', '5s', true);
  execute 'drop trigger if exists trg_keep_loan_fee_discount on public.loans';
  if v_has_amount or v_has_state then
    -- One lock from the copy to the drop: nothing can write the columns in between.
    execute 'lock table public.loans in access exclusive mode';
    execute format(
      'insert into public.loan_fee_discounts (loan_id, user_id, amount, state)
       select l.id, l.borrower_user_id, %s, %s from public.loans l where %s
       on conflict (loan_id) do update set amount = excluded.amount, state = excluded.state, updated_at = now()',
      case when v_has_amount then 'l.fee_discount_amount' else 'null::numeric' end,
      case when v_has_state then 'l.fee_discount_state' else 'null::text' end,
      concat_ws(' or ', case when v_has_amount then 'l.fee_discount_amount is not null' end,
                        case when v_has_state then 'l.fee_discount_state is not null' end));
    get diagnostics v_copied = row_count;
    execute 'alter table public.loans drop column if exists fee_discount_amount, drop column if exists fee_discount_state';
  end if;
  raise notice 'fee_discount_private_columns: % loan discount row(s) copied; loans columns dropped: %', v_copied, (v_has_amount or v_has_state);
end $$;
drop function if exists public.fee_discount_keep_loan_columns();

-- ── grants ─────────────────────────────────────────────────────────────────────────────────────────────
revoke all on function public.fee_discount_loan_set(uuid, uuid, text, boolean, numeric) from public, anon, authenticated;
grant execute on function public.fee_discount_loan_set(uuid, uuid, text, boolean, numeric) to service_role;
do $$
declare f text;
begin
  -- Recreated above; CREATE OR REPLACE keeps their grants, restated here so this file stands on its own.
  foreach f in array array[
    'public.fee_discount_sweep()', 'public.fee_discount_bind_on_insert()', 'public.fee_discount_on_repayment()',
    'public.fee_discount_repair()', 'public.fee_discount_claim_top_up(uuid, bigint, bigint, text)',
    'public.fee_discount_attempt_result(uuid, text, text, text, text, jsonb)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
revoke all on function public.fee_discount_admin_resolve(uuid, text, text) from public, anon;
grant execute on function public.fee_discount_admin_resolve(uuid, text, text) to authenticated;
revoke all on function private.messenger_reminder_candidates() from public, anon, authenticated;
revoke all on function public.my_loan_fee_discounts() from public, anon;
grant execute on function public.my_loan_fee_discounts() to authenticated, service_role;
