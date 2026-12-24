-- "Old loan" plan (George, 2026-12-24): some borrowers never kept their loan money (a scammer took it), so an old loan
-- they can't pay blocks them. The deal: a new loan now, the old one closed by Moodeng, and $1 more back on each new
-- loan until that dollar has paid the old loan off ($15 → $17.50 = $16.50 for the new loan + $1 for the old one).
--
-- 1. public.old_loan_plans: one row per person (offered → active, or cancelled). Only people with a row are affected.
--    public.old_loan_plan_loans: the new loans that carry the extra, and how much. "Paid so far" is never stored: it is
--    the extra on the new loans that are fully repaid (app_private.old_loan_plan_sums).
-- 2. Starting a plan closes the old loan with the columns admin-refund-loan uses when Moodeng makes the lender whole
--    (Paid + refunded_at, repaid_at empty) plus offplatform_settled_at, so the borrower reads "Repaid". That frees
--    their limit and stops reminders; every on-time, streak and limit-growth rule already skips refunded loans. The due
--    date is not touched. No money moves: Admin → Finance → Credit line then shows it under "Repaid, pay the vault".
-- 3. enforce_new_loan_terms and edit_loan_request ask for the extra on top of the 10% (never on a 2-part loan).
-- 4. RPCs: my_old_loan_plan / my_old_loan_extra / accept_old_loan_plan (borrower), admin_old_loan_plans / _add / _set.
--
-- enforce_new_loan_terms and edit_loan_request below are the live versions of 2026-12-24 plus the extra. Safe to run twice.
-- Undo: cancel the plans in admin first (that opens the old loans again), then drop trigger zz_old_loan_plan_attach on
-- public.loans and re-run the two functions without the lines marked "old loan".

create table if not exists public.old_loan_plans (
   id uuid primary key default gen_random_uuid(),
   user_id uuid not null references public.users (id) on delete cascade,
   old_loan_id uuid not null references public.loans (id) on delete cascade,
   status text not null default 'offered' check (status in ('offered', 'active', 'cancelled')),
   -- What was still to pay on the old loan when the plan started (null while only offered: read from the loan).
   owed numeric check (owed is null or owed > 0),
   per_loan numeric not null default 1 check (per_loan > 0 and per_loan = round(per_loan, 2)),
   offered_at timestamptz not null default now(),
   started_at timestamptz,
   started_via text check (started_via in ('app', 'team')),
   cancelled_at timestamptz,
   -- The old loan's own columns before we closed it, for the undo.
   loan_before jsonb,
   created_by uuid,
   updated_by uuid
);
create unique index if not exists old_loan_plans_one_per_person on public.old_loan_plans (user_id) where status <> 'cancelled';
create unique index if not exists old_loan_plans_one_per_loan on public.old_loan_plans (old_loan_id) where status <> 'cancelled';

create table if not exists public.old_loan_plan_loans (
   loan_id uuid primary key references public.loans (id) on delete cascade,
   plan_id uuid not null references public.old_loan_plans (id) on delete cascade,
   amount numeric not null check (amount > 0),
   created_at timestamptz not null default now()
);
create index if not exists old_loan_plan_loans_plan on public.old_loan_plan_loans (plan_id);

-- Read and written through the functions below only.
alter table public.old_loan_plans enable row level security;
alter table public.old_loan_plan_loans enable row level security;
revoke all on public.old_loan_plans, public.old_loan_plan_loans from public, anon, authenticated;
grant select on public.old_loan_plans, public.old_loan_plan_loans to service_role;

-- A new loan that still counts: funded, or a request that has not run out (7 days, as in borrower_cap_in_use).
create or replace function app_private.old_loan_plan_counts(l public.loans)
returns boolean
language sql stable set search_path = ''
as $$
   select l.refunded_at is null and (l.loan_status::text = 'Lent' or l.created_at > now() - interval '7 days');
