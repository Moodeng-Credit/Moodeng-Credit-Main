-- Limit Spin hardening (2026-11-28), before the first real spin opens. Server side: _shared/creditProgression.ts.
-- Apply together with 20261129100000_ladder_five_groups.sql, which builds on it and replaces several of the
-- functions below (apply_loan_progression, the unlock job, my_limit_notice, the limit-at-request trigger).
-- Safe to run more than once. It adds one nullable column to loans (no backfill), one trigger, one table
-- (loan_progressions, empty), and replaces or adds functions; no existing data changes.
--
--   1. Opening a waiting spin re-checks the world as it is then:
--        - the spin's loan was refunded  -> the spin is closed with no raise (and no wheel);
--        - the borrower isn't 'approved' -> left waiting (it opens if they are approved again);
--        - growth paused                 -> left waiting, as before.
--      The ceiling is still read at that moment (whole dollars): a spin earned at ceiling $35 by someone who
--      has since shown income (ceiling $60) adds what was drawn, capped at the ceiling they have now.
--   2. Spins can't stack. ONE rule, app_private.next_spin_open_at: a spin opens 72 hours after its loan was
--      funded and never less than 72 hours after the borrower's latest other spin (a real raise: when it was
--      applied; one still waiting: when it unlocks; one closed with no raise: not counted). The unlock job
--      opens a waiting spin only once 72 hours have passed since their last real raise, at most one per
--      borrower per run.
--   3. The 08:00-21:00 Manila window includes the 21:00 run (it was skipped by a few milliseconds).
--   4. my_next_limit_spin (the countdown card) shows when the next spin will REALLY open (after rule 2), and
--      nothing for a borrower whose spin can't open (paused, not approved) or whose loan was refunded,
--      instead of a countdown that has already passed. my_spin_opens_if_paid (the repay page) shows when the
--      spin a loan would earn would open (rule 2), instead of 72h after funding alone.
--   5. my_limit_notice ("your limit stays"): the low-income pay-anytime exception only covers loans funded
--      on the spin ladder (from 2026-11-28 Bangkok), the same as the server rule. A low-income borrower's
--      older loan repaid in its first half didn't raise the limit, and now says so.
--   6. loans.limit_when_requested: the borrower's limit when they asked for the loan, saved by a trigger on
--      insert. "Full-limit loan" is judged against it, so a raise between asking and repaying (a spin
--      opening, a referral boost, an admin step) can't turn a full-limit loan into a "smaller" one.
--      Older loans have null and keep the old derivation.
--   7. public.apply_loan_progression: the whole growth step after a repayment (+$10 step or Limit Spin) in
--      ONE transaction, at most once per loan (public.loan_progressions). The edge function decides whether
--      the loan earns growth; this writes the spin row, the marker, the Shark bonus and users.cs together,
--      so a crash can never leave a row without its limit or a limit without its row.
--   8. public.admin_set_progression_paused: the team can unpause (or pause) growth for a borrower.
--
-- Tests: supabase/tests/limit_spin_hardening.test.sql.

