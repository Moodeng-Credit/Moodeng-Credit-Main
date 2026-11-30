-- "Money in and out" (team request, 2026-12-01): borrowers saw only LOAN history, never the movement of their money,
-- so a borrower who sent USDC on the wrong network saw nothing showing it left. The History page gets a second view
-- that lists every USDC (Base) transfer of the borrower's Moodeng account (users.wallet_address, incl. Openfort
-- Instant Wallets). The transfers themselves are read in the browser from chain (Alchemy, the app's public Base key);
-- this file only answers "is it on for me?" and hands the browser what we KNOW about the other side of a transfer, so
-- a row can say "Loan from a lender" / "Loan payment" / "Cash-out to GCash" / "Sent to PDAX" instead of an address.
--
-- Switch telegram_bot_settings 'money_history' = off (default) | test | on (+ money_history_test_user_ids, comma
-- separated users.id). Off = the History page is exactly today's (the page asks, gets {on:false}, shows nothing new).
--
-- public.money_history_context(p_user uuid default null) → jsonb
--   Signed-in borrower, p_user null (or their own id): {on:false} when the switch is off for them, else
--     {on:true, address, known:[…]}.
--   Admin (app_private.is_moodeng_admin) with p_user = someone else: the same for that person, whatever the switch
--     (the admin user page's "Money in and out" section). Anyone else asking about another person: {on:false}.
--   known[] items: {k, h?, a?, x?}
--     k = 'loan'     h = the loan's funding transfer (loans.hash[1])              → money in: "Loan from a lender"
--         'repay'    h = a repayment transfer (loans.hash[2..])                   → money out: "Loan payment"
--         'lender'   a = the lender's address (loans.lender_wallet)               → in: loan, out: loan payment
--         'vault'    a = the vault the loan came from (loans.vault_address)       → in: loan, out: loan payment
--         'interest' h = interest given back to the borrower (loans.interest_return_hash)
--         'cashout'  h = withdrawals.tx_hash, a = withdrawals.destination_address, x = withdrawals.exchange
--         'deposit'  h = stableyard_deposits.settlement_tx_hash (status 'settled')  → money in: "Money you added"
--   Only this person's own rows; at most 300 of each kind, newest first. Hashes / addresses lower-cased.
--
-- Read-only, SECURITY DEFINER, search_path ''. Safe to run twice.
-- ROLLBACK: drop function public.money_history_context(uuid); drop function app_private.money_history_on(uuid);
--           delete from public.telegram_bot_settings where key in ('money_history', 'money_history_test_user_ids');
-- Tests: supabase/tests/money_history.test.sql.

insert into public.telegram_bot_settings (key, value) values ('money_history', 'off'), ('money_history_test_user_ids', '')
on conflict (key) do nothing;

create or replace function app_private.money_history_on(p_user uuid)
returns boolean language plpgsql stable security definer set search_path to '' as $function$
declare
  v text := lower(btrim(coalesce((select s.value from public.telegram_bot_settings s where s.key = 'money_history'), '')));
  v_ids text;
begin
  if p_user is null then
    return false;
  end if;
  if v = 'on' then
    return true;
  end if;
  if v = 'test' then
    v_ids := lower(regexp_replace(coalesce((select s.value from public.telegram_bot_settings s where s.key = 'money_history_test_user_ids'), ''), '\s', '', 'g'));
    return lower(p_user::text) = any (string_to_array(v_ids, ','));
  end if;
  return false;
exception when others then
  return false;
end;
$function$;

revoke all on function app_private.money_history_on(uuid) from public, anon, authenticated;

create or replace function public.money_history_context(p_user uuid default null)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_me uuid := auth.uid();
  v_user uuid := coalesce(p_user, auth.uid());
  v_address text;
  v_known jsonb;
begin
  if v_me is null or v_user is null then
    return jsonb_build_object('on', false);
  end if;
  if v_user = v_me then
    if not app_private.money_history_on(v_me) then
      return jsonb_build_object('on', false);
    end if;
  elsif not coalesce(app_private.is_moodeng_admin(), false) then
    return jsonb_build_object('on', false);
  end if;

  select nullif(lower(btrim(u.wallet_address)), '') into v_address from public.users u where u.id = v_user;

  with my_loans as (
    select l.hash, l.lender_wallet, l.vault_address, l.interest_return_hash
      from public.loans l
     where l.borrower_user_id = v_user
     order by l.created_at desc nulls last
     limit 300
  ), items as (
    select jsonb_build_object('k', 'loan', 'h', lower(l.hash[1])) as j
      from my_loans l where coalesce(array_length(l.hash, 1), 0) >= 1 and nullif(btrim(l.hash[1]), '') is not null
    union all
    select jsonb_build_object('k', 'repay', 'h', lower(t.h))
      from my_loans l, unnest(l.hash[2:]) as t(h) where nullif(btrim(t.h), '') is not null
    union all
    select distinct jsonb_build_object('k', 'lender', 'a', lower(btrim(l.lender_wallet)))
      from my_loans l where nullif(btrim(l.lender_wallet), '') is not null
    union all
    select distinct jsonb_build_object('k', 'vault', 'a', lower(btrim(l.vault_address)))
      from my_loans l where nullif(btrim(l.vault_address), '') is not null
    union all
    select jsonb_build_object('k', 'interest', 'h', lower(btrim(l.interest_return_hash)))
      from my_loans l where nullif(btrim(l.interest_return_hash), '') is not null
    union all
    select j from (
      select jsonb_build_object('k', 'cashout', 'h', lower(btrim(w.tx_hash)), 'a', lower(btrim(w.destination_address)), 'x', w.exchange) as j
        from public.withdrawals w
       where w.borrower_user_id = v_user
       order by w.created_at desc nulls last
       limit 300
    ) w
    union all
    select j from (
      select jsonb_build_object('k', 'deposit', 'h', lower(btrim(d.settlement_tx_hash))) as j
        from public.stableyard_deposits d
       where d.user_id = v_user and d.status = 'settled' and nullif(btrim(d.settlement_tx_hash), '') is not null
       order by d.created_at desc
       limit 300
    ) d
  )
  select coalesce(jsonb_agg(items.j), '[]'::jsonb) into v_known from items;

  return jsonb_build_object('on', true, 'address', v_address, 'known', v_known);
end;
$function$;

revoke all on function public.money_history_context(uuid) from public, anon;
grant execute on function public.money_history_context(uuid) to authenticated;
