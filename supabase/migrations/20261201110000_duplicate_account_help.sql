-- Two accounts, one person (support case 2026-11-30): a borrower made one account in Messenger's browser and
-- another with their phone number. The $15 sat on the phone account; they kept opening the other one and the
-- team had to explain by hand. This lets the app say it for us:
--
--   * at sign-up / registration: "You already have a Moodeng account" (the one with your phone number ••1234 /
--     the one with Facebook) + "Sign in to that account" + a quiet "This isn't me" (team alert, carry on);
--   * on the dashboard and /withdraw: "Your $15 is on your other account" when this account has nothing to
--     cash out and the other one does.
--
-- MATCHING. Candidates come from the existing public.linked_accounts (same device / home internet / WhatsApp /
-- Facebook / wallet / ID check), plus one cross-check it doesn't do: a verified WhatsApp number that is another
-- account's confirmed sign-in phone (and the other way round). A candidate only counts when the link is on an
-- identifier BOTH accounts proved — never a typed number:
--     same Messenger      both sent their code to the bot (messenger_verified_at) and got the same psid
--     same WhatsApp       both verified the same WhatsApp number: the number the code CAME FROM
--                         (contact_verification_codes.sender_wa_id), never users.whatsapp_number, which a
--                         borrower's own row update could change after verifying
--     same phone number   that verified WhatsApp number = the other account's confirmed SMS sign-in phone
--     same ID             the ID check matched (kyc_identity_matches same_person / same_document)
-- Device, home internet, wallet, payout address and a typed Facebook link never show anything to a borrower.
--
-- Never pointed to: a guest account (guest_… placeholder email, not confirmed yet): it can't be signed in to
-- outside Facebook's browser.
--
-- WHO SEES IT. Only the "lesser" account of a pair, never both (so nobody is sent back and forth): money waiting
-- beats approved / ever funded, which beats being older. Never when the other account is rejected, ghosted,
-- blocked, banned, blacklisted or blocked for good (those stay with linked auto-reject), a lender, or one the
-- person said "This isn't me" about. Never when the caller is rejected / blocked themselves.
--
-- WHAT A BORROWER GETS BACK. my_other_account() returns only {has_other, method, phone_last4, amount_usdc}:
-- how the other account signs in (phone / facebook / google / telegram / tiktok / line / email), the last 4 digits
-- of its phone (only for method phone) and the money waiting there. No name, id, username or email.
-- amount_usdc = the other account's open funded loans less what it has cashed out since (public.withdrawals),
-- a database estimate, not an on-chain read.
--
-- Switch: telegram_bot_settings.duplicate_account_help = off (default, also when missing) | test (is_test callers
-- only) | on. Off = every call returns has_other false, nothing recorded, nothing posted.
-- Rate limit: app_private.flood_guard_take (my_other_account 10/min 100/day; not-me 3/min 10/day).
-- Team: the first time the sign-up card shows, and on "This isn't me", one line to the admin chat
-- (kyc-cross-check {"dup_account": event id}); /admin/user/:id lists "Other account" via admin_other_accounts().
-- Safe to apply twice. Rollback: drop the public.* and app_private.dup_* functions below, then
-- drop table public.duplicate_account_events; delete from telegram_bot_settings where key = 'duplicate_account_help'.

insert into public.telegram_bot_settings (key, value) values ('duplicate_account_help', 'off')
on conflict (key) do nothing;

create table if not exists public.duplicate_account_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.users(id) on delete cascade,
  other_user_id uuid not null references public.users(id) on delete cascade,
  -- shown = the sign-up card was shown (once per pair); not_me = they tapped "This isn't me".
  kind text not null check (kind in ('shown', 'not_me')),
  via text[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (user_id, other_user_id, kind)
);
create index if not exists duplicate_account_events_other_idx on public.duplicate_account_events (other_user_id);
alter table public.duplicate_account_events enable row level security;
revoke all on table public.duplicate_account_events from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.duplicate_account_events from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.duplicate_account_events from authenticated';
  end if;
end $$;

-- A PH number in one shape: digits only, 09XXXXXXXXX / 9XXXXXXXXX → 639XXXXXXXXX. Null when empty.
create or replace function app_private.dup_digits(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when d is null or d = '' then null
    when d ~ '^09[0-9]{9}$' then '63' || substr(d, 2)
    when d ~ '^9[0-9]{9}$' then '63' || d
    else d
  end
  from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) x;
$$;