-- GUARD: once 20261129100000_ladder_five_groups.sql has been applied (it creates public.ladder_deploy_state),
-- running THIS file again would put back the 7-argument apply_loan_progression (no budget, trusts the
-- caller's ceiling), the old unlock job and the $15 floor. It refuses instead. To roll the ladder back on
-- purpose, see ROLLBACK ORDER in the ladder migration (it says how to lift this guard).
do $guard$
begin
  if to_regclass('public.ladder_deploy_state') is not null
     and coalesce(current_setting('moodeng.allow_hardening_rerun', true), '') <> 'yes' then
    raise exception 'limit_spin_hardening: the five-group ladder migration is already applied; re-running this file would undo its growth rules. Nothing was changed. (Deliberate rollback: set moodeng.allow_hardening_rerun = ''yes'' in the same session, see the ladder migration''s ROLLBACK ORDER.)'
      using errcode = '55000';
  end if;
end
$guard$;

-- ── 6. the limit when the loan was requested ────────────────────────────────────────────────────────────
-- Self-contained on purpose: it runs inside borrower inserts (loan requests), so it calls nothing a
-- borrower couldn't (no app_private helpers), and reads users as the function owner. Only this trigger
-- writes the column: whatever a client sends is dropped, and once set it never changes.
-- (Migration 20261129100000_ladder_five_groups.sql replaces this body: the floor becomes $10.)
create or replace function app_private.set_loan_limit_when_requested()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if tg_op = 'INSERT' then
    new.limit_when_requested := greatest(
      coalesce((select u.cs from public.users u where u.id = new.borrower_user_id), 15), 15);
  else
    new.limit_when_requested := old.limit_when_requested;
  end if;
  return new;
end;
$function$;

revoke all on function app_private.set_loan_limit_when_requested() from public, anon, authenticated;

-- DDL on public.loans (a new nullable column, no rewrite, and one trigger). Both need
-- a brief ACCESS EXCLUSIVE / SHARE ROW EXCLUSIVE lock on loans. If a long transaction holds loans, waiting
-- for it would queue every loan read behind us, so we give up after 5 seconds instead: the migration then
-- fails with "canceling statement due to lock timeout" (55P03) and changes nothing. Simply run it again.
-- One DO block = one statement, so `set local` holds whether or not the migration runs in a transaction;
-- the block checks that the timeout really is on, and puts the old value back when it is done.
do $ddl$
declare
  v_before text := current_setting('lock_timeout');
begin
  set local lock_timeout = '5s';
  if current_setting('lock_timeout') <> '5s' then
    raise exception 'lock_timeout is not in force (%), refusing to touch public.loans', current_setting('lock_timeout');
  end if;
  alter table public.loans add column if not exists limit_when_requested numeric;
  comment on column public.loans.limit_when_requested is
    'The borrower''s credit limit (users.cs; 15 when none is set, never under 10) when this loan was requested (inserted). Set only by trigger trg_set_loan_limit_when_requested; null on loans requested before 2026-11-28.';
  drop trigger if exists trg_set_loan_limit_when_requested on public.loans;
  create trigger trg_set_loan_limit_when_requested
    before insert or update on public.loans
    for each row execute function app_private.set_loan_limit_when_requested();
  perform set_config('lock_timeout', v_before, true);
end
$ddl$;

-- ── 7a. one growth step per loan ────────────────────────────────────────────────────────────────────────
-- Written only by apply_loan_progression, in the same transaction as the raise (or the saved spin).
-- kind 'none' = looked at, nothing to add (at the ceiling).
-- (Its foreign key to loans also needs a short lock on loans: same 5-second rule as above.)
do $ddl$
declare
  v_before text := current_setting('lock_timeout');
begin
  set local lock_timeout = '5s';
  create table if not exists public.loan_progressions (
    loan_id uuid primary key references public.loans(id) on delete cascade,
    user_id uuid not null,
    kind text not null check (kind in ('step', 'spin', 'none')),
    from_limit numeric not null,
    to_limit numeric not null,
    created_at timestamptz not null default now()
  );
  perform set_config('lock_timeout', v_before, true);
end
$ddl$;
alter table public.loan_progressions enable row level security;
revoke all on public.loan_progressions from anon, authenticated;

-- ── 3. the hours a spin may open ────────────────────────────────────────────────────────────────────────
-- It sends a "your spin is ready" message: 08:00 up to and including the 21:00 run, Manila time.
create or replace function app_private.limit_spin_window_open(p_at timestamptz)
returns boolean
language sql
stable
set search_path to ''
as $function$
  select (p_at at time zone 'Asia/Manila')::time >= time '08:00'
     and (p_at at time zone 'Asia/Manila')::time < time '21:01';
$function$;

revoke all on function app_private.limit_spin_window_open(timestamptz) from public, anon, authenticated;

-- ── 2. the spacing rule (the ONLY definition) ───────────────────────────────────────────────────────────
-- When a spin earned on a loan funded at p_funded may open: 72h after funding, and 72h after the latest of
-- the borrower's OTHER spins (p_exclude_loan's own row is skipped): applied with a raise -> applied_at;
-- still waiting -> unlocks_at; closed with no raise -> not counted.
create or replace function app_private.next_spin_open_at(p_user uuid, p_funded timestamptz, p_exclude_loan uuid)
returns timestamptz
language sql
stable
set search_path to ''
as $function$
  select greatest(
    p_funded + interval '72 hours',
    (select max(case
              when s.applied_at is null then s.unlocks_at
              when s.to_limit > s.from_limit then s.applied_at
            end)
       from public.limit_boost_spins s
      where s.user_id = p_user and s.loan_id is distinct from p_exclude_loan) + interval '72 hours');