$$;
revoke all on function app_private.old_loan_plan_counts(public.loans) from public, anon, authenticated;

-- What the dollars add up to: on every new loan that still counts, and on the ones fully repaid.
create or replace function app_private.old_loan_plan_sums(p_plan uuid, p_except_loan uuid default null)
returns table (attached numeric, paid numeric)
language sql stable security definer set search_path = ''
as $$
   select coalesce(sum(x.amount), 0), coalesce(sum(x.amount) filter (where l.repayment_status::text = 'Paid'), 0)
     from public.old_loan_plan_loans x
     join public.loans l on l.id = x.loan_id
    where x.plan_id = p_plan and app_private.old_loan_plan_counts(l) and x.loan_id is distinct from p_except_loan;
$$;
revoke all on function app_private.old_loan_plan_sums(uuid, uuid) from public, anon, authenticated;

-- The extra on this person's next loan (0 = no plan, or the old loan is covered). p_except_loan: the request being edited.
create or replace function app_private.old_loan_extra(p_user uuid, p_except_loan uuid default null)
returns numeric
language sql stable security definer set search_path = ''
as $$
   select coalesce((
      select greatest(least(p.per_loan, p.owed - s.attached), 0)
        from public.old_loan_plans p
        cross join lateral app_private.old_loan_plan_sums(p.id, p_except_loan) s
       where p.user_id = p_user and p.status = 'active' and p.old_loan_id is distinct from p_except_loan
   ), 0);
$$;
revoke all on function app_private.old_loan_extra(uuid, uuid) from public, anon, authenticated;

-- For enforce_new_loan_terms, which runs as the borrower and has no way into app_private.
create or replace function public.my_old_loan_extra()
returns numeric
language sql stable security definer set search_path = ''
as $$ select app_private.old_loan_extra(auth.uid()) $$;
revoke all on function public.my_old_loan_extra() from public, anon;
grant execute on function public.my_old_loan_extra() to authenticated, service_role;

-- The borrower's own plan for the home card and the loan form. Null = nothing to show.
create or replace function public.my_old_loan_plan(p_loan uuid default null)
returns jsonb
language sql stable security definer set search_path = ''
as $$
   select jsonb_build_object(
      'status', case when p.status = 'active' and p.owed - s.paid <= 0 then 'done' else p.status end,
      'owed', x.owed,
      'paid', s.paid,
      'left', greatest(x.owed - s.paid, 0),
      'per_loan', p.per_loan,
      'extra', app_private.old_loan_extra(p.user_id, p_loan))
     from public.old_loan_plans p
     join public.loans l on l.id = p.old_loan_id
     cross join lateral app_private.old_loan_plan_sums(p.id) s
     cross join lateral (select coalesce(p.owed, l.total_repayment_amount - coalesce(l.repaid_amount, 0)) as owed) x
    where p.user_id = auth.uid()
      and (p.status = 'active'
           or (p.status = 'offered' and l.loan_status::text = 'Lent' and l.repayment_status::text <> 'Paid' and l.refunded_at is null));
$$;
revoke all on function public.my_old_loan_plan(uuid) from public, anon;
grant execute on function public.my_old_loan_plan(uuid) to authenticated, service_role;

