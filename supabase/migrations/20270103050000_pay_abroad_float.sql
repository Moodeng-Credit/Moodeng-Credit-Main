-- Repay from abroad: the float (George, 2027-01-01: "people expect it immediate", "make this automatic").
--
-- Until now, after the seller released the USDT in Binance, the team converted it to USDC and withdrew it to the
-- borrower's Moodeng wallet by hand: several Binance screens and a wait, for every payment. Now the borrower is paid
-- from a FLOAT: a wallet the owner keeps a small amount of USDC in. When the team marks the order "The USDT arrived",
-- the server sends the borrower's USDC from the float by itself, and the owner empties Binance into the float in one
-- batch whenever he likes.
--
-- HOW THE MONEY IS KEPT SAFE. No key of the float wallet is ever on the server. The owner approves the server's small
-- wallet (the gas wallet, the same spender as the fee discount: settings key fee_discount_spender_wallet) to move a set
-- amount of USDC; he can approve more or set it back to 0 at any time. The server wallet only ever calls USDC
-- transferFrom(float → the borrower's wallet on the loan), and on top of the approved amount this file enforces:
--   · one payout an order (unique), only for an order the team marked `arrived`;
--   · the amount is the order's own: the USDT bought minus Binance's $0.20 sending fee, never under what is owed and
--     never more than $0.50 over it;
--   · the wallet is the one on the loan, and if it changed since the payout was made a person decides;
--   · a max for one payout and a cap for 24 hours (settings pay_abroad_float_max, pay_abroad_float_daily_cap);
--   · a switch (pay_abroad_float: anything but "off" is on).
-- The sending itself is the fee discount's sender (supabase/functions/_shared/feeDiscountSender.ts), unchanged: the
-- hash is saved before the transaction is broadcast, one attempt is alive at a time, and a second transfer is only
-- allowed with proof that the first moved no money. The functions below are that sender's store for payouts.
--
-- Nothing here pays anybody until the owner sets the float wallet and approves an amount (Admin → Repay from abroad).
-- Until then the team page shows the by-hand steps, as before.
--
-- Safe to run twice. Rollback: select cron.unschedule('pay-abroad-float-retry'); delete from private.cron_tasks where
-- jobname = 'pay-abroad-float-retry'; drop the functions below, drop the two tables,
-- delete the settings rows pay_abroad_float%, delete from public.team_post_rules where pattern like '^💸 Paid from the float%';
set lock_timeout = '5s';

create table if not exists public.pay_abroad_payouts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.pay_abroad_orders (id),
  loan_id uuid not null,
  user_id uuid not null,
  amount numeric(12, 6) not null check (amount > 0 and amount <= 500),
  to_wallet text not null check (to_wallet ~ '^0x[0-9a-f]{40}$'),
  state text not null default 'pending' check (state in ('pending', 'claimed', 'sent', 'by_hand')),
  tx_hash text,
  last_error text,
  alerted_at timestamptz,
  needs_person_at timestamptz,
  needs_person_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  settled_at timestamptz
);
comment on table public.pay_abroad_payouts is
  'One row an order of Repay from abroad that is paid from the float: what the borrower gets, where, and how it ended. Written by the edge functions only.';