$function$;

revoke all on function app_private.next_spin_open_at(uuid, timestamptz, uuid) from public, anon, authenticated;

-- ── 1 + 2. opening waiting spins ────────────────────────────────────────────────────────────────────────
-- The work of unlock_limit_spins, with the clock passed in so it can be tested.
create or replace function app_private.unlock_limit_spins_at(p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
   r record;
   v_cs numeric;
   v_paused boolean;
   v_status text;
   v_refunded boolean;
   v_recent boolean;
   v_ceiling numeric;
   v_to numeric;
   v_done integer := 0;
   v_opened uuid[] := '{}';
begin
   if not app_private.limit_spin_window_open(p_now) then
      return 0;
   end if;
   for r in
      select s.id, s.user_id, s.loan_id, s.drawn, s.bonus
      from public.limit_boost_spins s
      where s.applied_at is null and s.unlocks_at <= p_now
      order by s.unlocks_at
      for update skip locked
   loop
      -- At most one spin per borrower per run.
      if r.user_id = any(v_opened) then
         continue;
      end if;
      select coalesce(u.cs, 15), coalesce(u.credit_progression_paused, false), u.loan_access_status::text
      into v_cs, v_paused, v_status
      from public.users u where u.id = r.user_id
      for update;
      if not found then
         continue;
      end if;
      -- The loan this spin came from was refunded: it never should have counted. Close it, no raise, no wheel.
      select exists (select 1 from public.loans l where l.id = r.loan_id and l.refunded_at is not null) into v_refunded;
      if v_refunded then
         update public.limit_boost_spins
         set applied_at = p_now, from_limit = v_cs, to_limit = v_cs, seen_at = p_now
         where id = r.id;
         v_done := v_done + 1;
         continue;
      end if;
      -- Growth paused, or not an approved borrower right now: the spin keeps waiting.
      if v_paused or v_status is distinct from 'approved' then
         continue;
      end if;
      -- Rule 2 (next_spin_open_at): another spin really raised their limit less than 72 hours ago. Its own
      -- unlocks_at already counted the spins waiting before it. This one waits its turn.
      select exists (
         select 1 from public.limit_boost_spins o
         where o.user_id = r.user_id and o.id <> r.id and o.applied_at is not null
           and o.to_limit > o.from_limit and o.applied_at > p_now - interval '72 hours'
      ) into v_recent;
      if v_recent then
         continue;
      end if;
      v_ceiling := floor((app_private.limit_ceiling(r.user_id)->>'ceiling')::numeric);
      if v_ceiling is null or v_ceiling <= 0 then
         continue;
      end if;
      v_to := greatest(v_cs, least(v_cs + r.drawn + coalesce(r.bonus, 0), v_ceiling, 135));
      if v_to > v_cs then
         -- The spin row first: the limit-up message (pg_net, sent after commit) looks for it.
         update public.limit_boost_spins set applied_at = p_now, from_limit = v_cs, to_limit = v_to where id = r.id;
         update public.users set cs = v_to where id = r.user_id;
      else
         update public.limit_boost_spins set applied_at = p_now, from_limit = v_cs, to_limit = v_cs, seen_at = p_now where id = r.id;
      end if;
      v_opened := v_opened || r.user_id;
      v_done := v_done + 1;
   end loop;
   return v_done;
end;
$function$;

revoke all on function app_private.unlock_limit_spins_at(timestamptz) from public, anon, authenticated;

-- What the cron job calls (unlock-limit-spins, every 10 minutes): unchanged name and signature.
create or replace function app_private.unlock_limit_spins()
returns integer
language sql
security definer
set search_path to ''
as $function$
  select app_private.unlock_limit_spins_at(now());
$function$;

revoke all on function app_private.unlock_limit_spins() from public, anon, authenticated;

-- ── 4. the countdown card ───────────────────────────────────────────────────────────────────────────────
-- When their next waiting spin will open, or null. Never the amount. The time is the spin's own unlock
-- time (saved from next_spin_open_at), or 72 hours after their last spin raised the limit, whichever is
-- later: exactly when the unlock job may open it (rule 2). Nothing for a spin that can't open right now
-- (growth paused, not approved) or whose loan was refunded.
create or replace function public.my_next_limit_spin()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with me as (
    select u.id from public.users u
    where u.id = auth.uid()
      and not coalesce(u.credit_progression_paused, false)
      and u.loan_access_status::text = 'approved'
  ),
  pending as (
    select min(s.unlocks_at) as at
    from public.limit_boost_spins s, me
    where s.user_id = me.id and s.applied_at is null
      and not exists (select 1 from public.loans l where l.id = s.loan_id and l.refunded_at is not null)
  ),
  last_raise as (
    select max(s.applied_at) as at
    from public.limit_boost_spins s, me
    where s.user_id = me.id and s.applied_at is not null and s.to_limit > s.from_limit
  )
  select case when (select at from pending) is null then null
    else jsonb_build_object('unlocks_at',
      greatest((select at from pending), coalesce((select at from last_raise) + interval '72 hours', (select at from pending))))
  end;
$function$;

revoke all on function public.my_next_limit_spin() from public, anon;
grant execute on function public.my_next_limit_spin() to authenticated;

-- ── 4b. the repay page's "It unlocks …" ─────────────────────────────────────────────────────────────────
-- When the spin this loan would earn, if paid now, would open (rule 2, next_spin_open_at). Null unless it
-- is the signed-in borrower's own funded loan. Only a time, nothing about the spin or anyone else.
create or replace function public.my_spin_opens_if_paid(p_loan uuid)
returns timestamptz
language sql
stable
security definer
set search_path to ''
as $function$
  select app_private.next_spin_open_at(l.borrower_user_id, l.funded_at, l.id)
  from public.loans l
  where auth.uid() is not null
    and l.id = p_loan
    and l.borrower_user_id = auth.uid()
    and l.funded_at is not null;
$function$;

revoke all on function public.my_spin_opens_if_paid(uuid) from public, anon;
grant execute on function public.my_spin_opens_if_paid(uuid) to authenticated;

-- ── 7b. the growth step, atomically ─────────────────────────────────────────────────────────────────────
-- Called by the edge function (service role) once it has decided the loan earns growth:
--   p_kind 'step': raise to p_step_to; 'spin': save the drawn spin (+$1 Shark bonus if banked), opening now
--   or waiting (rule 2; p_force_wait = always wait, e.g. a borrower who isn't approved right now).
--   p_expected_cs: the limit the decision was made on. If it moved, nothing is written ('changed').
-- Answers {status}: applied | waiting | already (this loan grew before: the saved numbers) | changed | none
-- (nothing to add under the ceiling; recorded) | skip (no such loan, refunded, no borrower, no ceiling).
create or replace function public.apply_loan_progression(
  p_loan uuid,
  p_kind text,
  p_expected_cs numeric,
  p_ceiling numeric,
  p_step_to numeric,
  p_drawn numeric,
  p_force_wait boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user uuid;
  v_funded timestamptz;
  v_refunded timestamptz;
  v_cs numeric;
  v_done record;
  v_spin record;
  v_ceiling numeric;
  v_to numeric;
  v_bonus numeric := 0;
  v_open timestamptz;
  v_now timestamptz := now();
begin
  if p_kind is null or p_kind not in ('step', 'spin') then
    raise exception 'p_kind must be step or spin' using errcode = '22023';
  end if;
  if p_kind = 'step' and p_step_to is null then
    raise exception 'p_step_to is required for a step' using errcode = '22023';
  end if;
  if p_kind = 'spin' and (p_drawn is null or p_drawn < 0) then
    raise exception 'p_drawn is required for a spin' using errcode = '22023';
  end if;

  select l.borrower_user_id, l.funded_at, l.refunded_at into v_user, v_funded, v_refunded
  from public.loans l where l.id = p_loan;
  if not found or v_user is null or v_refunded is not null then
    return jsonb_build_object('status', 'skip');
  end if;

  select u.cs into v_cs from public.users u where u.id = v_user for update;
  if not found then
    return jsonb_build_object('status', 'skip');
  end if;
  v_cs := coalesce(v_cs, 15);

  -- Already grew on this loan (or a spin saved before loan_progressions existed): the saved numbers. For a
  -- spin, its row's numbers win (the unlock job rewrites them when it opens or closes the spin).
  select s.from_limit, s.to_limit, s.unlocks_at, s.applied_at into v_spin
  from public.limit_boost_spins s where s.loan_id = p_loan;
  select p.kind, p.from_limit, p.to_limit into v_done
  from public.loan_progressions p where p.loan_id = p_loan;
  if v_done.kind is not null or v_spin.to_limit is not null then
    return jsonb_build_object(
      'status', 'already',
      'kind', coalesce(v_done.kind, 'spin'),
      'from_limit', coalesce(v_spin.from_limit, v_done.from_limit),
      'to_limit', coalesce(v_spin.to_limit, v_done.to_limit),
      'unlocks_at', v_spin.unlocks_at,
      'applied_at', v_spin.applied_at,
      'spin', coalesce(v_done.kind, 'spin') = 'spin');
  end if;

  if v_cs is distinct from p_expected_cs then
    return jsonb_build_object('status', 'changed', 'cs', v_cs);
  end if;

  v_ceiling := floor(p_ceiling);
  if v_ceiling is null or v_ceiling <= 0 then
    return jsonb_build_object('status', 'skip');
  end if;

  if p_kind = 'step' then
    v_to := greatest(v_cs, least(floor(p_step_to), v_ceiling, 135));
    if v_to <= v_cs then
      insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit)
      values (p_loan, v_user, 'none', v_cs, v_cs);
      return jsonb_build_object('status', 'none');
    end if;
    insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit)
    values (p_loan, v_user, 'step', v_cs, v_to);
    update public.users set cs = v_to where id = v_user;
    return jsonb_build_object('status', 'applied', 'spin', false, 'from_limit', v_cs, 'to_limit', v_to);
  end if;

  -- A spin. The Shark bonus they banked (+$1), used up only when a spin row is saved below.
  if exists (select 1 from public.limit_spin_bonus_bank b where b.user_id = v_user) then
    v_bonus := 1;
  end if;
  v_to := greatest(v_cs, least(v_cs + p_drawn + v_bonus, v_ceiling, 135));
  if v_to <= v_cs then
    insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit)
    values (p_loan, v_user, 'none', v_cs, v_cs);
    return jsonb_build_object('status', 'none');
  end if;

  v_open := coalesce(app_private.next_spin_open_at(v_user, v_funded, p_loan), v_now);
  if coalesce(p_force_wait, false) or v_open > v_now then
    insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited)
    values (v_user, p_loan, p_drawn, v_bonus, v_cs, v_to, v_open, null, true);
    insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit)
    values (p_loan, v_user, 'spin', v_cs, v_to);
    if v_bonus = 1 then
      delete from public.limit_spin_bonus_bank where user_id = v_user;
    end if;
    return jsonb_build_object('status', 'waiting', 'spin', true, 'from_limit', v_cs, 'to_limit', v_to, 'unlocks_at', v_open);
  end if;

  -- Opens now. The spin row first: the limit-up message (pg_net, after commit) looks for it.
  insert into public.limit_boost_spins (user_id, loan_id, drawn, bonus, from_limit, to_limit, unlocks_at, applied_at, waited)
  values (v_user, p_loan, p_drawn, v_bonus, v_cs, v_to, v_now, v_now, false);
  insert into public.loan_progressions (loan_id, user_id, kind, from_limit, to_limit)
  values (p_loan, v_user, 'spin', v_cs, v_to);
  if v_bonus = 1 then
    delete from public.limit_spin_bonus_bank where user_id = v_user;
  end if;
  update public.users set cs = v_to where id = v_user;
  return jsonb_build_object('status', 'applied', 'spin', true, 'from_limit', v_cs, 'to_limit', v_to);
