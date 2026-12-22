-- Repay in pesos through the follow-up helper (George 2026-12-22: "she takes the money into her bank account, then
-- she can click Repay ... it shows them their address, and she just sends the money to their address for them.
-- And a bank button ... her bank account or GCash information to repay ... you still have to wait 24 hours to confirm").
-- NOT MERGED: George talks to her first. Switch peso_repay is off until then.
--
-- THE FLOW
--   1. Borrower, Repay screen: "Pay with GCash or bank" shows her approved GCash / bank details and the amount in pesos
--      (what they owe × peso_repay_rate, rounded up to the peso). They send it from their own app, then tap
--      "I've sent it" → a row in app_private.peso_repays (status sent). The screen says: up to 24 hours to confirm.
--   2. Helper, /follow-up: "Pesos in" lists those rows. She checks her GCash / bank and taps "Got it" (received) or
--      "Not there" (not_received).
--   3. She buys USDC and sends it to the borrower's loan wallet. "Repay for them" on the card shows that wallet and
--      what is owed. She saves the transfer's hash → usdc_sent.
--   4. The loan is paid the normal way, from that wallet: auto-pay pays it when it is set up for the loan, otherwise
--      the borrower taps Repay. NOTHING HERE MARKS A LOAN PAID OR CHANGES ITS DUE DAY OR LATE STATUS.
--
-- SWITCH  telegram_bot_settings.peso_repay: off (default, also when missing) | test | on
--   test = only test users see the borrower option, only admins see the helper part. on = everyone.
--   peso_repay_rate: pesos per $1 the borrower pays (her rate, fees included). Missing or not a number = off.
--
-- PAUSE  Set her payee row active = false: no new payments, and she can still finish the ones she has. The switch off or a
--   newer text also stops new payments and "Repay for them"; open payments stay on her page until they are done.
--
-- PAYEE DETAILS (app_private.peso_repay_payees) are added by hand after George has checked them with her, and only
-- the newest approved, active row is shown. Never edit a row in place: add a new one and set the old one inactive,
-- so what borrowers were shown is kept.
--   insert into app_private.peso_repay_payees (helper_user_id, method, provider, account_name, account_number, approved_by)
--   values ('<helper user id>', 'gcash', 'GCash', '<name on the account>', '<number>', '<admin user id>');
--
-- THE ADD-ON SHE SIGNS (app_private.peso_repay_terms). Her work contract does not allow handling
-- borrowers' money, so this needs its own signed text. It is separate on
-- purpose: a new version of the work contract would lock her lists until she signs, this one doesn't. While no
-- text is added she sees nothing. Once it is added, /follow-up shows her a card, the picture of how it works and
-- the text to sign. She can leave it: her work and pay stay the same. NOBODY'S GCASH IS SHOWN TO A BORROWER, AND NO
-- HELPER GETS THE PESO PART, UNTIL THAT PERSON HAS SIGNED THE NEWEST TEXT.
--   The text is not in the repository. Same marks as the contract (#, ##, -), and {{username}} {{rate}}.
--   A text with an open "[TO AGREE" in it is refused.
--   insert into app_private.peso_repay_terms (title, body, company_signer) values ('…', '…', '…');
--
-- Needs 20261220030000_followup_board.sql and 20261220150000_followup_contract.sql. Changes no existing function.
-- Rollback: drop function public.peso_repay_options(); drop function public.peso_repay_sent(uuid, numeric, text);
--   drop function public.my_peso_repays(); drop function public.followup_repay_target(text);
--   drop function public.mark_peso_repay(bigint, text, text); drop function app_private.peso_repay_access(uuid);
--   drop function app_private.peso_repay_mode();
--   drop function app_private.peso_repay_rate(); drop table app_private.peso_repay_reveals;
--   drop table app_private.peso_repays; drop table app_private.peso_repay_payees;
--   drop function public.my_peso_offer(); drop function public.sign_peso_offer(integer, text, text, text);
--   drop function app_private.peso_repay_payee_ok(uuid); drop function app_private.peso_repay_signed(uuid); drop function app_private.peso_repay_terms_for(uuid);
--   drop function app_private.peso_repay_terms_body(uuid, integer);
--   drop table app_private.peso_repay_signatures; drop table app_private.peso_repay_terms;
--   delete from public.telegram_bot_settings where key in ('peso_repay', 'peso_repay_rate');

create table if not exists app_private.peso_repay_payees (
  id bigint generated always as identity primary key,
  helper_user_id uuid not null references public.users(id) on delete cascade,
  method text not null check (method in ('gcash', 'bank')),
  -- "GCash", "BDO", "BPI" …
  provider text not null check (char_length(trim(provider)) between 2 and 40),
  account_name text not null check (char_length(trim(account_name)) between 3 and 80),
  account_number text not null check (char_length(trim(account_number)) between 6 and 40),
  approved_by uuid references public.users(id) on delete set null,
  approved_at timestamptz not null default now(),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
revoke all on app_private.peso_repay_payees from public, anon, authenticated;

create table if not exists app_private.peso_repays (
  id bigint generated always as identity primary key,
  loan_id uuid not null references public.loans(id) on delete cascade,
  borrower_user_id uuid not null references public.users(id) on delete cascade,
  payee_id bigint not null references app_private.peso_repay_payees(id),
  amount_php numeric(12, 2) not null check (amount_php > 0),
  -- What they owed and the rate when they said they sent it.
  owed_usd numeric(12, 6) not null,
  rate numeric(10, 4) not null,
  -- The USDC she sends for it: the pesos at that rate, never more than they owed (a part payment sends part).
  usd numeric(12, 2) not null check (usd > 0),
  reference text check (reference is null or char_length(reference) <= 80),
  status text not null default 'sent' check (status in ('sent', 'received', 'not_received', 'usdc_sent')),
  sent_at timestamptz not null default now(),
  checked_by uuid references public.users(id) on delete set null,
  checked_at timestamptz,
  usdc_tx text check (usdc_tx is null or usdc_tx ~ '^0x[0-9a-fA-F]{64}$'),
  usdc_sent_at timestamptz,
  updated_at timestamptz not null default now()
);
-- One open request per loan: a second "I've sent it" waits until the first is checked.
create unique index if not exists peso_repays_one_open on app_private.peso_repays (loan_id) where status in ('sent', 'received');
revoke all on app_private.peso_repays from public, anon, authenticated;

-- Every time a wallet address is shown on /follow-up: who, whose, when.
create table if not exists app_private.peso_repay_reveals (
  id bigint generated always as identity primary key,
  helper_user_id uuid not null,
  borrower_user_id uuid not null,
  at timestamptz not null default now()
);
revoke all on app_private.peso_repay_reveals from public, anon, authenticated;

create or replace function app_private.peso_repay_mode()
returns text
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(
    (select case lower(btrim(replace(value, '"', ''))) when 'on' then 'on' when 'test' then 'test' end
     from public.telegram_bot_settings where key = 'peso_repay'),
    'off')
$$;
revoke all on function app_private.peso_repay_mode() from public, anon, authenticated;

create or replace function app_private.peso_repay_rate()
returns numeric
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select case when btrim(replace(value, '"', '')) ~ '^[0-9]{2,3}(\.[0-9]{1,4})?$'
              then btrim(replace(value, '"', ''))::numeric end
  from public.telegram_bot_settings where key = 'peso_repay_rate'
$$;
revoke all on function app_private.peso_repay_rate() from public, anon, authenticated;

-- The add-on text and who signed it.
create table if not exists app_private.peso_repay_terms (
  version integer generated always as identity primary key,
  title text not null check (char_length(trim(title)) between 3 and 120),
  body text not null check (char_length(body) between 200 and 40000 and body not ilike '%[to agree%'),
  company_signer text not null check (char_length(trim(company_signer)) between 3 and 200),
  published_at timestamptz not null default now()
);
revoke all on app_private.peso_repay_terms from public, anon, authenticated;

create table if not exists app_private.peso_repay_signatures (
  id bigint generated always as identity primary key,
  -- Kept when the account is deleted: the username stays as the record of who signed.
  user_id uuid references public.users(id) on delete set null,
  username text,
  version integer not null references app_private.peso_repay_terms(version),
  signed_name text not null check (char_length(signed_name) between 5 and 80),
  signed_at timestamptz not null default now(),
  -- Exactly what she saw.
  body text not null,
  body_sha256 text not null,
  user_agent text check (user_agent is null or char_length(user_agent) <= 400),
  unique (user_id, version)
);
revoke all on app_private.peso_repay_signatures from public, anon, authenticated;

-- Has this person signed the newest add-on? No text added = nobody has.
create or replace function app_private.peso_repay_signed(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select exists (
    select 1 from app_private.peso_repay_signatures s
    where s.user_id = p_user and s.version = (select max(t.version) from app_private.peso_repay_terms t))
$$;
revoke all on function app_private.peso_repay_signed(uuid) from public, anon, authenticated;

-- The text for one helper. Null when she is not a helper, the version does not exist, or it names a rate and none is set.
create or replace function app_private.peso_repay_terms_body(p_user uuid, p_version integer)
returns text
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_body text;
  v_username text;
  v_rate numeric := app_private.peso_repay_rate();
begin
  if not exists (select 1 from app_private.followup_helpers h where h.user_id = p_user) then
    return null;
  end if;
  select body into v_body from app_private.peso_repay_terms where version = p_version;
  if v_body is null or (v_body like '%{{rate}}%' and v_rate is null) then
    return null;
  end if;
  select nullif(trim(username), '') into v_username from public.users where id = p_user;
  v_body := replace(v_body, '{{username}}', coalesce(v_username, 'your account'));
  return replace(v_body, '{{rate}}', coalesce(round(v_rate, 2)::text, ''));
end;
$$;
revoke all on function app_private.peso_repay_terms_body(uuid, integer) from public, anon, authenticated;

-- Same shape as app_private.followup_contract_for, so the page reads it with the same code.
create or replace function app_private.peso_repay_terms_for(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_t app_private.peso_repay_terms%rowtype;
  v_sig app_private.peso_repay_signatures%rowtype;
  v_body text;
begin
  select * into v_t from app_private.peso_repay_terms order by version desc limit 1;
  if p_user is null or v_t.version is null
     or not exists (select 1 from app_private.followup_helpers h where h.user_id = p_user) then
    return jsonb_build_object('enabled', false);
  end if;
  select * into v_sig from app_private.peso_repay_signatures s where s.user_id = p_user and s.version = v_t.version;
  if v_sig.id is not null then
    return jsonb_build_object(
      'enabled', true, 'signed', true, 'version', v_t.version, 'title', v_t.title, 'body', v_sig.body,
      'signed_name', v_sig.signed_name, 'signed_at', v_sig.signed_at, 'company_signer', v_t.company_signer);
  end if;
  v_body := app_private.peso_repay_terms_body(p_user, v_t.version);
  if v_body is null then
    return jsonb_build_object('enabled', false);
  end if;
  return jsonb_build_object(
    'enabled', true, 'signed', false, 'version', v_t.version, 'title', v_t.title, 'body', v_body,
    'sha256', encode(sha256(convert_to(v_body, 'UTF8')), 'hex'), 'company_signer', v_t.company_signer);
end;
$$;
revoke all on function app_private.peso_repay_terms_for(uuid) from public, anon, authenticated;

-- Helper: the add-on for her page. {enabled: false} until a text is added.
create or replace function public.my_peso_offer()
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select app_private.peso_repay_terms_for(auth.uid())
$$;
revoke all on function public.my_peso_offer() from public, anon;
grant execute on function public.my_peso_offer() to authenticated;

-- She signs. Same rules and errors as sign_followup_contract: 42501 not a helper, or her work contract is not
-- signed yet; P0002 the text changed (read again); 22023 not a full name.
create or replace function public.sign_peso_offer(p_version integer, p_sha256 text, p_name text, p_user_agent text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_me uuid := auth.uid();
  v_name text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_latest integer;
  v_body text;
  v_username text;
  v_contract jsonb;
begin
  if v_me is null or not exists (select 1 from app_private.followup_helpers h where h.user_id = v_me) then
    raise exception 'not a follow-up helper' using errcode = '42501';
  end if;
  v_contract := app_private.followup_contract_for(v_me);
  if (v_contract->>'enabled')::boolean and not (v_contract->>'signed')::boolean then
    raise exception 'sign the work contract first' using errcode = '42501';
  end if;
  select max(version) into v_latest from app_private.peso_repay_terms;
  if v_latest is null or p_version is distinct from v_latest then
    raise exception 'the text changed' using errcode = 'P0002';
  end if;
  if app_private.peso_repay_signed(v_me) then
    return app_private.peso_repay_terms_for(v_me);
  end if;
  v_body := app_private.peso_repay_terms_body(v_me, v_latest);
  if v_body is null or encode(sha256(convert_to(v_body, 'UTF8')), 'hex') is distinct from lower(trim(coalesce(p_sha256, ''))) then
    raise exception 'the text changed' using errcode = 'P0002';
  end if;
  if char_length(v_name) < 5 or char_length(v_name) > 80
     or v_name ~ '[0-9<>@#$%^&*()_+=\[\]{}|\\/:;",?!~`]'
     or v_name ~ '^[.''-]' or v_name ~ '[''-]$'
     or (select count(*) from regexp_split_to_table(v_name, ' ') w
         where char_length(regexp_replace(w, '[.''-]', '', 'g')) >= 2) < 2 then
    raise exception 'type your full name' using errcode = '22023';
  end if;
  select nullif(trim(username), '') into v_username from public.users where id = v_me;
  insert into app_private.peso_repay_signatures (user_id, username, version, signed_name, body, body_sha256, user_agent)
  values (v_me, v_username, v_latest, v_name, v_body, encode(sha256(convert_to(v_body, 'UTF8')), 'hex'),
          nullif(left(trim(coalesce(p_user_agent, '')), 400), ''))
  on conflict (user_id, version) do nothing;
  return app_private.peso_repay_terms_for(v_me);
end;
$$;
revoke all on function public.sign_peso_offer(integer, text, text, text) from public, anon;
grant execute on function public.sign_peso_offer(integer, text, text, text) to authenticated;

-- May this person's details be shown? They signed the newest add-on, or it is an active admin's own account while the
-- switch is on test (so the first real payment can be tried before a helper has signed).
create or replace function app_private.peso_repay_payee_ok(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select app_private.peso_repay_signed(p_user)
      or (app_private.peso_repay_mode() = 'test'
          and exists (select 1 from public.admin_users a where a.user_id = p_user and a.active and a.role in ('owner', 'admin')))
$$;
revoke all on function app_private.peso_repay_payee_ok(uuid) from public, anon, authenticated;

-- Borrower: what the "Pay with GCash or bank" card shows. {enabled:false} when off, no rate or no approved details
-- (plus `open` when they already sent pesos, so they still see where that stands).
--   {enabled, rate, payee: {method, provider, account_name, account_number}, open: [{loan_id, amount_php, status, sent_at}]}
create or replace function public.peso_repay_options()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_me uuid := auth.uid();
  v_mode text := app_private.peso_repay_mode();
  v_rate numeric := app_private.peso_repay_rate();
  v_payee app_private.peso_repay_payees%rowtype;
  v_open jsonb;
  v_off jsonb := jsonb_build_object('enabled', false);
begin
  if v_me is null then
    return v_off;
  end if;
  -- What they already sent stays on their screen, also while new payments are paused.
  select jsonb_agg(jsonb_build_object('loan_id', r.loan_id, 'amount_php', r.amount_php, 'status', r.status, 'sent_at', r.sent_at)
                   order by r.sent_at desc) into v_open
  from app_private.peso_repays r
  where r.borrower_user_id = v_me and (r.status in ('sent', 'received') or r.sent_at > now() - interval '3 days');
  if v_open is not null then
    v_off := v_off || jsonb_build_object('open', v_open);
  end if;
  if v_rate is null or v_mode = 'off'
     or (v_mode = 'test' and not exists (select 1 from public.users u where u.id = v_me and coalesce(u.is_test, false))) then
    return v_off;
  end if;
  select * into v_payee from app_private.peso_repay_payees p
  where p.active and p.approved_by is not null and p.helper_user_id <> v_me and app_private.peso_repay_payee_ok(p.helper_user_id)
  order by p.approved_at desc, p.id desc limit 1;
  if v_payee.id is null then
    return v_off;
  end if;
  return jsonb_build_object(
    'enabled', true,
    'rate', v_rate,
    'payee', jsonb_build_object('method', v_payee.method, 'provider', v_payee.provider,
                                'account_name', v_payee.account_name, 'account_number', v_payee.account_number),
    'open', coalesce(v_open, '[]'::jsonb));
end;
$$;
revoke all on function public.peso_repay_options() from public, anon;
grant execute on function public.peso_repay_options() to authenticated;

-- Borrower: "I've sent it". Their own open loan only; at least ₱1 and never more than double what they owe in pesos
-- (a part payment is fine: the USDC she sends is the pesos at the rate, capped at what they owe). Returns the row id.
create or replace function public.peso_repay_sent(p_loan_id uuid, p_amount_php numeric, p_reference text default null)
returns bigint
language plpgsql
volatile
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_me uuid := auth.uid();
  v_opts jsonb := public.peso_repay_options();
  v_rate numeric;
  v_owed numeric;
  v_payee bigint;
  v_id bigint;
begin
  if not coalesce((v_opts->>'enabled')::boolean, false) then
    raise exception 'not available' using errcode = '42501';
  end if;
  v_rate := (v_opts->>'rate')::numeric;
  select greatest(coalesce(l.total_repayment_amount, 0) - coalesce(l.repaid_amount, 0), 0) into v_owed
  from public.loans l
  where l.id = p_loan_id and l.borrower_user_id = v_me and l.loan_status = 'Lent'
    and coalesce(l.repayment_status::text, 'Unpaid') <> 'Paid' and l.refunded_at is null;
  if v_owed is null or v_owed < 0.01 then
    raise exception 'no open loan' using errcode = 'P0002';
  end if;
  if p_amount_php is null or p_amount_php < 1 or p_amount_php > ceil(v_owed * v_rate) * 2 then
    raise exception 'bad amount' using errcode = '22023';
  end if;
  if exists (select 1 from app_private.peso_repays r where r.loan_id = p_loan_id and r.status in ('sent', 'received')) then
    raise exception 'already waiting' using errcode = '23505';
  end if;
  select p.id into v_payee from app_private.peso_repay_payees p
  where p.active and p.approved_by is not null and p.helper_user_id <> v_me and app_private.peso_repay_payee_ok(p.helper_user_id)
  order by p.approved_at desc, p.id desc limit 1;
  insert into app_private.peso_repays (loan_id, borrower_user_id, payee_id, amount_php, owed_usd, rate, usd, reference)
  values (p_loan_id, v_me, v_payee, round(p_amount_php, 2), v_owed, v_rate,
          greatest(round(least(p_amount_php / v_rate, v_owed), 2), 0.01),
          nullif(left(btrim(coalesce(p_reference, '')), 80), ''))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.peso_repay_sent(uuid, numeric, text) from public, anon;
grant execute on function public.peso_repay_sent(uuid, numeric, text) to authenticated;

-- What one person may do in the helper part:
--   'full'  a helper who signed the add-on (and her work contract, when there is one) while the switch is on; an admin
--           while it is on or test.
--   'open'  peso payments are paused (switch off or test, or a newer text not signed yet) but she still holds or waits
--           for pesos: she keeps those rows and can finish them. No "Repay for them" on other cards. Same for an admin.
--   null    nothing.
create or replace function app_private.peso_repay_access(v_me uuid)
returns text
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_mode text := app_private.peso_repay_mode();
  v_admin boolean := app_private.is_moodeng_admin();
  v_contract jsonb;
begin
  if v_me is null then
    return null;
  end if;
  if not v_admin then
    if not exists (select 1 from app_private.followup_helpers h where h.user_id = v_me) then
      return null;
    end if;
    v_contract := app_private.followup_contract_for(v_me);
    if (v_contract->>'enabled')::boolean and not (v_contract->>'signed')::boolean then
      return null;
    end if;
  end if;
  if (v_admin and v_mode <> 'off') or (v_mode = 'on' and app_private.peso_repay_signed(v_me)) then
    return 'full';
  end if;
  if exists (select 1 from app_private.peso_repays r
             join app_private.peso_repay_payees p on p.id = r.payee_id
             where r.status in ('sent', 'received') and (v_admin or p.helper_user_id = v_me)) then
    return 'open';
  end if;
  return null;
end;
$$;
revoke all on function app_private.peso_repay_access(uuid) from public, anon, authenticated;

-- Helper: "Pesos in". Requests paid to HER details (an admin sees all), open ones plus the last 7 days.
--   {enabled, paused, rows: [{id, key, name, amount_php, owed_usd, rate, reference, status, sent_at, checked_at, usdc_tx}]}
-- key = the same opaque card key as the board, so the page can open "Repay for them" for that person.
create or replace function public.my_peso_repays()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_me uuid := auth.uid();
  v_admin boolean := app_private.is_moodeng_admin();
begin
  if app_private.peso_repay_access(v_me) is null then
    return jsonb_build_object('enabled', false);
  end if;
  return jsonb_build_object('enabled', true, 'paused', app_private.peso_repay_access(v_me) = 'open', 'rows', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', r.id, 'key', md5(r.borrower_user_id::text || 'followup'),
             'name', coalesce(nullif(trim(u.display_name), ''), nullif(trim(u.username), ''), 'Borrower'),
             'amount_php', r.amount_php, 'owed_usd', round(r.owed_usd, 2), 'usd', r.usd, 'rate', r.rate, 'reference', r.reference,
             'status', r.status, 'sent_at', r.sent_at, 'checked_at', r.checked_at, 'usdc_tx', r.usdc_tx)
           order by (r.status in ('sent', 'received')) desc, r.sent_at)
    from app_private.peso_repays r
    join app_private.peso_repay_payees p on p.id = r.payee_id
    join public.users u on u.id = r.borrower_user_id
    where (v_admin or p.helper_user_id = v_me)
      and (r.status in ('sent', 'received') or r.updated_at > now() - interval '7 days')), '[]'::jsonb));
end;
$$;
revoke all on function public.my_peso_repays() from public, anon;
grant execute on function public.my_peso_repays() to authenticated;

-- Helper: "Repay for them" on a card. Only for someone on her lists now, or waiting on pesos they sent her. Logs every call.
--   {wallet, owed, total_left, auto_pay}  auto_pay = auto-pay is on and set up for this loan, so USDC sent to the wallet
--   should be paid in by itself; otherwise the borrower has to tap Repay (and could cash it out instead).
create or replace function public.followup_repay_target(p_key text)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_me uuid := auth.uid();
  v_user uuid;
  v_owed numeric;
  v_left numeric;
  v_loan public.loans%rowtype;
begin
  if app_private.peso_repay_access(v_me) is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select o.user_id, round(sum(o.owed) filter (where o.is_overdue or o.is_soon), 2), round(sum(o.total_left), 2)
    into v_user, v_owed, v_left
  from app_private.followup_open_loans(v_me) o
  where app_private.peso_repay_access(v_me) = 'full' and (o.is_overdue or o.is_soon or o.is_new) and md5(o.user_id::text || 'followup') = p_key
  group by o.user_id
  limit 1;
  -- Not on her lists (due later), but waiting on pesos they sent to her: she still has to send their USDC.
  if v_user is null then
    select r.borrower_user_id into v_user
    from app_private.peso_repays r
    join app_private.peso_repay_payees p on p.id = r.payee_id
    where r.status in ('sent', 'received') and md5(r.borrower_user_id::text || 'followup') = p_key
      and (app_private.is_moodeng_admin() or p.helper_user_id = v_me)
    limit 1;
    select round(sum(greatest(coalesce(l.total_repayment_amount, 0) - coalesce(l.repaid_amount, 0), 0)), 2) into v_left
    from public.loans l
    where l.borrower_user_id = v_user and l.loan_status = 'Lent' and coalesce(l.repayment_status::text, 'Unpaid') <> 'Paid'
      and l.refunded_at is null;
  end if;
  if v_user is null then
    raise exception 'not on your lists' using errcode = 'P0002';
  end if;
  -- Their oldest open loan: its wallet is where the money must land.
  select l.* into v_loan from public.loans l
  where l.borrower_user_id = v_user and l.loan_status = 'Lent' and coalesce(l.repayment_status::text, 'Unpaid') <> 'Paid'
    and l.refunded_at is null and l.borrower_wallet is not null
  order by app_private.loan_past_due_at(l), l.funded_at
  limit 1;
  if v_loan.id is null then
    raise exception 'no wallet' using errcode = 'P0002';
  end if;
  insert into app_private.peso_repay_reveals (helper_user_id, borrower_user_id) values (v_me, v_user);
  return jsonb_build_object(
    'wallet', v_loan.borrower_wallet,
    'owed', coalesce(v_owed, v_left),
    'total_left', v_left,
    'auto_pay', coalesce((select lower(btrim(replace(s.value, '"', ''))) = 'on' from public.telegram_bot_settings s
                          where s.key = 'auto_repay'), false)
                and exists (
      select 1 from public.auto_repay_grants g
      where g.loan_id = v_loan.id and g.status = 'active' and g.valid_until > now() + interval '1 day'));
end;
$$;
revoke all on function public.followup_repay_target(text) from public, anon;
grant execute on function public.followup_repay_target(text) to authenticated;

-- Helper: move a request on. sent → received | not_received; received → usdc_sent (with the transfer hash).
-- not_received can be undone to received (the money came late). Never touches the loan.
create or replace function public.mark_peso_repay(p_id bigint, p_status text, p_tx text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_me uuid := auth.uid();
  v_row app_private.peso_repays%rowtype;
begin
  if app_private.peso_repay_access(v_me) is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select r.* into v_row from app_private.peso_repays r
  join app_private.peso_repay_payees p on p.id = r.payee_id
  where r.id = p_id and (app_private.is_moodeng_admin() or p.helper_user_id = v_me)
  for update of r;
  if v_row.id is null then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  if not ((v_row.status in ('sent', 'not_received') and p_status = 'received')
          or (v_row.status = 'sent' and p_status = 'not_received')
          or (v_row.status = 'received' and p_status = 'usdc_sent')) then
    raise exception 'cannot go from % to %', v_row.status, p_status using errcode = '22023';
  end if;
  if p_status = 'usdc_sent' and (p_tx is null or btrim(p_tx) !~ '^0x[0-9a-fA-F]{64}$') then
    raise exception 'bad tx' using errcode = '22023';
  end if;
  if p_status = 'received' and v_row.status = 'not_received'
     and exists (select 1 from app_private.peso_repays r where r.loan_id = v_row.loan_id and r.id <> v_row.id and r.status in ('sent', 'received')) then
    raise exception 'already waiting' using errcode = '23505';
  end if;
  update app_private.peso_repays
     set status = p_status,
         checked_by = case when p_status in ('received', 'not_received') then v_me else checked_by end,
         checked_at = case when p_status in ('received', 'not_received') then now() else checked_at end,
         usdc_tx = case when p_status = 'usdc_sent' then lower(btrim(p_tx)) else usdc_tx end,
         usdc_sent_at = case when p_status = 'usdc_sent' then now() else usdc_sent_at end,
         updated_at = now()
   where id = p_id;
  return jsonb_build_object('id', p_id, 'status', p_status);
end;
$$;
revoke all on function public.mark_peso_repay(bigint, text, text) from public, anon;
grant execute on function public.mark_peso_repay(bigint, text, text) to authenticated;