create table if not exists public.pay_abroad_payout_attempts (
  id uuid primary key default gen_random_uuid(),
  payout_id uuid not null references public.pay_abroad_payouts (id),
  order_id uuid not null,
  loan_id uuid not null,
  attempt_no integer not null,
  amount numeric(12, 6) not null check (amount > 0 and amount <= 500),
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
-- Never twice: an order has ONE attempt that is not proven dead, whatever the calling code believes.
create unique index if not exists pay_abroad_payout_one_live_attempt
  on public.pay_abroad_payout_attempts (order_id) where outcome in ('prepared', 'broadcast', 'confirmed');
create index if not exists pay_abroad_payout_attempts_created on public.pay_abroad_payout_attempts (created_at desc);

alter table public.pay_abroad_payouts enable row level security;
alter table public.pay_abroad_payout_attempts enable row level security;
revoke all on public.pay_abroad_payouts, public.pay_abroad_payout_attempts from public, anon, authenticated;
grant select, insert, update on public.pay_abroad_payouts, public.pay_abroad_payout_attempts to service_role;

insert into public.telegram_bot_settings (key, value, updated_at) values
  ('pay_abroad_float', 'on', now()),
  ('pay_abroad_float_wallet', '', now()),
  ('pay_abroad_float_max', '100', now()),
  ('pay_abroad_float_daily_cap', '250', now())
on conflict (key) do nothing;

-- ── small readers ──────────────────────────────────────────────────────────────────────────────────────
create or replace function public.pay_abroad_float_setting(p_key text)
returns text language sql stable security definer set search_path = '' as $$
  select btrim(coalesce((select s.value from public.telegram_bot_settings s where s.key = p_key), ''));
$$;

create or replace function public.pay_abroad_float_number(p_key text, p_default numeric)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare v text := public.pay_abroad_float_setting(p_key);
begin
  if v ~ '^[0-9]+(\.[0-9]+)?$' then return v::numeric; end if;
  return p_default;
end $$;

-- USDC that left the float, or may still leave it, in the last 24 hours.
create or replace function public.pay_abroad_float_used_today()
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(a.amount), 0) from public.pay_abroad_payout_attempts a
   where a.outcome in ('prepared', 'broadcast', 'confirmed') and a.created_at > now() - interval '24 hours';
$$;

