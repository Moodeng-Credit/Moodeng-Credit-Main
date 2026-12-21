-- Fee discount with a reserve top-up (spec 6k, 2026-11-29; review round 2026-11-30).
--
-- A borrower who repaid a loan in full, on time (the app's own on-time rule) and at least 7 days after it
-- was funded earns ONE $1 discount (one per rolling 30 days, usable for 60 days). On their next request the
-- fee shows $2 → $1. The loan itself never changes: it stays $22 in loans.total_repayment_amount, in every
-- lender report and on-chain. The borrower pays $21; the missing $1 comes from the owner's own wallet (the
-- "reserve"): the server pulls it with USDC transferFrom(reserve → loans.lender_wallet) using a one-time
-- ERC-20 approval the owner signed in his browser. No key of his is on the server.
--
-- Who decides what:
--   * fee_discount_hold()            (service role, called by confirm-loan-payment "fee_discount_quote" with the
--                                    reserve's allowance and balance it just read on-chain): eligibility +
--                                    reserves the dollar for 30 minutes, under one lock.
--   * zzz_fee_discount_bind          (BEFORE INSERT on loans): binds that hold to the new request. Runs for
--                                    borrowers, so it is SECURITY DEFINER, touches public tables only and
--                                    swallows every error: it can never fail a request (the #1799 outage).
--   * aa_fee_discount_on_repayment   (BEFORE UPDATE on loans): on a loan WITH an attached discount, a
--                                    repayment that reaches total − discount closes the loan in full
--                                    (repaid_amount = total, Paid) and marks the top-up as owed by us
--                                    (top_up_pending), or "absorbed" when the lender wallet IS the reserve.
--                                    Also where a discount is earned. Loans without a discount: untouched.
--                                    If anything inside fails, the borrower's loan STILL closes in full and the
--                                    bookkeeping is finished later by fee_discount_repair().
--   * fee_discount_claim_top_up()    one claim per loan under a lock: max per top-up, daily cap, allowance,
--                                    balance, same destination as at repayment. The sender signs, SAVES the
--                                    hash (which also spends it in used_payment_hashes), then broadcasts.
--   * fee_discount_attempt_result()  compare-and-set. An attempt that has a tx hash can only be declared dead
--                                    with proof (see the function). Once a hash exists, a loan never gets a
--                                    second transfer on a guess.
--
-- LOCK ORDER (every function here): the loans row first, then the fee_discount_uses row, then the attempt
-- row. The repayment trigger already holds the loans row when it starts, so nothing else may take a use row
-- and then wait for its loan. fee_discount_lock() (an advisory lock) is taken before any row lock and is
-- never taken by the triggers.
--
-- Switch: telegram_bot_settings.fee_discount = off | test | on (default off). Off = nothing is earned or
-- offered. A discount already attached to a loan is still honoured after the switch goes off (the borrower
-- was shown that fee). Not for Indonesia loans (market 'ID'), not for two-payment loans: a payment plan added
-- to a loan that has a discount gives the discount back unused.

-- ── settings ───────────────────────────────────────────────────────────────────────────────────────────
insert into public.telegram_bot_settings (key, value, description) values
  ('fee_discount', 'off', 'Fee discount for early payers: off | test | on. test = only the user ids in fee_discount_test_user_ids.'),
  ('fee_discount_test_user_ids', '', 'Fee discount test mode: comma-separated user ids.'),
  ('fee_discount_reserve_wallet', '', 'Fee discount: the owner''s wallet (Base) the $1 top-ups are pulled from. Set from Admin → Fee discount reserve.'),
  ('fee_discount_spender_wallet', '', 'Fee discount: the server wallet the owner approves as spender (the gas wallet). The server refuses to send from any other.'),
  ('fee_discount_max_top_up', '2', 'Fee discount: the most one top-up may be, in USDC.'),
  ('fee_discount_daily_cap', '20', 'Fee discount: the most top-ups may add up to in any 24 hours, in USDC.'),
  ('fee_discount_low_allowance', '5', 'Fee discount: tell the team when the approved amount left is below this, in USDC.'),
  ('fee_discount_min_days_funded', '7', 'Fee discount: a loan must be repaid at least this many days after it was funded to earn one.')
on conflict (key) do nothing;

-- ── loan columns (a display copy; public.fee_discount_uses is the authority) ───────────────────────────
-- Short lock waits: if the loans table is busy this fails fast and can be run again, instead of queueing
-- every borrower behind it.
set lock_timeout = '5s';
alter table public.loans add column if not exists fee_discount_amount numeric;
alter table public.loans add column if not exists fee_discount_state text;
reset lock_timeout;
comment on column public.loans.fee_discount_amount is
  'Fee discount on this loan (USDC): while attached, what comes off the borrower''s side; once used, what the reserve covers. The total never changes. Server-set.';
comment on column public.loans.fee_discount_state is
  'attached | top_up_pending | sent | absorbed | released | void. Server-set copy of fee_discount_uses.state.';

-- ── tables: service role and the functions below only ──────────────────────────────────────────────────
create table if not exists public.fee_discount_credits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  earned_loan_id uuid not null unique,
  amount numeric(12, 6) not null check (amount > 0 and amount <= 2),
  earned_at timestamptz not null default now(),
  expires_at timestamptz not null,
  expiry_logged_at timestamptz,
  -- Holds can't be renewed forever: grants in the current run, and when a new run may start.
  hold_grants integer not null default 0,
  hold_cooloff_until timestamptz
);
create index if not exists fee_discount_credits_user on public.fee_discount_credits (user_id, earned_at desc);

create table if not exists public.fee_discount_uses (
  id uuid primary key default gen_random_uuid(),
  credit_id uuid not null references public.fee_discount_credits (id),
  user_id uuid not null,
  loan_id uuid unique, -- null while it is only a hold; no FK on purpose (bound before the loan row exists)
  amount numeric(12, 6) not null check (amount > 0 and amount <= 2),
  state text not null check (state in ('held', 'attached', 'top_up_pending', 'claimed', 'sent', 'absorbed', 'released', 'void')),
  hold_expires_at timestamptz,
  borrower_paid numeric,
  top_up_amount numeric(12, 6),
  destination text, -- loans.lender_wallet at the moment the borrower's side was settled
  reserve_wallet text,
  tx_hash text,
  used_at timestamptz,
  settled_at timestamptz,
  alerted_at timestamptz,
  last_error text,
  -- "Needs a person": the sender could not tell whether money moved. Only the owner clears it.
  needs_person_at timestamptz,
  needs_person_note text,
  resolved_note text,
  lender_notified_at timestamptz,
  vault_closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- One credit can back one live use, ever. A released / void use gives the credit back.
create unique index if not exists fee_discount_uses_one_live_per_credit
  on public.fee_discount_uses (credit_id) where state in ('held', 'attached', 'top_up_pending', 'claimed', 'sent', 'absorbed');
create unique index if not exists fee_discount_uses_one_hold_per_user
  on public.fee_discount_uses (user_id) where state = 'held';
create index if not exists fee_discount_uses_state on public.fee_discount_uses (state);

create table if not exists public.fee_discount_top_up_attempts (
  id uuid primary key default gen_random_uuid(),
  use_id uuid not null references public.fee_discount_uses (id),
  loan_id uuid not null,
  attempt_no integer not null,
  amount numeric(12, 6) not null check (amount > 0 and amount <= 2),
  from_wallet text not null,
  to_wallet text not null,
  spender text,
  tx_hash text unique,
  nonce bigint,
  raw_tx text,
  signed_at timestamptz,
  signed_block bigint,
  outcome text not null default 'prepared' check (outcome in ('prepared', 'broadcast', 'confirmed', 'reverted', 'dead')),
  detail text,
  proof jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Never twice: a loan can have ONE attempt that is not proven dead. A second insert fails on this index
-- whatever the calling code believes.
create unique index if not exists fee_discount_one_live_attempt
  on public.fee_discount_top_up_attempts (loan_id) where outcome in ('prepared', 'broadcast', 'confirmed');
create index if not exists fee_discount_attempts_created on public.fee_discount_top_up_attempts (created_at desc);

-- The ledger: append-only.
create table if not exists public.fee_discount_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  kind text not null check (kind in (
    'earned', 'held', 'attached', 'used', 'absorbed', 'top_up_pending', 'top_up_claimed', 'top_up_sent',
    'top_up_failed', 'released', 'void', 'expired', 'config', 'needs_person', 'resolved_by_hand', 'repaired')),
  user_id uuid,
  loan_id uuid,
  credit_id uuid,
  amount numeric(12, 6),
  tx_hash text,
  detail jsonb
);
create index if not exists fee_discount_events_at on public.fee_discount_events (at desc);
create index if not exists fee_discount_events_loan on public.fee_discount_events (loan_id);

-- Things that went wrong inside the triggers (the borrower was not affected). The team is told once per row.
create table if not exists public.fee_discount_errors (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  loan_id uuid,
  place text not null,
  message text,
  detail jsonb,
  alerted_at timestamptz
);

-- A loan whose due date was pushed out after it was already overdue never earns a discount.
create table if not exists public.fee_discount_no_earn (
  loan_id uuid primary key,
  why text not null,
  at timestamptz not null default now()
);

-- ── one nonce authority for the server (gas) wallet ────────────────────────────────────────────────────
-- The gas drips (_shared/selfGas.ts) and the top-up sender sign from the same wallet. Whoever sends takes the
-- turn first, reads the wallet's next nonce, broadcasts, then ends the turn: two senders can never pick the
-- same nonce. Every nonce used is logged with its tx hash, which is how "this nonce was used by a DIFFERENT
-- transaction" is proven later.
create table if not exists public.gas_wallet_turn (
  id boolean primary key default true check (id),
  holder text,
  expires_at timestamptz
);
insert into public.gas_wallet_turn (id) values (true) on conflict (id) do nothing;
create table if not exists public.gas_wallet_nonce_log (
  id bigint generated always as identity primary key,
  nonce bigint not null,
  tx_hash text not null unique,
  purpose text not null,
  ref text,
  created_at timestamptz not null default now()
);
create index if not exists gas_wallet_nonce_log_nonce on public.gas_wallet_nonce_log (nonce);

alter table public.fee_discount_credits enable row level security;
alter table public.fee_discount_uses enable row level security;
alter table public.fee_discount_top_up_attempts enable row level security;
alter table public.fee_discount_events enable row level security;
alter table public.fee_discount_errors enable row level security;
alter table public.fee_discount_no_earn enable row level security;
alter table public.gas_wallet_turn enable row level security;
alter table public.gas_wallet_nonce_log enable row level security;
revoke all on public.fee_discount_credits, public.fee_discount_uses, public.fee_discount_top_up_attempts, public.fee_discount_events,
  public.fee_discount_errors, public.fee_discount_no_earn, public.gas_wallet_turn, public.gas_wallet_nonce_log
  from public, anon, authenticated;
grant all on public.fee_discount_credits, public.fee_discount_uses, public.fee_discount_top_up_attempts, public.fee_discount_events,
  public.fee_discount_errors, public.fee_discount_no_earn, public.gas_wallet_turn, public.gas_wallet_nonce_log
  to service_role;

-- True = the turn is yours for p_seconds (a crashed holder's turn simply runs out).
create or replace function public.gas_wallet_take_turn(p_holder text, p_seconds integer default 20)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.gas_wallet_turn
     set holder = p_holder, expires_at = now() + make_interval(secs => greatest(1, least(coalesce(p_seconds, 20), 60)))
   where id and (holder is null or expires_at is null or expires_at <= now() or holder = p_holder);
  return found;
end $$;

create or replace function public.gas_wallet_end_turn(p_holder text)
returns void language sql security definer set search_path = '' as $$
  update public.gas_wallet_turn set holder = null, expires_at = null where id and holder = p_holder;
$$;

create or replace function public.gas_wallet_log_nonce(p_nonce bigint, p_tx_hash text, p_purpose text, p_ref text default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.gas_wallet_nonce_log (nonce, tx_hash, purpose, ref)
  values (p_nonce, lower(p_tx_hash), p_purpose, p_ref) on conflict (tx_hash) do nothing;
$$;

-- Hashes of OTHER transactions logged for this nonce.
create or replace function public.gas_wallet_nonce_users(p_nonce bigint, p_except_hash text)
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(l.tx_hash order by l.id), '{}') from public.gas_wallet_nonce_log l
   where l.nonce = p_nonce and l.tx_hash <> lower(coalesce(p_except_hash, ''));
$$;

-- ── small helpers (not callable by borrowers) ──────────────────────────────────────────────────────────
create or replace function public.fee_discount_setting(p_key text)
returns text language sql stable security definer set search_path = '' as $$
  select btrim(coalesce((select s.value from public.telegram_bot_settings s where s.key = p_key), ''));
$$;

create or replace function public.fee_discount_number(p_key text, p_default numeric)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare v text := public.fee_discount_setting(p_key);
begin
  if v ~ '^[0-9]+(\.[0-9]+)?$' then return v::numeric; end if;
  return p_default;
end $$;

-- Is the feature on for this person? off (or anything unreadable) = no.
create or replace function public.fee_discount_enabled_for(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case lower(public.fee_discount_setting('fee_discount'))
    when 'on' then p_user is not null
    when 'test' then p_user is not null and p_user::text = any (
      string_to_array(replace(lower(public.fee_discount_setting('fee_discount_test_user_ids')), ' ', ''), ','))
    else false end;
$$;

-- All money decisions (hold, claim, result, repair) take this one lock first, so two of them never run at once.
create or replace function public.fee_discount_lock()
returns void language sql security definer set search_path = '' as $$
  select pg_catalog.pg_advisory_xact_lock(20261130, 1);
$$;

create or replace function public.fee_discount_has_plan(p_schedule jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select p_schedule is not null and jsonb_typeof(p_schedule) = 'array' and jsonb_array_length(p_schedule) > 0;
$$;

-- What the reserve has already promised: live holds, discounts attached to open loans, top-ups owed or in flight.
create or replace function public.fee_discount_committed(p_except_use uuid default null)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(case when u.state in ('top_up_pending', 'claimed') then coalesce(u.top_up_amount, u.amount) else u.amount end), 0)
    from public.fee_discount_uses u
   where (p_except_use is null or u.id <> p_except_use)
     and ((u.state = 'held' and u.hold_expires_at > now()) or u.state in ('attached', 'top_up_pending', 'claimed'));
$$;

-- Top-ups in the last 24 hours that were sent or may still land.
create or replace function public.fee_discount_used_today()
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(a.amount), 0)
    from public.fee_discount_top_up_attempts a
   where a.outcome in ('prepared', 'broadcast', 'confirmed') and a.created_at > now() - interval '24 hours';
$$;

create or replace function public.fee_discount_log_error(p_loan uuid, p_place text, p_message text, p_detail jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.fee_discount_errors (loan_id, place, message, detail) values (p_loan, p_place, left(p_message, 500), p_detail);
exception when others then
  raise warning 'fee_discount_log_error(%): % / %', p_place, p_message, sqlerrm;
end $$;

-- Housekeeping, run inside the lock: expired holds, discounts on requests that are gone, expired credits.
-- Lock order: loans row, then the use row.
create or replace function public.fee_discount_sweep()
returns void language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_loan public.loans;
  v_use public.fee_discount_uses;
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
     where u.state = 'attached'
       and (l.id is null or l.refunded_at is not null
            or (l.loan_status::text = 'Requested' and l.created_at < now() - interval '8 days')
            -- closed by hand in a way the repayment trigger did not see (not the trigger's own fallback close)
            or (l.repayment_status::text = 'Paid' and l.fee_discount_state is distinct from 'top_up_pending'))
  loop
    v_loan := null;
    select l.* into v_loan from public.loans l where l.id = r.loan_id for update;
    select u.* into v_use from public.fee_discount_uses u where u.id = r.id and u.state = 'attached' for update;
    continue when not found;
    if v_loan.id is not null and v_loan.refunded_at is null and v_loan.repayment_status::text = 'Paid' then
      continue when v_loan.fee_discount_state = 'top_up_pending';
      -- Nothing is owed by us; the credit goes back.
      update public.fee_discount_uses set state = 'released', top_up_amount = 0, used_at = now(), updated_at = now() where id = v_use.id;
      update public.loans set fee_discount_state = 'released' where id = v_loan.id;
      insert into public.fee_discount_events (kind, user_id, loan_id, credit_id, amount, detail)
      values ('released', v_use.user_id, v_use.loan_id, v_use.credit_id, v_use.amount, jsonb_build_object('why', 'closed without it'));
    elsif v_loan.id is null or v_loan.refunded_at is not null
          or (v_loan.loan_status::text = 'Requested' and v_loan.created_at < now() - interval '8 days') then
      update public.fee_discount_uses set state = 'void', updated_at = now(), last_error = 'loan gone' where id = v_use.id;
      if v_loan.id is not null then
        update public.loans set fee_discount_amount = null, fee_discount_state = 'void' where id = v_loan.id;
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

-- The credit this person could use now: earned, not expired, not tied to a live use. Oldest first.
create or replace function public.fee_discount_available_credit(p_user uuid, p_except_use uuid default null)
returns public.fee_discount_credits language sql stable security definer set search_path = '' as $$
  select c.* from public.fee_discount_credits c
   where c.user_id = p_user and c.expires_at > now()
     and not exists (select 1 from public.fee_discount_uses u
                      where u.credit_id = c.id and (p_except_use is null or u.id <> p_except_use)
                        and u.state in ('held', 'attached', 'top_up_pending', 'claimed', 'sent', 'absorbed')
                        and not (u.state = 'held' and u.hold_expires_at <= now())
                        -- attached to a request that was deleted or refunded: free again (the sweep tidies the row)
                        and not (u.state = 'attached' and not exists (
                              select 1 from public.loans l where l.id = u.loan_id and l.refunded_at is null)))
   order by c.earned_at
   limit 1;
$$;

-- People this borrower is tied to: accounts linked by device / home internet / WhatsApp / Facebook / wallet / ID
-- (the existing public.linked_accounts), and their inviter and invitees (friend_referrals). A loan funded by one
-- of them is not "a fee they paid" for the cap below. Null = the links could not be read (→ no discount).
create or replace function public.fee_discount_related_users(p_user uuid)
returns uuid[] language plpgsql stable security definer set search_path = '' as $$
declare v uuid[];
begin
  select coalesce(array_agg(distinct x.id), '{}') into v from (
    select (j ->> 'user_id')::uuid id from jsonb_array_elements(coalesce(public.linked_accounts(p_user), '[]'::jsonb)) j
    union all select r.referrer_user_id from public.friend_referrals r where r.referred_user_id = p_user
    union all select r.referred_user_id from public.friend_referrals r where r.referrer_user_id = p_user
    union all select p_user
  ) x where x.id is not null;
  return v;
exception when others then
  raise warning 'fee_discount_related_users: %', sqlerrm;
  return null;
end $$;

-- Never free money. Fees this person really paid on fully repaid loans, less what the reserve covered; their
-- discounts, used or promised, stay ≤ half of that. Not counted as fees paid: Indonesia loans, refunded or test
-- loans, loans whose interest was handed back (by the lender or as a referral refund), and loans funded by
-- someone tied to them (see fee_discount_related_users; also the same wallet on both sides, or a referral code
-- owned by the lender).
create or replace function public.fee_discount_lifetime_room(p_user uuid, p_except_use uuid default null)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare
  v_related uuid[] := public.fee_discount_related_users(p_user);
  v_fees numeric;
  v_given numeric;
  v_promised numeric;
begin
  if v_related is null then return 0; end if;
  select coalesce(sum(greatest(l.total_repayment_amount - l.loan_amount, 0)), 0) into v_fees
    from public.loans l
   where l.borrower_user_id = p_user and l.repayment_status::text = 'Paid'
     and l.refunded_at is null and l.interest_returned_at is null
     and not coalesce(l.is_test, false)
     and l.market is distinct from 'ID'
     and not exists (select 1 from public.interest_refunds ir where ir.loan_id = l.id)
     and l.lender_user_id is not null and not (l.lender_user_id = any (v_related))
     and lower(coalesce(l.lender_wallet, 'x')) <> lower(coalesce(l.borrower_wallet, 'y'))
     and not exists (select 1 from public.referral_codes rc where rc.id = l.referral_code_id and rc.owner_user_id = l.lender_user_id);
  select coalesce(sum(coalesce(u.top_up_amount, u.amount)), 0) into v_given
    from public.fee_discount_uses u
   where u.user_id = p_user and u.state in ('top_up_pending', 'claimed', 'sent', 'absorbed');
  select coalesce(sum(u.amount), 0) into v_promised
    from public.fee_discount_uses u
   where u.user_id = p_user and (p_except_use is null or u.id <> p_except_use)
     and (u.state = 'attached' or (u.state = 'held' and u.hold_expires_at > now()));
  return round((v_fees - v_given) / 2 - v_given - v_promised, 6);
end $$;

-- The app's own rule (app_private.has_overdue_loan → loan_past_due_at: after the due day ends in the loan's zone).
create or replace function public.fee_discount_has_overdue(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app_private.has_overdue_loan(p_user);
$$;

-- ── borrower: what do I have? (no chain read; the request form asks the server for the real hold) ──────
create or replace function public.my_fee_discount()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_credit public.fee_discount_credits;
  v_latest public.fee_discount_credits;
begin
  if v_user is null or not public.fee_discount_enabled_for(v_user) then
    return jsonb_build_object('enabled', false, 'available', false);
  end if;
  v_credit := public.fee_discount_available_credit(v_user);
  select c.* into v_latest from public.fee_discount_credits c where c.user_id = v_user order by c.earned_at desc limit 1;
  return jsonb_build_object(
    'enabled', true,
    'available', v_credit.id is not null,
    'amount', v_credit.amount,
    'expires_at', v_credit.expires_at,
    -- For the "You paid early!" medal: the loan that last earned one, and when.
    'earned_loan_id', v_latest.earned_loan_id,
    'earned_at', v_latest.earned_at,
    'earned_amount', v_latest.amount,
    'earned_expires_at', v_latest.expires_at);
end $$;

-- ── server: reserve the dollar while the borrower looks at the request ─────────────────────────────────
-- p_allowance_micros / p_balance_micros: USDC allowance(reserve → spender) and balanceOf(reserve), read
-- on-chain by the caller a moment ago. Returns {ok:true, amount, hold_id, expires_at} or {ok:false, reason}.
-- A hold lasts 30 minutes. Asking again does NOT move the end time unless under 10 minutes are left; that is a
-- renewal, and a credit gets at most 2 (so 90 minutes in all), then a 1-hour cool-off.
create or replace function public.fee_discount_hold(
  p_user uuid, p_loan_amount numeric, p_total numeric, p_split boolean,
  p_allowance_micros bigint, p_balance_micros bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_existing public.fee_discount_uses;
  v_credit public.fee_discount_credits;
  v_amount numeric;
  v_fee numeric := coalesce(p_total, 0) - coalesce(p_loan_amount, 0);
  v_reserve numeric := least(coalesce(p_allowance_micros, 0), coalesce(p_balance_micros, 0)) / 1000000.0;
  v_market text;
  v_use public.fee_discount_uses;
  v_no jsonb;
  v_needs_grant boolean;
begin
  if p_user is null or not public.fee_discount_enabled_for(p_user) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  perform public.fee_discount_lock();
  perform public.fee_discount_sweep();

  select u.* into v_existing from public.fee_discount_uses u where u.user_id = p_user and u.state = 'held' for update;

  select us.market into v_market from public.users us where us.id = p_user;
  v_credit := public.fee_discount_available_credit(p_user, v_existing.id);
  v_amount := v_credit.amount;
  -- A new hold, a different credit, or an existing hold with under 10 minutes left needs a (re)grant.
  v_needs_grant := v_existing.id is null or v_existing.credit_id is distinct from v_credit.id
                   or v_existing.hold_expires_at < now() + interval '10 minutes';
  if v_credit.id is not null and v_credit.hold_cooloff_until is not null and v_credit.hold_cooloff_until <= now() then
    update public.fee_discount_credits set hold_grants = 0, hold_cooloff_until = null where id = v_credit.id returning * into v_credit;
  end if;

  v_no := case
    when v_market = 'ID' then jsonb_build_object('ok', false, 'reason', 'market')
    when coalesce(p_split, false) then jsonb_build_object('ok', false, 'reason', 'two_payments')
    when public.fee_discount_setting('fee_discount_reserve_wallet') !~* '^0x[0-9a-f]{40}$' then jsonb_build_object('ok', false, 'reason', 'no_reserve')
    when v_credit.id is null then jsonb_build_object('ok', false, 'reason', 'none')
    when public.fee_discount_has_overdue(p_user) then jsonb_build_object('ok', false, 'reason', 'overdue')
    when p_loan_amount is null or p_loan_amount <= 0 or v_fee < 2 * v_amount then jsonb_build_object('ok', false, 'reason', 'fee_too_small')
    when v_amount > public.fee_discount_number('fee_discount_max_top_up', 2) then jsonb_build_object('ok', false, 'reason', 'over_max')
    when v_needs_grant and v_credit.hold_grants >= 3 then jsonb_build_object('ok', false, 'reason', 'cooloff', 'until', v_credit.hold_cooloff_until)
    when public.fee_discount_lifetime_room(p_user, v_existing.id) < v_amount then jsonb_build_object('ok', false, 'reason', 'lifetime')
    when public.fee_discount_committed(v_existing.id) + v_amount > v_reserve then jsonb_build_object('ok', false, 'reason', 'reserve')
    else null end;

  if v_no is not null then
    -- They no longer qualify (or the reserve ran out): an older hold must not linger. (A cool-off refusal
    -- leaves a still-running hold alone: it simply is not extended.)
    if v_existing.id is not null and v_no ->> 'reason' <> 'cooloff' then
      update public.fee_discount_uses set state = 'void', updated_at = now(), last_error = v_no ->> 'reason' where id = v_existing.id;
      insert into public.fee_discount_events (kind, user_id, credit_id, amount, detail)
      values ('void', p_user, v_existing.credit_id, v_existing.amount, jsonb_build_object('why', v_no ->> 'reason'));
    end if;
    if v_no ->> 'reason' = 'cooloff' and v_existing.id is not null and v_existing.hold_expires_at > now() then
      return jsonb_build_object('ok', true, 'amount', v_existing.amount, 'hold_id', v_existing.id, 'expires_at', v_existing.hold_expires_at,
                                'credit_expires_at', v_credit.expires_at);
    end if;
    return v_no;
  end if;

  if not v_needs_grant then
    -- Same hold, plenty of time left: nothing moves.
    return jsonb_build_object('ok', true, 'amount', v_existing.amount, 'hold_id', v_existing.id, 'expires_at', v_existing.hold_expires_at,
                              'credit_expires_at', v_credit.expires_at);
  end if;

  update public.fee_discount_credits
     set hold_grants = hold_grants + 1,
         hold_cooloff_until = case when hold_grants + 1 >= 3 then now() + interval '30 minutes' + interval '1 hour' else hold_cooloff_until end
   where id = v_credit.id;

  if v_existing.id is not null then
    update public.fee_discount_uses
       set credit_id = v_credit.id, amount = v_amount, hold_expires_at = now() + interval '30 minutes', updated_at = now()
     where id = v_existing.id
     returning * into v_use;
  else
    insert into public.fee_discount_uses (credit_id, user_id, amount, state, hold_expires_at)
    values (v_credit.id, p_user, v_amount, 'held', now() + interval '30 minutes')
    returning * into v_use;
    insert into public.fee_discount_events (kind, user_id, credit_id, amount)
    values ('held', p_user, v_credit.id, v_amount);
  end if;
  return jsonb_build_object('ok', true, 'amount', v_use.amount, 'hold_id', v_use.id, 'expires_at', v_use.hold_expires_at,
                            'credit_expires_at', v_credit.expires_at);
end $$;

-- ── loans BEFORE INSERT: bind the hold to the new request ──────────────────────────────────────────────
-- Runs as whoever inserts the loan (borrowers). SECURITY DEFINER, public tables only, and the whole body is
-- inside an exception guard: whatever goes wrong, the request is inserted exactly as it would have been,
-- just without a discount. Named zzz_ so it runs after the triggers that set the market and check the terms.
create or replace function public.fee_discount_bind_on_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_use public.fee_discount_uses;
begin
  -- Nobody inserts a loan with a discount already on it.
  new.fee_discount_amount := null;
  new.fee_discount_state := null;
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
    new.fee_discount_amount := v_use.amount;
    new.fee_discount_state := 'attached';
  exception when others then
    new.fee_discount_amount := null;
    new.fee_discount_state := null;
    raise warning 'fee_discount_bind_on_insert: %', sqlerrm;
  end;
  return new;
end $$;

set lock_timeout = '5s';
drop trigger if exists zzz_fee_discount_bind on public.loans;
create trigger zzz_fee_discount_bind
  before insert on public.loans
  for each row execute function public.fee_discount_bind_on_insert();
reset lock_timeout;

-- Borrowers can't write the two columns (same idea as trg_keep_loan_repayment_limit). No table reads.
-- One change passes: attached → released, which the repayment trigger above it makes when the borrower adds a
-- payment plan (a borrower setting it by hand only gives up their own discount on screen).
create or replace function public.fee_discount_keep_loan_columns()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.fee_discount_amount := old.fee_discount_amount;
    if not (old.fee_discount_state = 'attached' and new.fee_discount_state = 'released') then
      new.fee_discount_state := old.fee_discount_state;
    end if;
  end if;
  return new;
end $$;

set lock_timeout = '5s';
drop trigger if exists trg_keep_loan_fee_discount on public.loans;
create trigger trg_keep_loan_fee_discount
  before update on public.loans
  for each row execute function public.fee_discount_keep_loan_columns();
reset lock_timeout;

-- ── loans BEFORE UPDATE: the paid decision for a discounted loan, and earning ──────────────────────────
-- Named aa_ so it runs before every other BEFORE UPDATE trigger: they all see the final Paid row.
--   * A loan with NO attached discount is never changed here (only read, to see if it earns one).
--   * Switch off + no attached discount = returns at once.
--   * The trigger holds the loans row; it then locks the use row (the lock order stated at the top).
--   * Any error inside: the BORROWER IS STILL DONE. If their payment reached total − discount, the loan
--     closes in full with fee_discount_state 'top_up_pending', one row goes to fee_discount_errors, and
--     fee_discount_repair() finishes the bookkeeping. Any other error: the row goes through as written.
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
begin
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
  if old.fee_discount_state = 'attached' and public.fee_discount_has_plan(new.repayment_schedule)
     and not public.fee_discount_has_plan(old.repayment_schedule) then
    begin
      select u.* into v_use from public.fee_discount_uses u where u.loan_id = new.id and u.state = 'attached' for update;
      if found then
        update public.fee_discount_uses set state = 'released', top_up_amount = 0, updated_at = now(), last_error = 'payment plan added' where id = v_use.id;
        insert into public.fee_discount_events (kind, user_id, loan_id, credit_id, amount, detail)
        values ('released', v_use.user_id, new.id, v_use.credit_id, v_use.amount, jsonb_build_object('why', 'payment plan added'));
      end if;
      new.fee_discount_state := 'released';
    exception when others then
      raise warning 'fee_discount_on_repayment (plan): %', sqlerrm;
    end;
  end if;

  -- Only when money came in or the loan was closed (or the repair asks), never for a loan already Paid.
  if coalesce(old.repayment_status::text, '') = 'Paid' then return new; end if;
  if not v_repair and coalesce(new.repaid_amount, 0) <= coalesce(old.repaid_amount, 0)
     and coalesce(new.repayment_status::text, '') <> 'Paid' then
    return new;
  end if;
  -- Borrowers can't write repaid_amount / repayment_status at all: trg_enforce_loan_money_columns raises after
  -- this trigger and the whole statement, including anything written here, rolls back.
  v_original := new;

  begin
    -- 1. A discounted loan: does this payment settle the borrower's side?
    if new.fee_discount_state = 'attached' then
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
          new.fee_discount_state := 'released';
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
          new.fee_discount_amount := v_top_up; -- from here on: what the reserve covers
          new.fee_discount_state := case when v_absorbed then 'absorbed' else 'top_up_pending' end;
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
  exception when others then
    -- Everything written in the block above is undone. The borrower must not be stranded by OUR error.
    v_error := sqlerrm;
    raise warning 'fee_discount_on_repayment: %', v_error;
    new := v_original;
    v_shortfall := round(new.total_repayment_amount - coalesce(new.repaid_amount, 0), 6);
    if new.fee_discount_state = 'attached' and new.loan_status::text = 'Lent' and new.refunded_at is null
       and coalesce(new.repayment_status::text, '') <> 'Paid'
       and v_shortfall > 0.005 and v_shortfall <= coalesce(new.fee_discount_amount, 0) + 0.005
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
        jsonb_build_object('closed_for_borrower', true, 'borrower_paid', coalesce(new.repaid_amount, 0), 'top_up', least(new.fee_discount_amount, v_shortfall)));
      new.fee_discount_amount := least(new.fee_discount_amount, v_shortfall);
      new.repaid_amount := new.total_repayment_amount;
      new.repayment_status := 'Paid'::public.repayment_status;
      new.repaid_at := coalesce(new.repaid_at, now());
      new.fee_discount_state := 'top_up_pending';
    else
      perform public.fee_discount_log_error(new.id, 'repayment', v_error, jsonb_build_object('closed_for_borrower', false));
    end if;
    return new;
  end;
  return new;
end $$;

set lock_timeout = '5s';
drop trigger if exists aa_fee_discount_on_repayment on public.loans;
create trigger aa_fee_discount_on_repayment
  before update on public.loans
  for each row execute function public.fee_discount_on_repayment();
reset lock_timeout;

-- ── repair: finish what a failed trigger left ──────────────────────────────────────────────────────────
-- Called by the hourly job, the admin panel and before a top-up is sent. Lock order: loans row, then use row.
--   a) a loan the trigger's fallback closed (Paid, top_up_pending on the loan, use still 'attached'):
--      the use is moved to top_up_pending (or absorbed) so the normal sender picks it up;
--   b) a loan with an attached discount whose borrower already paid total − discount but which is not
--      Paid: it is closed the same way the trigger would have (through the trigger, with the repair flag);
--   c) a loan that says top_up_pending with no use row behind it: logged for a person.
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
begin
  perform public.fee_discount_lock();

  for r in
    select l.id from public.loans l join public.fee_discount_uses u on u.loan_id = l.id
     where u.state = 'attached' and l.fee_discount_state = 'attached' and l.loan_status::text = 'Lent'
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
     where u.state = 'attached' and l.repayment_status::text = 'Paid' and l.fee_discount_state = 'top_up_pending'
  loop
    select l.* into v_loan from public.loans l where l.id = r.loan_id for update;
    select u.* into v_use from public.fee_discount_uses u where u.id = r.id and u.state = 'attached' for update;
    continue when not found or v_loan.id is null or v_loan.fee_discount_state is distinct from 'top_up_pending';
    v_top := least(v_use.amount, coalesce(v_loan.fee_discount_amount, v_use.amount));
    v_absorbed := v_reserve <> '' and lower(coalesce(v_loan.lender_wallet, '')) = v_reserve;
    update public.fee_discount_uses
       set state = case when v_absorbed then 'absorbed' else 'top_up_pending' end,
           borrower_paid = v_loan.total_repayment_amount - v_top, top_up_amount = v_top,
           destination = lower(v_loan.lender_wallet), reserve_wallet = nullif(v_reserve, ''),
           used_at = coalesce(v_loan.repaid_at, now()), settled_at = case when v_absorbed then now() end, updated_at = now()
     where id = v_use.id;
    if v_absorbed then
      update public.loans set fee_discount_state = 'absorbed' where id = v_loan.id;
    end if;
    insert into public.fee_discount_events (kind, user_id, loan_id, credit_id, amount, detail)
    values ('repaired', v_use.user_id, v_loan.id, v_use.credit_id, v_top, jsonb_build_object('to', case when v_absorbed then 'absorbed' else 'top_up_pending' end));
    v_finished := v_finished + 1;
  end loop;

  for r in
    select l.id from public.loans l
     where l.fee_discount_state = 'top_up_pending'
       and not exists (select 1 from public.fee_discount_uses u where u.loan_id = l.id)
       and not exists (select 1 from public.fee_discount_errors e where e.loan_id = l.id and e.place = 'repair')
  loop
    perform public.fee_discount_log_error(r.id, 'repair', 'loan says top_up_pending but has no discount row', null);
    v_orphans := v_orphans + 1;
  end loop;

  return jsonb_build_object('closed', v_closed, 'finished', v_finished, 'orphans', v_orphans);
end $$;

-- ── server: the top-up ─────────────────────────────────────────────────────────────────────────────────
-- Claim: one transaction under the lock. Re-checks the loan's top-up is owed and nothing is in flight, the
-- max per top-up, the daily cap, the allowance / balance the caller just read on-chain, and that the lender
-- wallet is still the one the borrower's side was settled against. Creates the ONE live attempt row (the
-- unique index refuses a second). The caller then signs, saves the hash, broadcasts.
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
    update public.loans set fee_discount_state = 'absorbed' where id = p_loan_id;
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

-- The signed transaction is saved BEFORE it is broadcast, so every send has a hash to look up. Saving it
-- also spends the hash in used_payment_hashes, so the top-up can never be handed in as someone's repayment
-- (not even in the seconds before it confirms). A hash that is already spent there is refused.
-- p_block: the latest block when it was signed ("20 blocks later" is counted from here).
create or replace function public.fee_discount_attempt_signed(p_attempt uuid, p_tx_hash text, p_nonce bigint, p_raw_tx text, p_block bigint default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_attempt public.fee_discount_top_up_attempts;
  v_loan_id uuid;
begin
  if p_tx_hash !~* '^0x[0-9a-f]{64}$' then return false; end if;
  -- loans row first, then the attempt (the stated lock order; the insert below also touches the loans row
  -- through its foreign key).
  select a.loan_id into v_loan_id from public.fee_discount_top_up_attempts a where a.id = p_attempt;
  if not found then return false; end if;
  perform 1 from public.loans l where l.id = v_loan_id for update;
  select a.* into v_attempt from public.fee_discount_top_up_attempts a where a.id = p_attempt for update;
  if not found or v_attempt.outcome <> 'prepared' or v_attempt.tx_hash is not null then return false; end if;
  insert into public.used_payment_hashes (hash, loan_id) values (lower(p_tx_hash), v_attempt.loan_id) on conflict (hash) do nothing;
  if not found then return false; end if;
  update public.fee_discount_top_up_attempts
     set tx_hash = lower(p_tx_hash), nonce = p_nonce, raw_tx = p_raw_tx, signed_at = now(), signed_block = p_block,
         outcome = 'broadcast', updated_at = now()
   where id = p_attempt;
  return true;
exception when unique_violation then
  return false; -- the hash is on file for another attempt
end $$;

-- How an attempt ended. Compare-and-set: the caller says what it saw (p_expect_outcome, p_expect_tx_hash) and
-- nothing happens if the attempt has moved since.
--   confirmed  the receipt shows the USDC moved reserve → destination. Needs a saved hash.
--   reverted   the receipt shows the transaction was mined and failed ("receipt_reverted": true in p_proof).
--   dead       it will never land.
--              · no hash on file: it was never broadcast (the hash is saved before broadcasting). No proof,
--                but only once the attempt is at least 15 minutes old (fix round 2026-11-30, review: a
--                'prepared' attempt marked dead at once would free a second top-up while the first could
--                still be signed and sent). Earlier: {"error": "too_soon"}, nothing changes.
--              · WITH a hash: the wallet's nonce was used by a DIFFERENT transaction ("nonce_used_by": its hash).
-- reverted, and dead with a hash, both let the loan get a second transfer. So both are refused unless p_proof
-- also shows: at least 20 blocks since signing ("blocks_since_signed"); two looks at Base at least 30 seconds
-- apart that both found no unexplained transfer ("scan1_at", "scan2_at", "scan1_unexplained" = 0,
-- "scan2_unexplained" = 0); and the attempt was signed at least 10 minutes ago (checked here against signed_at).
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
    update public.loans set fee_discount_state = 'sent' where id = v_attempt.loan_id;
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

-- Is this transfer hash explained by ANOTHER loan's top-up? (This loan's own attempts, dead ones included,
-- never explain a transfer: if one of them shows up on Base, it landed.)
create or replace function public.fee_discount_hash_explained(p_hash text, p_loan_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.fee_discount_top_up_attempts a
                  where a.tx_hash = lower(p_hash) and a.loan_id <> p_loan_id);
$$;

-- "Needs a person": the sender stops; only the owner's "Mark resolved by hand" (or a later confirmed receipt) clears it.
create or replace function public.fee_discount_needs_person(p_loan_id uuid, p_note text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_use public.fee_discount_uses;
begin
  perform 1 from public.loans l where l.id = p_loan_id for update;
  select u.* into v_use from public.fee_discount_uses u where u.loan_id = p_loan_id for update;
  if not found or v_use.state not in ('top_up_pending', 'claimed') then return false; end if;
  update public.fee_discount_uses set needs_person_note = left(p_note, 500), needs_person_at = coalesce(needs_person_at, now()), updated_at = now()
   where id = v_use.id;
  if v_use.needs_person_at is null then
    insert into public.fee_discount_events (kind, user_id, loan_id, credit_id, amount, detail)
    values ('needs_person', v_use.user_id, p_loan_id, v_use.credit_id, v_use.top_up_amount, jsonb_build_object('note', left(p_note, 500)));
    return true; -- first time: tell the team
  end if;
  return false;
end $$;

-- The team is told once per loan that its top-up is waiting. True = you are the one to tell them.
create or replace function public.fee_discount_mark_alerted(p_loan_id uuid, p_error text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.fee_discount_uses set alerted_at = now(), last_error = coalesce(p_error, last_error), updated_at = now()
   where loan_id = p_loan_id and alerted_at is null;
  if found then return true; end if;
  update public.fee_discount_uses set last_error = coalesce(p_error, last_error), updated_at = now() where loan_id = p_loan_id;
  return false;
end $$;

-- Small stamps the hourly job sets: lender told, vault closed.
create or replace function public.fee_discount_stamp(p_loan_id uuid, p_what text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_what = 'lender_notified' then
    update public.fee_discount_uses set lender_notified_at = coalesce(lender_notified_at, now()) where loan_id = p_loan_id;
  elsif p_what = 'vault_closed' then
    update public.fee_discount_uses set vault_closed_at = coalesce(vault_closed_at, now()) where loan_id = p_loan_id;
  end if;
end $$;

-- What the sender needs to know about one loan's top-up.
create or replace function public.fee_discount_top_up_state(p_loan_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'state', u.state, 'amount', u.top_up_amount, 'destination', u.destination, 'tx_hash', u.tx_hash,
    'borrower_paid', u.borrower_paid, 'needs_person', u.needs_person_at is not null, 'needs_person_note', u.needs_person_note,
    'reserve_wallet', nullif(lower(public.fee_discount_setting('fee_discount_reserve_wallet')), ''),
    'tracking_id', l.tracking_id, 'vault', l.vault_address is not null, 'borrower_user_id', l.borrower_user_id,
    'attempt', (select to_jsonb(a) from public.fee_discount_top_up_attempts a
                 where a.loan_id = u.loan_id and a.outcome in ('prepared', 'broadcast', 'confirmed')))
    from public.fee_discount_uses u
    left join public.loans l on l.id = u.loan_id
   where u.loan_id = p_loan_id;
$$;

-- The hourly job's to-do list (one read). Error rows are handed out once (alerted_at is stamped here).
create or replace function public.fee_discount_tick_work()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_errors jsonb;
begin
  with taken as (
    update public.fee_discount_errors e set alerted_at = now() where e.alerted_at is null
    returning e.id, e.loan_id, e.place, e.message, e.detail
  )
  select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) into v_errors from taken t;
  return jsonb_build_object(
    'errors', v_errors,
    'pending', coalesce((
      select jsonb_agg(jsonb_build_object('loan_id', u.loan_id, 'tracking_id', l.tracking_id, 'amount', u.top_up_amount,
                                          'needs_person', u.needs_person_at is not null, 'used_at', u.used_at) order by u.used_at)
        from public.fee_discount_uses u left join public.loans l on l.id = u.loan_id
       where u.state in ('top_up_pending', 'claimed')), '[]'::jsonb),
    -- lenders not told yet: the top-up landed (or was absorbed), or 10 minutes have passed without it
    'lender_due', coalesce((
      select jsonb_agg(jsonb_build_object('loan_id', u.loan_id, 'state', u.state))
        from public.fee_discount_uses u
       where u.lender_notified_at is null and u.used_at > now() - interval '3 days'
         and (u.state in ('sent', 'absorbed') or (u.state in ('top_up_pending', 'claimed') and u.used_at < now() - interval '10 minutes'))), '[]'::jsonb),
    -- discounted vault loans that may still have the reserve's dollar open in the vault
    'vault_open', coalesce((
      select jsonb_agg(jsonb_build_object('loan_id', u.loan_id, 'tracking_id', l.tracking_id, 'amount', u.top_up_amount,
                                          'vault_address', l.vault_address, 'state', u.state))
        from public.fee_discount_uses u join public.loans l on l.id = u.loan_id
       where u.state in ('sent', 'absorbed') and l.vault_address is not null and u.vault_closed_at is null), '[]'::jsonb));
end $$;

-- ── admin ──────────────────────────────────────────────────────────────────────────────────────────────
-- Read for Admin → Fee discount reserve. The on-chain numbers (allowance, balance) come from the edge
-- function / the admin's browser; everything here is the database's side.
create or replace function public.fee_discount_admin_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'mode', lower(public.fee_discount_setting('fee_discount')),
    'test_user_ids', public.fee_discount_setting('fee_discount_test_user_ids'),
    'reserve_wallet', lower(public.fee_discount_setting('fee_discount_reserve_wallet')),
    'spender_wallet', lower(public.fee_discount_setting('fee_discount_spender_wallet')),
    'max_top_up', public.fee_discount_number('fee_discount_max_top_up', 2),
    'daily_cap', public.fee_discount_number('fee_discount_daily_cap', 20),
    'low_allowance', public.fee_discount_number('fee_discount_low_allowance', 5),
    'used_today', public.fee_discount_used_today(),
    'committed', public.fee_discount_committed(),
    'credits_available', (select count(*) from public.fee_discount_credits c where c.expires_at > now()
                            and not exists (select 1 from public.fee_discount_uses u where u.credit_id = c.id
                                             and u.state in ('held', 'attached', 'top_up_pending', 'claimed', 'sent', 'absorbed'))),
    'errors', coalesce((
      select jsonb_agg(to_jsonb(e) order by e.id desc) from (select * from public.fee_discount_errors order by id desc limit 10) e), '[]'::jsonb),
    'pending', coalesce((
      select jsonb_agg(jsonb_build_object(
               'loan_id', u.loan_id, 'tracking_id', l.tracking_id, 'borrower_user_id', u.user_id, 'state', u.state,
               'amount', u.top_up_amount, 'destination', u.destination, 'vault', l.vault_address is not null,
               'used_at', u.used_at, 'last_error', u.last_error,
               'needs_person', u.needs_person_at is not null, 'needs_person_note', u.needs_person_note,
               'attempt', (select jsonb_build_object('attempt_no', a.attempt_no, 'outcome', a.outcome, 'tx_hash', a.tx_hash, 'created_at', a.created_at)
                             from public.fee_discount_top_up_attempts a
                            where a.loan_id = u.loan_id and a.outcome in ('prepared', 'broadcast')))
             order by u.used_at)
        from public.fee_discount_uses u left join public.loans l on l.id = u.loan_id
       where u.state in ('top_up_pending', 'claimed')), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(to_jsonb(e) order by e.id desc)
        from (select * from public.fee_discount_events order by id desc limit 40) e), '[]'::jsonb));
end $$;

-- The owner sets which wallet is the reserve (his own) from the admin panel, before approving.
create or replace function public.fee_discount_admin_set_reserve(p_wallet text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_wallet text := lower(btrim(coalesce(p_wallet, '')));
begin
  if not exists (select 1 from public.admin_users a where a.user_id = auth.uid() and a.active and a.role = 'owner') then
    raise exception 'Only the owner can set the reserve wallet' using errcode = '42501';
  end if;
  if v_wallet <> '' and v_wallet !~ '^0x[0-9a-f]{40}$' then
    return jsonb_build_object('error', 'bad_address');
  end if;
  insert into public.telegram_bot_settings (key, value, updated_at) values ('fee_discount_reserve_wallet', v_wallet, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  insert into public.fee_discount_events (kind, user_id, detail)
  values ('config', auth.uid(), jsonb_build_object('reserve_wallet', v_wallet));
  return jsonb_build_object('ok', true, 'reserve_wallet', v_wallet);
end $$;

-- Owner only: "Mark resolved by hand". For a top-up that needs a person: the owner looked at Base and says
-- how it ended. With a tx hash = the dollar reached the lender in that transaction (recorded as sent, the hash
-- is spent). Without = settled outside (e.g. he paid the lender himself). A note is required. Any attempt
-- still open is closed without being sent again.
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
  update public.loans set fee_discount_state = 'sent' where id = p_loan_id;
  if v_hash is not null then
    insert into public.used_payment_hashes (hash, loan_id) values (v_hash, p_loan_id) on conflict (hash) do nothing;
  end if;
  insert into public.fee_discount_events (kind, user_id, loan_id, credit_id, amount, tx_hash, detail)
  values ('resolved_by_hand', auth.uid(), p_loan_id, v_use.credit_id, v_use.top_up_amount, v_hash, jsonb_build_object('note', left(p_note, 500)));
  return jsonb_build_object('ok', true);
end $$;

-- ── Referral interest refunds: never hand back the part the reserve paid ───────────────────────────────
-- app_private.queue_interest_refunds (20261101120000) refunds total − loan_amount, up to $5. On a discounted
-- loan the borrower paid the fee less the discount, so the refund is trimmed by what the reserve covered.
-- A BEFORE INSERT trigger on interest_refunds (rows are only inserted by that server function), guarded:
-- any error leaves the row as it was.
create or replace function public.fee_discount_trim_interest_refund()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_covered numeric;
begin
  begin
    if new.loan_id is null then return new; end if;
    select coalesce(u.top_up_amount, 0) into v_covered
      from public.fee_discount_uses u
     where u.loan_id = new.loan_id and u.state in ('top_up_pending', 'claimed', 'sent', 'absorbed');
    if coalesce(v_covered, 0) > 0 and new.interest_usd - v_covered >= 0.01 then
      new.interest_usd := round(new.interest_usd - v_covered, 2);
      new.amount_usd := least(new.amount_usd, new.interest_usd);
    end if;
  exception when others then
    raise warning 'fee_discount_trim_interest_refund: %', sqlerrm;
  end;
  return new;
end $$;

drop trigger if exists trg_fee_discount_trim_interest_refund on public.interest_refunds;
create trigger trg_fee_discount_trim_interest_refund
  before insert on public.interest_refunds
  for each row execute function public.fee_discount_trim_interest_refund();

-- ── Messenger repay-reminder template: the amount is the borrower's side ───────────────────────────────
-- Same function as 20261122120000_messenger_relay_all_outside_window.sql; the only change is "owed": an
-- attached fee discount comes off it (three marked lines). No discount attached = the same rows as before.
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
             case when l.fee_discount_state = 'attached' then coalesce(l.fee_discount_amount, 0) else 0 end discount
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

-- ── grants ─────────────────────────────────────────────────────────────────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array[
    'public.fee_discount_setting(text)', 'public.fee_discount_number(text, numeric)', 'public.fee_discount_enabled_for(uuid)',
    'public.fee_discount_lock()', 'public.fee_discount_committed(uuid)', 'public.fee_discount_used_today()',
    'public.fee_discount_sweep()', 'public.fee_discount_available_credit(uuid, uuid)', 'public.fee_discount_lifetime_room(uuid, uuid)',
    'public.fee_discount_related_users(uuid)', 'public.fee_discount_has_plan(jsonb)', 'public.fee_discount_log_error(uuid, text, text, jsonb)',
    'public.fee_discount_has_overdue(uuid)', 'public.fee_discount_hold(uuid, numeric, numeric, boolean, bigint, bigint)',
    'public.fee_discount_claim_top_up(uuid, bigint, bigint, text)', 'public.fee_discount_attempt_signed(uuid, text, bigint, text, bigint)',
    'public.fee_discount_attempt_result(uuid, text, text, text, text, jsonb)', 'public.fee_discount_mark_alerted(uuid, text)',
    'public.fee_discount_hash_explained(text, uuid)', 'public.fee_discount_needs_person(uuid, text)', 'public.fee_discount_stamp(uuid, text)',
    'public.fee_discount_top_up_state(uuid)', 'public.fee_discount_tick_work()', 'public.fee_discount_repair()',
    'public.fee_discount_bind_on_insert()', 'public.fee_discount_on_repayment()',
    'public.fee_discount_keep_loan_columns()', 'public.fee_discount_trim_interest_refund()',
    'public.gas_wallet_take_turn(text, integer)', 'public.gas_wallet_end_turn(text)',
    'public.gas_wallet_log_nonce(bigint, text, text, text)', 'public.gas_wallet_nonce_users(bigint, text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

revoke all on function public.my_fee_discount() from public, anon;
grant execute on function public.my_fee_discount() to authenticated, service_role;
revoke all on function public.fee_discount_admin_overview() from public, anon;
grant execute on function public.fee_discount_admin_overview() to authenticated, service_role;
revoke all on function public.fee_discount_admin_set_reserve(text) from public, anon;
grant execute on function public.fee_discount_admin_set_reserve(text) to authenticated;
revoke all on function public.fee_discount_admin_resolve(uuid, text, text) from public, anon;
grant execute on function public.fee_discount_admin_resolve(uuid, text, text) to authenticated;

-- The two loans columns are readable by anyone who can read the loan row: the table has a table-wide SELECT
-- grant and an "anyone can read loans" policy, and a column-level REVOKE does nothing while the table-wide
-- grant stands. Hiding them from lenders would mean re-granting every other column one by one, which breaks
-- the app's select('*'). Left as is on purpose.