-- Closes the old loan and starts the plan. No money moves.
create or replace function app_private.start_old_loan_plan(p_plan uuid, p_via text, p_by uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
   v_plan public.old_loan_plans;
   v_loan public.loans;
   v_owed numeric;
begin
   select * into v_plan from public.old_loan_plans where id = p_plan for update;
   if not found or v_plan.status = 'cancelled' then
      raise exception 'This plan is no longer there.' using errcode = 'P0001';
   end if;
   if v_plan.status = 'active' then
      return; -- a second tap
   end if;
   select * into v_loan from public.loans where id = v_plan.old_loan_id for update;
   if v_loan.loan_status::text is distinct from 'Lent' or v_loan.repayment_status::text = 'Paid' or v_loan.refunded_at is not null then
      raise exception 'The old loan is not open any more.' using errcode = 'P0001';
   end if;
   v_owed := round(v_loan.total_repayment_amount - coalesce(v_loan.repaid_amount, 0), 2);
   if v_owed <= 0 then
      raise exception 'There is nothing left to pay on the old loan.' using errcode = 'P0001';
   end if;

   update public.old_loan_plans
      set status = 'active', owed = v_owed, started_at = now(), started_via = p_via, updated_by = p_by,
          loan_before = jsonb_build_object('repayment_status', v_loan.repayment_status, 'repaid_amount', v_loan.repaid_amount)
    where id = v_plan.id;

   update public.loans
      set repayment_status = 'Paid',
          repaid_amount = total_repayment_amount,
          refunded_at = now(),
          refund_reason = 'Old loan plan: covered by Moodeng, paid back $' || to_char(v_plan.per_loan, 'FM999990.00') || ' with each new loan',
          refunded_by = p_by,
          offplatform_settled_at = now(),
          offplatform_settlement_note = 'Old loan plan',
          offplatform_settled_by = p_by
    where id = v_loan.id;
end;
$$;
revoke all on function app_private.start_old_loan_plan(uuid, text, uuid) from public, anon, authenticated;

-- The borrower says yes in the app. The team gets one line: the vault is still to be paid for the old loan.
create or replace function public.accept_old_loan_plan()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
   v_uid uuid := auth.uid();
   v_plan public.old_loan_plans;
   v_chat text;
   v_token text;
   v_who text;
   v_owed numeric;
begin
   if v_uid is null then
      raise exception 'Sign in first.' using errcode = 'P0001';
   end if;
   select * into v_plan from public.old_loan_plans where user_id = v_uid and status <> 'cancelled' for update;
   if not found then
      raise exception 'This plan is no longer there.' using errcode = 'P0001';
   end if;
   if v_plan.status = 'offered' then
      perform app_private.start_old_loan_plan(v_plan.id, 'app', null);
      begin
         select owed into v_owed from public.old_loan_plans where id = v_plan.id;
         select coalesce(nullif(btrim(u.display_name), ''), nullif(btrim(u.facebook_name), ''), 'A borrower')
                || coalesce(' @' || nullif(btrim(u.username), ''), '') into v_who
           from public.users u where u.id = v_uid;
         select nullif(btrim(value), '') into v_chat from public.telegram_bot_settings where key = 'loans_due_chat_id';
         v_token := public.get_telegram_api_token();
         if v_chat is not null and coalesce(v_token, '') <> '' then
            perform net.http_post(
               url := 'https://api.telegram.org/bot' || v_token || '/sendMessage',
               headers := jsonb_build_object('Content-Type', 'application/json'),
               body := jsonb_build_object('chat_id', v_chat, 'disable_web_page_preview', true, 'text',
                  '🤝 ' || v_who || ' said yes to the old loan plan. Their old loan is closed on our side: pay the vault $'
                  || to_char(v_owed, 'FM999990.00') || E'.\nhttps://moodeng.app/admin/credit-line'),
               timeout_milliseconds := 10000);
         end if;
      exception when others then
         raise warning 'accept_old_loan_plan: the team line was not sent: %', sqlerrm;
      end;
   end if;
   return public.my_old_loan_plan();
end;
$$;
revoke all on function public.accept_old_loan_plan() from public, anon;
grant execute on function public.accept_old_loan_plan() to authenticated;

-- A new request that carries the extra: remember which loan and how much. Everyone without a plan leaves at the first line.
create or replace function app_private.attach_old_loan_extra()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
   v_extra numeric := app_private.old_loan_extra(new.borrower_user_id);
begin
   if v_extra <= 0 then
      return null;
   end if;
   if new.total_repayment_amount = app_private.fixed_loan_repayment(new.loan_amount, false) + v_extra then
      insert into public.old_loan_plan_loans (loan_id, plan_id, amount)
      select new.id, p.id, v_extra from public.old_loan_plans p where p.user_id = new.borrower_user_id and p.status = 'active'
      on conflict (loan_id) do nothing;
   end if;
   return null;
end;
$$;
drop trigger if exists zz_old_loan_plan_attach on public.loans;
create trigger zz_old_loan_plan_attach after insert on public.loans
   for each row execute function app_private.attach_old_loan_extra();

-- Admin: everyone with a plan (or one person's), newest first.
create or replace function public.admin_old_loan_plans(p_user uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
   if not app_private.is_moodeng_admin() then
      raise exception 'not authorized';
   end if;
   return coalesce((
      select jsonb_agg(jsonb_build_object(
         'id', p.id, 'user_id', p.user_id,
         'name', coalesce(nullif(btrim(u.display_name), ''), nullif(btrim(u.facebook_name), ''), u.username, left(u.id::text, 8)),
         'username', u.username,
         'status', case when p.status = 'active' and x.owed - s.paid <= 0 then 'done'
                        when p.status = 'offered' and (l.repayment_status::text = 'Paid' or l.refunded_at is not null) then 'closed'
                        else p.status end,
         'owed', x.owed, 'paid', s.paid, 'left', greatest(x.owed - s.paid, 0), 'per_loan', p.per_loan,
         'offered_at', p.offered_at, 'started_at', p.started_at, 'started_via', p.started_via,
         'blocked', coalesce(u.loan_requests_blocked, false),
         'old_loan', jsonb_build_object('id', l.id, 'tracking_id', l.tracking_id, 'amount', l.loan_amount,
            'total', l.total_repayment_amount, 'due_date', l.due_date, 'vault', l.vault_address is not null),
         'loans', coalesce((select jsonb_agg(jsonb_build_object('loan_id', n.id, 'amount', n.loan_amount, 'total', n.total_repayment_amount,
               'extra', a.amount, 'due_date', n.due_date, 'funded', n.funded_at is not null, 'paid', n.repayment_status::text = 'Paid')
               order by a.created_at desc)
             from public.old_loan_plan_loans a join public.loans n on n.id = a.loan_id
            where a.plan_id = p.id and app_private.old_loan_plan_counts(n)), '[]'::jsonb))
         order by p.offered_at desc, p.id)
        from public.old_loan_plans p
        join public.users u on u.id = p.user_id
        join public.loans l on l.id = p.old_loan_id
        cross join lateral app_private.old_loan_plan_sums(p.id) s
        cross join lateral (select coalesce(p.owed, l.total_repayment_amount - coalesce(l.repaid_amount, 0)) as owed) x
       where p.status <> 'cancelled' and (p_user is null or p.user_id = p_user)
   ), '[]'::jsonb);
end;
$$;
revoke all on function public.admin_old_loan_plans(uuid) from public, anon;
grant execute on function public.admin_old_loan_plans(uuid) to authenticated;

-- Admin: offer the plan to a person, found by username or by the old loan's ID.
create or replace function public.admin_old_loan_plan_add(p_find text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
   v_find text := lower(btrim(coalesce(p_find, ''), E' @\t\n'));
   v_loans uuid[];
   v_user uuid;
   v_id uuid;
begin
   if not app_private.is_moodeng_admin() then
      raise exception 'not authorized';
   end if;
   if v_find = '' then
      raise exception 'Type a username or a loan ID.' using errcode = 'P0001';
   end if;
   select array_agg(l.id) into v_loans
     from public.loans l join public.users u on u.id = l.borrower_user_id
    where l.loan_status::text = 'Lent' and l.repayment_status::text <> 'Paid' and l.refunded_at is null
      and coalesce(l.market, 'PH') <> 'ID' and v_find in (lower(u.username), l.id::text, lower(l.tracking_id), u.id::text);
   if coalesce(cardinality(v_loans), 0) = 0 then
      raise exception 'No open loan found for that.' using errcode = 'P0001';
   end if;
   if cardinality(v_loans) > 1 then
      raise exception 'They have more than one open loan. Use the loan ID.' using errcode = 'P0001';
   end if;
   select borrower_user_id into v_user from public.loans where id = v_loans[1];
   if exists (select 1 from public.old_loan_plans where user_id = v_user and status <> 'cancelled') then
      raise exception 'They already have a plan.' using errcode = 'P0001';
   end if;
   insert into public.old_loan_plans (user_id, old_loan_id, created_by) values (v_user, v_loans[1], auth.uid()) returning id into v_id;
   return v_id;
end;
$$;
revoke all on function public.admin_old_loan_plan_add(text) from public, anon;
grant execute on function public.admin_old_loan_plan_add(text) to authenticated;

-- Admin: 'start' (they said yes to the team) or 'cancel'. Cancelling a started plan opens the old loan again, and only
-- works while no new loan carries the extra.
create or replace function public.admin_old_loan_plan_set(p_plan uuid, p_action text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
   v_plan public.old_loan_plans;
begin
   if not app_private.is_moodeng_admin() then
      raise exception 'not authorized';
   end if;
   if p_action = 'start' then
      perform app_private.start_old_loan_plan(p_plan, 'team', auth.uid());
      return;
   end if;
   if p_action is distinct from 'cancel' then
      raise exception 'Unknown action.' using errcode = 'P0001';
   end if;
   select * into v_plan from public.old_loan_plans where id = p_plan for update;
   if not found or v_plan.status = 'cancelled' then
      return;
   end if;
   if v_plan.status = 'active' then
      if exists (select 1 from public.old_loan_plan_loans a join public.loans l on l.id = a.loan_id
                  where a.plan_id = v_plan.id and app_private.old_loan_plan_counts(l)) then
         raise exception 'A new loan already carries the extra, so this can''t be undone.' using errcode = 'P0001';
      end if;
      update public.loans
         set repayment_status = (v_plan.loan_before ->> 'repayment_status')::public.repayment_status,
             repaid_amount = coalesce((v_plan.loan_before ->> 'repaid_amount')::numeric, 0),
             refunded_at = null, refunded_by = null, offplatform_settled_at = null, offplatform_settled_by = null
       where id = v_plan.old_loan_id;
      update app_private.loan_private_notes set refund_reason = null, offplatform_settlement_note = null, updated_at = now()
       where loan_id = v_plan.old_loan_id;
   end if;
   update public.old_loan_plans set status = 'cancelled', cancelled_at = now(), updated_by = auth.uid() where id = v_plan.id;
end;
$$;
revoke all on function public.admin_old_loan_plan_set(uuid, text) from public, anon;
grant execute on function public.admin_old_loan_plan_set(uuid, text) to authenticated;

-- ---- The two functions that hold the 10% ---------------------------------------------------------------------------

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
    -- Borrower picks the date (George, 2026-12-03): any day 7..40 days out, always 10%. 6..41 leaves a day of
    -- slack: the date is stored as UTC midnight of the chosen day, so "7 days" can read as 6.3 in the evening.
    if new.total_repayment_amount <> v_fixed or v_days < 6 or v_days > 41 then
      if v_old_extra > 0 then -- old loan
        raise exception 'loans: pick a repayment date 7 to 40 days away, with 10%% on top and $% for your old loan ($% back). Refresh the page and send it again.',
          to_char(v_old_extra, 'FM999999990.00'), to_char(v_fixed, 'FM999999990.00');
      end if;
      raise exception 'loans: pick a repayment date 7 to 40 days away, with 10%% on top ($% back). Refresh the page and send it again.', to_char(v_fixed, 'FM999999990.00');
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