-- The WhatsApp number this account PROVED: where its last confirmed code came from (digits, 63… form), else null.
create or replace function app_private.dup_wa(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select app_private.dup_digits(c.sender_wa_id)
    from public.contact_verification_codes c
    join public.users u on u.id = c.user_id and u.whatsapp_verified_at is not null
   where c.user_id = p_user and c.channel = 'whatsapp' and c.verified_at is not null
     and app_private.dup_digits(c.sender_wa_id) is not null
   order by c.verified_at desc
   limit 1;
$$;

-- Not a "bad" account and not a lender: one the card may point to (or show on).
create or replace function app_private.dup_ok(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.users u
     where u.id = p_user
       and u.loan_access_status is distinct from 'rejected'
       and u.ghosted_at is null
       and u.blocked_for_good_at is null
       and coalesce(u.account_status, 'active') not in ('blocked', 'banned')
       and coalesce(u.user_role, 'borrower') <> 'lender'
       and not exists (select 1 from public.kyc_blacklist b where b.user_id = u.id)
  );
$$;

-- The identifiers both accounts proved that tie them together (empty = no proven link).
create or replace function app_private.dup_proven_via(p_me uuid, p_other uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select array_remove(array[
    case when m.messenger_psid is not null and m.messenger_verified_at is not null
              and o.messenger_verified_at is not null and o.messenger_psid = m.messenger_psid
         then 'same Messenger' end,
    case when app_private.dup_wa(m.id) is not null and app_private.dup_wa(m.id) = app_private.dup_wa(o.id)
         then 'same WhatsApp' end,
    case when (app_private.dup_wa(m.id) is not null
               and oa.phone_confirmed_at is not null and app_private.dup_digits(oa.phone) = app_private.dup_wa(m.id))
           or (app_private.dup_wa(o.id) is not null
               and ma.phone_confirmed_at is not null and app_private.dup_digits(ma.phone) = app_private.dup_wa(o.id))
         then 'same phone number' end,
    case when exists (select 1 from public.kyc_identity_matches k
                       where k.kind in ('same_person', 'same_document')
                         and ((k.user_a = p_me and k.user_b = p_other) or (k.user_a = p_other and k.user_b = p_me)))
         then 'same ID' end
  ], null)
  from public.users m
  join public.users o on o.id = p_other
  left join auth.users ma on ma.id = m.id
  left join auth.users oa on oa.id = o.id
  where m.id = p_me and p_me <> p_other;
$$;

-- Money waiting on an account: open funded loans less cash-outs recorded since the first of them (≥ 0).
create or replace function app_private.dup_amount(p_user uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  with open_loans as (
    select l.loan_amount, l.funded_at from public.loans l
     where l.borrower_user_id = p_user and l.loan_status = 'Lent' and l.funded_at is not null
       and l.repayment_status::text <> 'Paid' and l.refunded_at is null
  )
  select greatest(0, round(
           coalesce((select sum(loan_amount) from open_loans), 0)
         - coalesce((select sum(w.amount) from public.withdrawals w
                      where w.borrower_user_id = p_user
                        and w.created_at >= (select min(funded_at) from open_loans)), 0), 2));
$$;

-- How an account signs in, and the last 4 digits of its phone (phone only).
create or replace function app_private.dup_method(p_user uuid)
returns table (method text, phone_last4 text)
language sql
stable
security definer
set search_path = ''
as $$
  select x.m, case when x.m = 'phone' then right(app_private.dup_digits(x.phone), 4) end
  from (
    select au.phone,
      case
        when au.phone_confirmed_at is not null and app_private.dup_digits(au.phone) is not null then 'phone'
        when exists (select 1 from auth.identities i where i.user_id = p_user and i.provider = 'facebook') then 'facebook'
        when exists (select 1 from auth.identities i where i.user_id = p_user and i.provider = 'google') then 'google'
        when u.email ~* '^telegram_' then 'telegram'
        when u.email ~* '^tiktok_' then 'tiktok'
        when u.email ~* '^line_' then 'line'
        else 'email'
      end as m
    from public.users u left join auth.users au on au.id = u.id
    where u.id = p_user
  ) x;
$$;

-- Every account tied to p_user by a proven identifier, best first, with the rank pieces. p_strict = drop the
-- ones the card must never point to (bad / lender / "not me" / a test account for a real caller).
create or replace function app_private.dup_others(p_user uuid, p_strict boolean default true)
returns table (other uuid, via text[], amount numeric, main boolean, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select u.*, au.phone as auth_phone, au.phone_confirmed_at from public.users u left join auth.users au on au.id = u.id where u.id = p_user
  ),
  cand as (
    -- the existing matcher
    select (j ->> 'user_id')::uuid as id from jsonb_array_elements(coalesce(public.linked_accounts(p_user), '[]'::jsonb)) j
    union
    -- verified WhatsApp = the other account's confirmed sign-in phone, and the other way round
    select au.id from me, auth.users au
     where app_private.dup_wa(me.id) is not null and au.phone_confirmed_at is not null
       and app_private.dup_digits(au.phone) = app_private.dup_wa(me.id)
    union
    select c.user_id from me, public.contact_verification_codes c
     where me.phone_confirmed_at is not null and c.channel = 'whatsapp' and c.verified_at is not null
       and app_private.dup_digits(c.sender_wa_id) = app_private.dup_digits(me.auth_phone)
    union
    select c.user_id from me, public.contact_verification_codes c
     where app_private.dup_wa(me.id) is not null and c.channel = 'whatsapp' and c.verified_at is not null
       and app_private.dup_digits(c.sender_wa_id) = app_private.dup_wa(me.id)
    union
    -- test accounts: linked_accounts leaves them out, so a test caller also checks the others directly
    select u.id from me, public.users u
     where coalesce(me.is_test, false) and coalesce(u.is_test, false)
       and ((me.messenger_psid is not null and u.messenger_psid = me.messenger_psid)
         or (app_private.dup_wa(me.id) is not null and app_private.dup_wa(u.id) = app_private.dup_wa(me.id)))
  ),
  linked as (
    select c.id, app_private.dup_proven_via(p_user, c.id) as via
      from cand c where c.id is not null and c.id <> p_user
  )
  select o.id, l.via, app_private.dup_amount(o.id),
         (o.loan_access_status = 'approved' or exists (select 1 from public.loans x where x.borrower_user_id = o.id and x.funded_at is not null)),
         o.created_at
    from linked l
    join public.users o on o.id = l.id
    cross join me
   where cardinality(l.via) > 0
     and (not p_strict or (
           app_private.dup_ok(o.id)
       and o.email !~* '^guest_[^@]+@moodeng\.app$'
       and (coalesce(me.is_test, false) or not coalesce(o.is_test, false))
       and not exists (select 1 from public.duplicate_account_events e
                        where e.user_id = p_user and e.other_user_id = o.id and e.kind = 'not_me')))
   order by (app_private.dup_amount(o.id) > 0) desc,
            (o.loan_access_status = 'approved' or exists (select 1 from public.loans x where x.borrower_user_id = o.id and x.funded_at is not null)) desc,
            o.created_at, o.id;
$$;

-- The account the card points to for p_user in this context, or nothing. 'signup': p_user has never been
-- approved or funded. 'cashout': the other account has money waiting and p_user has none.
create or replace function app_private.dup_target(p_user uuid, p_context text)
returns table (other uuid, via text[], amount numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me public.users%rowtype;
  v_my_amount numeric;
  v_my_main boolean;
  r record;
begin
  select * into v_me from public.users where id = p_user;
  if not found or not app_private.dup_ok(p_user) then
    return;
  end if;
  v_my_amount := app_private.dup_amount(p_user);
  v_my_main := v_me.loan_access_status = 'approved'
    or exists (select 1 from public.loans x where x.borrower_user_id = p_user and x.funded_at is not null);
  if p_context = 'signup' and v_my_main then
    return;
  end if;
  if p_context = 'cashout' and v_my_amount > 0 then
    return;
  end if;
  select * into r from app_private.dup_others(p_user, true) limit 1;
  if r.other is null then
    return;
  end if;
  if p_context = 'cashout' and coalesce(r.amount, 0) <= 0 then
    return;
  end if;
  -- Only the lesser account of the pair sees it: money > approved / funded > older (then the smaller id).
  if not (
       array[(r.amount > 0)::int, r.main::int] > array[(v_my_amount > 0)::int, v_my_main::int]
    or (array[(r.amount > 0)::int, r.main::int] = array[(v_my_amount > 0)::int, v_my_main::int]
        and (r.created_at, r.other) < (v_me.created_at, v_me.id))
  ) then
    return;
  end if;
  other := r.other;
  via := r.via;
  amount := coalesce(r.amount, 0);
  return next;
end;
$$;

-- Switch: on for everyone, test for is_test callers only, otherwise off.
create or replace function app_private.dup_enabled(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case coalesce((select lower(btrim(value)) from public.telegram_bot_settings where key = 'duplicate_account_help'), 'off')
           when 'on' then true
           when 'test' then coalesce((select is_test from public.users where id = p_user), false)
           else false
         end;
$$;

-- THE borrower RPC. p_context: 'signup' (the sign-up / registration card) | 'cashout' (dashboard, /withdraw).
create or replace function public.my_other_account(p_context text default 'cashout')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_none jsonb := jsonb_build_object('has_other', false, 'method', null, 'phone_last4', null, 'amount_usdc', 0);
  t record;
  m record;
  v_event bigint;
begin
  if v_uid is null or p_context not in ('signup', 'cashout') then
    return v_none;
  end if;
  if not app_private.dup_enabled(v_uid) then
    return v_none;
  end if;
  if not app_private.flood_guard_take(v_uid, 'my_other_account', 10, 100) then
    return v_none;
  end if;
  select * into t from app_private.dup_target(v_uid, p_context) limit 1;
  if t.other is null then
    return v_none;
  end if;
  select * into m from app_private.dup_method(t.other) limit 1;
  if p_context = 'signup' then
    insert into public.duplicate_account_events (user_id, other_user_id, kind, via)
    values (v_uid, t.other, 'shown', t.via)
    on conflict (user_id, other_user_id, kind) do nothing
    returning id into v_event;
    if v_event is not null then
      perform app_private.pre_screening_call(jsonb_build_object('dup_account', v_event));
    end if;
  end if;
  return jsonb_build_object(
    'has_other', true,
    'method', m.method,
    'phone_last4', m.phone_last4,
    'amount_usdc', coalesce(t.amount, 0)
  );
end;
$$;

-- "This isn't me": the team hears once, and this pair never shows the card again. Returns {ok}.
create or replace function public.duplicate_account_not_me()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  t record;
  v_event bigint;
begin
  if v_uid is null or not app_private.dup_enabled(v_uid) then
    return jsonb_build_object('ok', false);
  end if;
  if not app_private.flood_guard_take(v_uid, 'duplicate_account_not_me', 3, 10) then
    return jsonb_build_object('ok', false);
  end if;
  -- The account the card is showing them (sign-up card first, else the cash-out card).
  select * into t from app_private.dup_target(v_uid, 'signup') limit 1;
  if t.other is null then
    select * into t from app_private.dup_target(v_uid, 'cashout') limit 1;
  end if;
  if t.other is null then
    return jsonb_build_object('ok', true);
  end if;
  insert into public.duplicate_account_events (user_id, other_user_id, kind, via)
  values (v_uid, t.other, 'not_me', t.via)
  on conflict (user_id, other_user_id, kind) do nothing
  returning id into v_event;
  if v_event is not null then
    perform app_private.pre_screening_call(jsonb_build_object('dup_account', v_event));
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- Admin page: every account tied to this one by a proven identifier (bad ones too), and what the person saw.
create or replace function public.admin_other_accounts(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'user_id', o.other,
             'username', u.username,
             'name', coalesce(u.facebook_name, u.display_name),
             'via', o.via,
             'method', (select dm.method from app_private.dup_method(o.other) dm limit 1),
             'amount_usdc', o.amount,
             'status', u.loan_access_status,
             'bad', not app_private.dup_ok(o.other),
             'shown_at', (select e.created_at from public.duplicate_account_events e
                           where e.kind = 'shown' and ((e.user_id = p_user_id and e.other_user_id = o.other) or (e.user_id = o.other and e.other_user_id = p_user_id))
                           order by e.created_at limit 1),
             'not_me_at', (select e.created_at from public.duplicate_account_events e
                            where e.kind = 'not_me' and ((e.user_id = p_user_id and e.other_user_id = o.other) or (e.user_id = o.other and e.other_user_id = p_user_id))
                            order by e.created_at limit 1)
           ) order by o.created_at)
      from app_private.dup_others(p_user_id, false) o
      join public.users u on u.id = o.other), '[]'::jsonb);
end;
$$;

revoke all on function app_private.dup_digits(text) from public;
revoke all on function app_private.dup_wa(uuid) from public;
revoke all on function app_private.dup_ok(uuid) from public;
revoke all on function app_private.dup_proven_via(uuid, uuid) from public;
revoke all on function app_private.dup_amount(uuid) from public;
revoke all on function app_private.dup_method(uuid) from public;
revoke all on function app_private.dup_others(uuid, boolean) from public;
revoke all on function app_private.dup_target(uuid, text) from public;
revoke all on function app_private.dup_enabled(uuid) from public;
revoke all on function public.my_other_account(text) from public;
revoke all on function public.duplicate_account_not_me() from public;
revoke all on function public.admin_other_accounts(uuid) from public;
do $$
declare f text;
begin
  foreach f in array array['app_private.dup_digits(text)', 'app_private.dup_wa(uuid)', 'app_private.dup_ok(uuid)', 'app_private.dup_proven_via(uuid, uuid)',
    'app_private.dup_amount(uuid)', 'app_private.dup_method(uuid)', 'app_private.dup_others(uuid, boolean)',
    'app_private.dup_target(uuid, text)', 'app_private.dup_enabled(uuid)', 'public.my_other_account(text)',
    'public.duplicate_account_not_me()', 'public.admin_other_accounts(uuid)'] loop
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon', f);
    end if;
    if f like 'app_private.%' and exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on function %s from authenticated', f);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.my_other_account(text) to authenticated';
    execute 'grant execute on function public.duplicate_account_not_me() to authenticated';
    execute 'grant execute on function public.admin_other_accounts(uuid) to authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant select on table public.duplicate_account_events to service_role';
  end if;
end $$;