end;
$function$;

revoke all on function public.apply_loan_progression(uuid, text, numeric, numeric, numeric, numeric, boolean) from public, anon, authenticated;
grant execute on function public.apply_loan_progression(uuid, text, numeric, numeric, numeric, numeric, boolean) to service_role;

-- ── 5. "your limit stays" ───────────────────────────────────────────────────────────────────────────────
-- A full-limit loan repaid too early. Same as the live definition, except that the low-income exception
-- applies per loan: only loans funded on the spin ladder count any time.
create or replace function public.my_limit_notice()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with me as (
    select u.id, coalesce(u.cs, 15) as cs,
      (coalesce((app_private.limit_ceiling(u.id)->>'ceiling')::numeric, 1000) <= 35
        and u.created_at >= timestamptz '2026-10-01 00:00:00+07') as low_income
    from public.users u where u.id = auth.uid()
  ),
  reset as (
    select max(a.created_at) as at from public.admin_audit_logs a, me
    where a.target_user_id = me.id and a.action = 'credit_limit_reset_fast_repay' and a.created_at > now() - interval '30 days'
      and me.cs <= 15
  ),
  fast as (
    select max(l.repaid_at) as at from public.loans l, me
    where l.borrower_user_id = me.id and l.repayment_status = 'Paid' and l.refunded_at is null
      -- Low income pays any time, but only on loans funded on the spin ladder (INCOME_LADDER_FROM).
      and not (me.low_income and l.funded_at >= timestamptz '2026-11-28 00:00:00+07')
      and l.credit_limit_at_repayment is not null and l.loan_amount >= l.credit_limit_at_repayment
      and l.credit_limit_at_repayment >= me.cs
      and me.cs < coalesce((app_private.limit_ceiling(me.id)->>'ceiling')::numeric, 1000)
      and l.funded_at is not null
      and l.repaid_at < case
        when l.funded_at >= timestamptz '2026-11-27 00:00:00+07' then app_private.loan_reward_from_at(l)
        else l.funded_at + interval '48 hours'
      end
      and l.repaid_at > now() - interval '30 days'
  )
  select case when me.id is null then jsonb_build_object('show', false)
    else jsonb_build_object(
      'show', (select at from reset) is not null or (select at from fast) is not null,
      'limit', me.cs,
      'since', greatest((select at from reset), (select at from fast)))
  end
  from (select 1) one left join me on true;