-- ── a payout begins: the team marked the order "The USDT arrived" ──────────────────────────────────────
-- Makes the order's ONE payout row. Nothing is sent here. Returns {ok} or {error}; "off" and "no_float" mean the
-- team pays by hand, as before.
create or replace function public.pay_abroad_payout_begin(p_order uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.pay_abroad_orders;
  v_loan public.loans;
  v_amount numeric;
  v_dest text;
begin
  if lower(public.pay_abroad_float_setting('pay_abroad_float')) = 'off' then return jsonb_build_object('error', 'off'); end if;
  if lower(public.pay_abroad_float_setting('pay_abroad_float_wallet')) !~ '^0x[0-9a-f]{40}$' then return jsonb_build_object('error', 'no_float'); end if;
  perform pg_advisory_xact_lock(hashtext('pay_abroad_float'));
  select x.* into o from public.pay_abroad_orders x where x.id = p_order for update;
  if not found then return jsonb_build_object('error', 'no_order'); end if;
  if exists (select 1 from public.pay_abroad_payouts p where p.order_id = p_order) then return jsonb_build_object('ok', true, 'already', true); end if;
  if o.status <> 'arrived' then return jsonb_build_object('error', 'not_arrived'); end if;
  select l.* into v_loan from public.loans l where l.id = o.loan_id;
  if not found then return jsonb_build_object('error', 'loan_missing'); end if;
  v_dest := lower(coalesce(v_loan.borrower_wallet, ''));
  if v_dest !~ '^0x[0-9a-f]{40}$' then return jsonb_build_object('error', 'bad_destination'); end if;
  -- What the team did by hand until now: everything that was bought, minus Binance's sending fee.
  v_amount := round(o.usdt - 0.20, 2);
  if v_amount is null or v_amount < o.owed_usd or v_amount > o.owed_usd + 0.50 then
    return jsonb_build_object('error', 'bad_amount', 'amount', v_amount, 'owed', o.owed_usd);
  end if;
  insert into public.pay_abroad_payouts (order_id, loan_id, user_id, amount, to_wallet)
  values (o.id, o.loan_id, o.user_id, v_amount, v_dest);
  return jsonb_build_object('ok', true, 'amount', v_amount, 'destination', v_dest);
end $$;

-- What the sender needs to know about one order's payout. The state names are the sender's own.
create or replace function public.pay_abroad_payout_state(p_order uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'state', case p.state when 'pending' then 'top_up_pending' when 'claimed' then 'claimed' when 'sent' then 'sent' else 'released' end,
    'amount', p.amount, 'destination', p.to_wallet, 'tx_hash', p.tx_hash,
    'needs_person', p.needs_person_at is not null, 'needs_person_note', p.needs_person_note,
    'reserve_wallet', nullif(lower(public.pay_abroad_float_setting('pay_abroad_float_wallet')), ''),
    'tracking_id', l.tracking_id, 'vault', false, 'borrower_user_id', p.user_id,
    'attempt', (select to_jsonb(a) from public.pay_abroad_payout_attempts a
                 where a.order_id = p.order_id and a.outcome in ('prepared', 'broadcast', 'confirmed')))
    from public.pay_abroad_payouts p
    left join public.loans l on l.id = p.loan_id
   where p.order_id = p_order;
$$;

-- The claim: one transaction under a lock re-checks everything and makes the order's ONE live attempt.
create or replace function public.pay_abroad_payout_claim(
  p_order uuid, p_allowance_micros bigint, p_balance_micros bigint, p_spender text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p public.pay_abroad_payouts;
  o public.pay_abroad_orders;
  v_loan public.loans;
  v_float text := lower(public.pay_abroad_float_setting('pay_abroad_float_wallet'));
  v_spender text := lower(public.pay_abroad_float_setting('fee_discount_spender_wallet'));
  v_max numeric := public.pay_abroad_float_number('pay_abroad_float_max', 100);
  v_cap numeric := public.pay_abroad_float_number('pay_abroad_float_daily_cap', 250);
  v_dest text;
  v_error text;
  v_first boolean;
  v_attempt public.pay_abroad_payout_attempts;
  v_no integer;
begin
  perform pg_advisory_xact_lock(hashtext('pay_abroad_float'));
  select x.* into p from public.pay_abroad_payouts x where x.order_id = p_order for update;
  if not found then return jsonb_build_object('error', 'no_payout'); end if;
  if p.state <> 'pending' then return jsonb_build_object('error', 'not_pending', 'state', p.state); end if;
  if p.needs_person_at is not null then return jsonb_build_object('error', 'needs_person'); end if;
  if exists (select 1 from public.pay_abroad_payout_attempts a
              where a.order_id = p_order and a.outcome in ('prepared', 'broadcast', 'confirmed')) then
    return jsonb_build_object('error', 'in_flight');
  end if;
  select x.* into o from public.pay_abroad_orders x where x.id = p_order;
  select l.* into v_loan from public.loans l where l.id = p.loan_id;
  v_dest := lower(coalesce(v_loan.borrower_wallet, ''));

  -- The wallet on the loan changed since the payout was made: a person decides where the money goes.
  if v_dest <> p.to_wallet then
    update public.pay_abroad_payouts
       set needs_person_at = now(), needs_person_note = 'the wallet on the loan changed (was ' || p.to_wallet || ', now ' || v_dest || ')',
           last_error = 'destination_changed', updated_at = now()
     where id = p.id;
    return jsonb_build_object('error', 'destination_changed', 'alert', true, 'amount', p.amount, 'destination', p.to_wallet);
  end if;

  v_error := case
    when lower(public.pay_abroad_float_setting('pay_abroad_float')) = 'off' then 'off'
    when o.id is null or o.status not in ('arrived', 'done') then 'not_arrived'
    when v_float !~ '^0x[0-9a-f]{40}$' then 'no_reserve'
    when v_spender !~ '^0x[0-9a-f]{40}$' or lower(coalesce(p_spender, '')) <> v_spender then 'spender_mismatch'
    when v_dest = v_float or v_dest = v_spender then 'bad_destination'
    when p.amount > v_max then 'over_max'
    when public.pay_abroad_float_used_today() + p.amount > v_cap then 'daily_cap'
    when coalesce(p_allowance_micros, 0) < round(p.amount * 1000000) then 'allowance_low'
    when coalesce(p_balance_micros, 0) < round(p.amount * 1000000) then 'balance_low'
    else null end;

  if v_error is not null then
    v_first := p.alerted_at is null;
    update public.pay_abroad_payouts set last_error = v_error, alerted_at = coalesce(alerted_at, now()), updated_at = now() where id = p.id;
    return jsonb_build_object('error', v_error, 'alert', v_first, 'amount', p.amount, 'destination', v_dest);
  end if;

  select coalesce(max(a.attempt_no), 0) + 1 into v_no from public.pay_abroad_payout_attempts a where a.order_id = p_order;
  insert into public.pay_abroad_payout_attempts (payout_id, order_id, loan_id, attempt_no, amount, from_wallet, to_wallet, spender)
  values (p.id, p_order, p.loan_id, v_no, p.amount, v_float, v_dest, v_spender)
  returning * into v_attempt;
  update public.pay_abroad_payouts set state = 'claimed', updated_at = now() where id = p.id;
  return jsonb_build_object('claim', jsonb_build_object(
    'attempt_id', v_attempt.id, 'attempt_no', v_no, 'from', v_float, 'to', v_dest,
    'amount_micros', round(p.amount * 1000000)::bigint, 'vault', false, 'tracking_id', v_loan.tracking_id));
end $$;

-- The hash is saved BEFORE the transaction is broadcast, and spent so it can never also count as a repayment.
create or replace function public.pay_abroad_payout_signed(p_attempt uuid, p_tx_hash text, p_nonce bigint, p_raw_tx text, p_block bigint default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_attempt public.pay_abroad_payout_attempts;
begin
  if p_tx_hash !~* '^0x[0-9a-f]{64}$' then return false; end if;
  perform pg_advisory_xact_lock(hashtext('pay_abroad_float'));
  select a.* into v_attempt from public.pay_abroad_payout_attempts a where a.id = p_attempt for update;
  if not found or v_attempt.outcome <> 'prepared' or v_attempt.tx_hash is not null then return false; end if;
  insert into public.used_payment_hashes (hash, loan_id) values (lower(p_tx_hash), v_attempt.loan_id) on conflict (hash) do nothing;
  if not found then return false; end if;
  update public.pay_abroad_payout_attempts
     set tx_hash = lower(p_tx_hash), nonce = p_nonce, raw_tx = p_raw_tx, signed_at = now(), signed_block = p_block,
         outcome = 'broadcast', updated_at = now()
   where id = p_attempt;
  return true;
exception when unique_violation then
  return false; -- the hash is on file for another attempt
end $$;

-- How an attempt ended. The same rules as public.fee_discount_attempt_result: compare-and-set, and "reverted" or
-- "dead with a hash" (both open the door to a second transfer) only with the proof that no money moved.
create or replace function public.pay_abroad_payout_result(
  p_attempt uuid, p_outcome text, p_detail text default null,
  p_expect_outcome text default null, p_expect_tx_hash text default null, p_proof jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_attempt public.pay_abroad_payout_attempts;
begin
  if p_outcome not in ('confirmed', 'reverted', 'dead') then return jsonb_build_object('error', 'bad_outcome'); end if;
  perform pg_advisory_xact_lock(hashtext('pay_abroad_float'));
  select a.* into v_attempt from public.pay_abroad_payout_attempts a where a.id = p_attempt for update;
  if not found then return jsonb_build_object('error', 'not_found'); end if;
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

  update public.pay_abroad_payout_attempts set outcome = p_outcome, detail = p_detail, proof = p_proof, updated_at = now() where id = p_attempt;

  if p_outcome = 'confirmed' then
    update public.pay_abroad_payouts
       set state = 'sent', tx_hash = v_attempt.tx_hash, settled_at = now(), last_error = null,
           needs_person_at = null, needs_person_note = null, updated_at = now()
     where id = v_attempt.payout_id;
    insert into public.used_payment_hashes (hash, loan_id) values (v_attempt.tx_hash, v_attempt.loan_id) on conflict (hash) do nothing;
  else
    update public.pay_abroad_payouts
       set state = 'pending', last_error = coalesce(p_detail, p_outcome), updated_at = now()
     where id = v_attempt.payout_id and state = 'claimed';
  end if;
  return jsonb_build_object('ok', true);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
  return jsonb_build_object('error', 'proof_required');
end $$;

-- Is this transfer on file as ANOTHER order's payout? (Never true for this order's own attempts.)
create or replace function public.pay_abroad_payout_explained(p_hash text, p_order uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pay_abroad_payout_attempts a where a.tx_hash = lower(p_hash) and a.order_id <> p_order);
$$;

-- "Needs a person": the sender stops; only the owner's "I paid it by hand" (or a later confirmed receipt) clears it.
create or replace function public.pay_abroad_payout_needs_person(p_order uuid, p_note text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare p public.pay_abroad_payouts;
begin
  select x.* into p from public.pay_abroad_payouts x where x.order_id = p_order for update;
  if not found or p.state not in ('pending', 'claimed') then return false; end if;
  update public.pay_abroad_payouts
     set needs_person_note = left(p_note, 500), needs_person_at = coalesce(needs_person_at, now()), updated_at = now()
   where id = p.id;
  return p.needs_person_at is null; -- first time: tell the team
end $$;

-- The team is told once an order that its payout is waiting. True = you are the one to tell them.
create or replace function public.pay_abroad_payout_mark_alerted(p_order uuid, p_error text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.pay_abroad_payouts set alerted_at = now(), last_error = coalesce(p_error, last_error), updated_at = now()
   where order_id = p_order and alerted_at is null;
  if found then return true; end if;
  update public.pay_abroad_payouts set last_error = coalesce(p_error, last_error), updated_at = now() where order_id = p_order;
  return false;
end $$;

-- The retry job's list: payouts that are not finished and not waiting for a person.
create or replace function public.pay_abroad_payouts_waiting()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select p.order_id from public.pay_abroad_payouts p
   where p.state in ('pending', 'claimed') and p.needs_person_at is null and p.created_at > now() - interval '3 days'
   order by p.created_at
   limit 20;
$$;

-- ── the owner ──────────────────────────────────────────────────────────────────────────────────────────
-- Owner only: which wallet is the float. '' = none (the team pays by hand).
create or replace function public.pay_abroad_float_set_wallet(p_wallet text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_wallet text := lower(btrim(coalesce(p_wallet, '')));
begin
  if not exists (select 1 from public.admin_users a where a.user_id = auth.uid() and a.active and a.role = 'owner') then
    raise exception 'Only the owner can set the float wallet' using errcode = '42501';
  end if;
  if v_wallet <> '' and v_wallet !~ '^0x[0-9a-f]{40}$' then return jsonb_build_object('error', 'bad_address'); end if;
  insert into public.telegram_bot_settings (key, value, updated_at) values ('pay_abroad_float_wallet', v_wallet, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return jsonb_build_object('ok', true, 'wallet', v_wallet);
end $$;

-- Owner only: "I paid it by hand". For a payout that needs a person, or that the owner would rather send himself.
-- With a tx hash = the borrower's USDC went out in that transaction (the hash is spent). A note is required. Any
-- attempt still open is closed without being sent again, so the float never pays this order after that.
create or replace function public.pay_abroad_payout_by_hand(p_order uuid, p_note text, p_tx_hash text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p public.pay_abroad_payouts;
  v_hash text := nullif(lower(btrim(coalesce(p_tx_hash, ''))), '');
begin
  if not exists (select 1 from public.admin_users a where a.user_id = auth.uid() and a.active and a.role = 'owner') then
    raise exception 'Only the owner can close a payout by hand' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_note, ''))) < 3 then return jsonb_build_object('error', 'note_required'); end if;
  if v_hash is not null and v_hash !~ '^0x[0-9a-f]{64}$' then return jsonb_build_object('error', 'bad_hash'); end if;
  perform pg_advisory_xact_lock(hashtext('pay_abroad_float'));
  select x.* into p from public.pay_abroad_payouts x where x.order_id = p_order for update;
  if not found then return jsonb_build_object('error', 'no_payout'); end if;
  if p.state in ('sent', 'by_hand') then return jsonb_build_object('error', 'settled', 'state', p.state); end if;
  if v_hash is not null then
    insert into public.used_payment_hashes (hash, loan_id) values (v_hash, p.loan_id) on conflict (hash) do nothing;
  end if;
  update public.pay_abroad_payout_attempts
     set outcome = 'dead', detail = 'closed by hand: ' || left(btrim(p_note), 300), updated_at = now()
   where order_id = p_order and outcome in ('prepared', 'broadcast');
  update public.pay_abroad_payouts
     set state = 'by_hand', tx_hash = coalesce(v_hash, tx_hash), settled_at = now(), updated_at = now(),
         needs_person_note = left(btrim(p_note), 500)
   where id = p.id;
  return jsonb_build_object('ok', true);
end $$;

-- Read for Admin → Repay from abroad: the float's settings and the payouts of the last two weeks. The on-chain
-- numbers (balance, approved amount) are read by the edge function and by the browser itself.
create or replace function public.pay_abroad_float_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'on', lower(public.pay_abroad_float_setting('pay_abroad_float')) <> 'off',
    'wallet', nullif(lower(public.pay_abroad_float_setting('pay_abroad_float_wallet')), ''),
    'spender', nullif(lower(public.pay_abroad_float_setting('fee_discount_spender_wallet')), ''),
    'max', public.pay_abroad_float_number('pay_abroad_float_max', 100),
    'daily_cap', public.pay_abroad_float_number('pay_abroad_float_daily_cap', 250),
    'used_today', public.pay_abroad_float_used_today(),
    'owner', exists (select 1 from public.admin_users a where a.user_id = auth.uid() and a.active and a.role = 'owner'),
    'payouts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'order_id', p.order_id, 'user_id', p.user_id, 'amount', p.amount, 'state', p.state, 'tx_hash', p.tx_hash,
               'last_error', p.last_error, 'needs_person', p.needs_person_at is not null, 'needs_person_note', p.needs_person_note,
               'created_at', p.created_at, 'settled_at', p.settled_at) order by p.created_at desc)
        from public.pay_abroad_payouts p where p.created_at > now() - interval '14 days'), '[]'::jsonb));
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.pay_abroad_float_setting(text)', 'public.pay_abroad_float_number(text, numeric)', 'public.pay_abroad_float_used_today()',
    'public.pay_abroad_payout_begin(uuid)', 'public.pay_abroad_payout_state(uuid)',
    'public.pay_abroad_payout_claim(uuid, bigint, bigint, text)', 'public.pay_abroad_payout_signed(uuid, text, bigint, text, bigint)',
    'public.pay_abroad_payout_result(uuid, text, text, text, text, jsonb)', 'public.pay_abroad_payout_explained(text, uuid)',
    'public.pay_abroad_payout_needs_person(uuid, text)', 'public.pay_abroad_payout_mark_alerted(uuid, text)',
    'public.pay_abroad_payouts_waiting()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