$function$;

-- ── 8. pausing / unpausing growth (admin) ───────────────────────────────────────────────────────────────
-- Growth is paused by the refund flow (admin-refund-loan) and nothing cleared it. Same admin check and audit
-- log as admin_set_limit_ceiling (20261128010000_admin_ladder.sql). A paused borrower's repayments alert the
-- team instead of growing; unpausing lets the next repayment (or a re-run) grow them.
create or replace function public.admin_set_progression_paused(p_user uuid, p_paused boolean, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if p_user is null or p_paused is null then
    raise exception 'p_user and p_paused are required' using errcode = '22023';
  end if;
  update public.users set credit_progression_paused = p_paused where id = p_user;
  if not found then
    raise exception 'No such user' using errcode = 'P0002';
  end if;
  insert into public.admin_audit_logs (actor_user_id, action, target_table, target_user_id, metadata)
  values (auth.uid(), 'credit_progression_paused_set', 'users', p_user,
    jsonb_build_object('paused', p_paused, 'note', nullif(trim(p_note), '')));
  return jsonb_build_object('user_id', p_user, 'paused', p_paused);
end;
$function$;

revoke all on function public.admin_set_progression_paused(uuid, boolean, text) from public, anon;
grant execute on function public.admin_set_progression_paused(uuid, boolean, text) to authenticated;