revoke all on function public.pay_abroad_float_set_wallet(text) from public, anon;
grant execute on function public.pay_abroad_float_set_wallet(text) to authenticated;
revoke all on function public.pay_abroad_payout_by_hand(uuid, text, text) from public, anon;
grant execute on function public.pay_abroad_payout_by_hand(uuid, text, text) to authenticated;
revoke all on function public.pay_abroad_float_overview() from public, anon;
grant execute on function public.pay_abroad_float_overview() to authenticated, service_role;

insert into public.team_post_rules (position, pattern, level, label, urgent, active, area, note)
select 144, '^(💸 Paid from the float · |⚠️ Float payout waiting · |🧑‍🔧 Float payout needs a person · |🪙 The float is low)', 'act',
       'float payout', true, true, 'money_in',
       'payAbroadFloat.ts. The borrower''s USDC went out of the float by itself, or could not: read which'
 where not exists (select 1 from public.team_post_rules t where t.pattern like '^(💸 Paid from the float%');

-- ── the 5-minute job ───────────────────────────────────────────────────────────────────────────────────
-- Finishes payouts that are open (a transfer not confirmed yet, a float that was empty). It never begins one, and it
-- does nothing at all while no payout is open, which is nearly always.
create or replace function private.pay_abroad_float_tick()
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.pay_abroad_payouts p
                  where p.state in ('pending', 'claimed') and p.needs_person_at is null and p.created_at > now() - interval '3 days') then
    return;
  end if;
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL') || '/functions/v1/stableyard-deposit-address',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
      'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
      'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN')),
    body := jsonb_build_object('payAbroadTick', 'float'),
    timeout_milliseconds := 90000);
end;
$$;
revoke all on function private.pay_abroad_float_tick() from public, anon, authenticated;

do $cron$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.schedule('pay-abroad-float-retry', '4-59/5 * * * *', 'select private.pay_abroad_float_tick()');
    insert into private.cron_tasks (jobname, every_min, offset_min, utc_hours, expected_schedule, priority)
    values ('pay-abroad-float-retry', 5, 4, null, '4-59/5 * * * *', 30)
    on conflict (jobname) do nothing;
    perform private.cron_fold('pay-abroad-float-retry');
  end if;
end
$cron$;
