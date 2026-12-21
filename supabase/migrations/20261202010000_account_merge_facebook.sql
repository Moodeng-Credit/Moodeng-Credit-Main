-- Move Facebook to the account that matters (support cases 2026-11-30 and 2026-12-01). A borrower is approved on
-- the account they made with their phone number, then taps "Continue with Facebook" somewhere else and Supabase
-- makes a second, empty account. "Request my loan" from Messenger then opens the empty one and bounces them home.
--
-- THE FLOW (lib/accountMerge, components/AccountMergeGate):
--   1. Signed in to the EMPTY Facebook account: "Already have a Moodeng account?" (account_merge_offer).
--      [Sign in to my other account] → account_merge_start() hands this browser a one-time ticket (kept in
--      localStorage only, never in a URL), the app signs out and opens that account's sign-in.
--   2. Signed in to the APPROVED account (phone code etc.): "Use Facebook for this account?" (account_merge_check).
--      [Connect Facebook] → account_merge_finish(ticket) frees the Facebook sign-in from the empty account, then
--      the app runs Supabase's own linkIdentity trip (the same one the "Connect Facebook" card uses, proven on
--      phone accounts 2026-11-28) so Facebook is attached to the approved account by Supabase itself. Next time
--      "Continue with Facebook" opens the approved account.
--
-- PROOF. Nothing here guesses: the person had a live session on BOTH accounts in the same browser (the ticket is
-- issued to the Facebook session, redeemed by the other one within 30 minutes, once). On top of that the two
-- accounts must already be tied together: same phone/device or the same home internet (≤3 accounts that day,
-- as linked_accounts), or any identifier both proved (app_private.dup_others). A ticket planted in another
-- browser can't be redeemed by an account that isn't tied to it, and the confirm card names the Facebook.
--
-- WHAT IS MOVED. Only the empty account's Facebook sign-in is freed (its auth.identities row deleted, its
-- sessions revoked) — the approved account's email, phone and wallet are untouched (Openfort keys wallets on
-- the account, see deleted-account notes). The empty account itself stays (never deleted): it keeps its email,
-- and the existing "You already have an account" card now points it at the approved one ('moved Facebook').
-- If the empty account had the Messenger link and the approved one has none, the Messenger link moves too.
--
-- NEVER for: an account that was approved, has any loan (as borrower or lender) or any cash-out; a target that
-- is rejected / ghosted / blocked / blacklisted / a lender (dup_ok), has never been approved or funded, or
-- already has a Facebook sign-in; test accounts mixed with real ones; a pair the person said "not me" about.
--
-- Switch: telegram_bot_settings.account_merge = off | test (default: is_test empty accounts only) | on.
-- Team: one line to the admin chat (kyc-cross-check {"dup_account": event id}, kind 'merged') + admin_audit_logs.
-- Rate limits: offer 10/min 100/day, start 5/min 20/day, check/finish 10/min 30/day (app_private.flood_guard_take).
-- Rollback: update telegram_bot_settings set value = 'off' where key = 'account_merge' (every RPC answers "no").

insert into public.telegram_bot_settings (key, value) values ('account_merge', 'test')
on conflict (key) do nothing;

alter table public.duplicate_account_events drop constraint if exists duplicate_account_events_kind_check;
alter table public.duplicate_account_events
  add constraint duplicate_account_events_kind_check check (kind in ('shown', 'not_me', 'merged'));

create table if not exists public.account_merge_tickets (
  id bigint generated always as identity primary key,
  from_user uuid not null references public.users(id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 minutes',
  used_at timestamptz,
  into_user uuid references public.users(id) on delete set null
);
create index if not exists account_merge_tickets_from_idx on public.account_merge_tickets (from_user);
alter table public.account_merge_tickets enable row level security;
revoke all on table public.account_merge_tickets from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.account_merge_tickets from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.account_merge_tickets from authenticated';
  end if;
end $$;

-- A merged pair counts as proven for the existing "You already have an account" card (so the empty account,
-- if they ever land in it again, points at the approved one). Same as 20261201110000 plus 'moved Facebook'.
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
         then 'same ID' end,
    case when exists (select 1 from public.duplicate_account_events e
                       where e.kind = 'merged'
                         and ((e.user_id = p_me and e.other_user_id = p_other) or (e.user_id = p_other and e.other_user_id = p_me)))
         then 'moved Facebook' end
  ], null)
  from public.users m
  join public.users o on o.id = p_other
  left join auth.users ma on ma.id = m.id
  left join auth.users oa on oa.id = o.id
  where m.id = p_me and p_me <> p_other;
$$;

-- dup_others only finds merged pairs through its candidates; add them so 'moved Facebook' is reachable.
-- (Same body as 20261201110000 plus the merged-pair candidates.)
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
    select (j ->> 'user_id')::uuid as id from jsonb_array_elements(coalesce(public.linked_accounts(p_user), '[]'::jsonb)) j
    union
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
    select u.id from me, public.users u
     where coalesce(me.is_test, false) and coalesce(u.is_test, false)
       and ((me.messenger_psid is not null and u.messenger_psid = me.messenger_psid)
         or (app_private.dup_wa(me.id) is not null and app_private.dup_wa(u.id) = app_private.dup_wa(me.id)))
    union
    select case when e.user_id = p_user then e.other_user_id else e.user_id end
      from public.duplicate_account_events e
     where e.kind = 'merged' and p_user in (e.user_id, e.other_user_id)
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

-- Switch, judged on the EMPTY account: on = everyone, test = is_test empty accounts only, otherwise off.
create or replace function app_private.merge_enabled(p_from uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case coalesce((select lower(btrim(value)) from public.telegram_bot_settings where key = 'account_merge'), 'off')
           when 'on' then true
           when 'test' then coalesce((select is_test from public.users where id = p_from), false)
           else false
         end;
$$;

-- The empty Facebook account whose Facebook may move: has a Facebook sign-in, never approved, never a loan
-- (either side), never a cash-out, not blocked / ghosted / blocked for good.
create or replace function app_private.merge_from_ok(p_from uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.users u
     where u.id = p_from
       and u.loan_access_status is distinct from 'approved'
       and u.ghosted_at is null
       and u.blocked_for_good_at is null
       and coalesce(u.account_status, 'active') not in ('blocked', 'banned')
       and exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'facebook')
       and not exists (select 1 from public.loans l where l.borrower_user_id = u.id or l.lender_user_id = u.id)
       and not exists (select 1 from public.withdrawals w where w.borrower_user_id = u.id)
  );
$$;

-- Accounts the empty one may hand its Facebook to, with how they're tied and whether that tie is proven
-- (proven ties may show the phone's last 4 digits; device / home internet ties never do).
create or replace function app_private.merge_candidates(p_from uuid)
returns table (other uuid, via text[], proven boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select * from public.users where id = p_from),
  ties as (
    select d2.user_id as id, 'same phone/device'::text as via, false as proven
      from public.auth_device_log d1
      join public.auth_device_log d2 on d2.device_hash = d1.device_hash and d2.user_id <> d1.user_id
     where d1.user_id = p_from
    union all
    select i2.user_id, 'same home internet', false
      from public.auth_ip_log i1
      join public.auth_ip_log i2 on i2.ip_hash = i1.ip_hash and i2.seen_on = i1.seen_on and i2.user_id <> i1.user_id
     where i1.user_id = p_from
       and not coalesce(i1.is_hosting, false)
       and (select count(distinct x.user_id) from public.auth_ip_log x where x.ip_hash = i1.ip_hash and x.seen_on = i1.seen_on) <= 3
    union all
    select o.other, v, true from app_private.dup_others(p_from, false) o, unnest(o.via) v
  ),
  grouped as (
    select id, array_agg(distinct via order by via) as via, bool_or(proven) as proven
      from ties where id is not null and id <> p_from group by id
  )
  select g.id, g.via, g.proven
    from grouped g
    join public.users k on k.id = g.id
    cross join me
   where app_private.dup_ok(k.id)
     and (k.loan_access_status = 'approved'
          or exists (select 1 from public.loans x where x.borrower_user_id = k.id and x.funded_at is not null))
     and not exists (select 1 from auth.identities i where i.user_id = k.id and i.provider = 'facebook')
     and coalesce(k.is_test, false) = coalesce(me.is_test, false)
     and k.email !~* '^guest_[^@]+@moodeng\.app$'
     and not exists (select 1 from public.duplicate_account_events e
                      where e.user_id = p_from and e.other_user_id = k.id and e.kind = 'not_me')
   order by g.proven desc, k.created_at, k.id;
$$;

-- Card 1 (signed in to the empty Facebook account): {offer, method, phone_last4}. The method / last 4 only when
-- there is exactly one candidate; last 4 only when that tie is proven.
create or replace function public.account_merge_offer()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_none jsonb := jsonb_build_object('offer', false, 'method', null, 'phone_last4', null);
  v_count int;
  c record;
  m record;
begin
  if v_uid is null or not app_private.merge_enabled(v_uid) or not app_private.merge_from_ok(v_uid) then
    return v_none;
  end if;
  if not app_private.flood_guard_take(v_uid, 'account_merge_offer', 10, 100) then
    return v_none;
  end if;
  select count(*) into v_count from app_private.merge_candidates(v_uid);
  if v_count = 0 then
    return v_none;
  end if;
  if v_count > 1 then
    return jsonb_build_object('offer', true, 'method', null, 'phone_last4', null);
  end if;
  select * into c from app_private.merge_candidates(v_uid) limit 1;
  select * into m from app_private.dup_method(c.other) limit 1;
  return jsonb_build_object(
    'offer', true,
    'method', m.method,
    'phone_last4', case when c.proven then m.phone_last4 end
  );
end;
$$;

-- "No, this is my only account": never offer these pairs again (also hides the sign-up card for them).
create or replace function public.account_merge_decline()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not app_private.merge_enabled(v_uid) then
    return jsonb_build_object('ok', false);
  end if;
  if not app_private.flood_guard_take(v_uid, 'account_merge_decline', 3, 10) then
    return jsonb_build_object('ok', false);
  end if;
  insert into public.duplicate_account_events (user_id, other_user_id, kind, via)
  select v_uid, c.other, 'not_me', c.via from app_private.merge_candidates(v_uid) c
  on conflict (user_id, other_user_id, kind) do nothing;
  return jsonb_build_object('ok', true);
end;
$$;

-- [Sign in to my other account]: a one-time ticket for this browser (30 minutes). Returns {ok, ticket}.
create or replace function public.account_merge_start()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text;
begin
  if v_uid is null or not app_private.merge_enabled(v_uid) or not app_private.merge_from_ok(v_uid) then
    return jsonb_build_object('ok', false);
  end if;
  if not app_private.flood_guard_take(v_uid, 'account_merge_start', 5, 20) then
    return jsonb_build_object('ok', false);
  end if;
  if not exists (select 1 from app_private.merge_candidates(v_uid)) then
    return jsonb_build_object('ok', false);
  end if;
  v_token := encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.account_merge_tickets (from_user, token_hash)
  values (v_uid, encode(extensions.digest(v_token, 'sha256'), 'hex'));
  return jsonb_build_object('ok', true, 'ticket', v_token);
end;
$$;

-- The ticket's empty account if the CALLER may take its Facebook now, else null. Shared by check + finish.
create or replace function app_private.merge_ticket_from(p_ticket text, p_into uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select t.from_user
    from public.account_merge_tickets t
   where t.token_hash = encode(extensions.digest(coalesce(p_ticket, ''), 'sha256'), 'hex')
     and t.used_at is null
     and t.expires_at > now()
     and t.from_user <> p_into
     and app_private.merge_enabled(t.from_user)
     and app_private.merge_from_ok(t.from_user)
     and exists (select 1 from app_private.merge_candidates(t.from_user) c where c.other = p_into)
   limit 1;
$$;

-- Card 2 (signed in to the approved account): {ok, facebook_name} — the Facebook that would move. Changes nothing.
create or replace function public.account_merge_check(p_ticket text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_from uuid;
  v_name text;
begin
  if v_uid is null or p_ticket is null or length(p_ticket) <> 48 then
    return jsonb_build_object('ok', false);
  end if;
  if not app_private.flood_guard_take(v_uid, 'account_merge_check', 10, 30) then
    return jsonb_build_object('ok', false);
  end if;
  v_from := app_private.merge_ticket_from(p_ticket, v_uid);
  if v_from is null then
    return jsonb_build_object('ok', false);
  end if;
  select coalesce(i.identity_data ->> 'full_name', i.identity_data ->> 'name') into v_name
    from auth.identities i where i.user_id = v_from and i.provider = 'facebook'
   order by i.created_at limit 1;
  return jsonb_build_object('ok', true, 'facebook_name', v_name);
end;
$$;

-- [Connect Facebook]: frees the Facebook sign-in from the empty account so linkIdentity can attach it here.
-- Returns {ok}. One transaction; the ticket is spent even if the person then cancels the Facebook trip
-- (Supabase's own email matching would re-attach Facebook to the empty account on a later Facebook sign-in).
create or replace function public.account_merge_finish(p_ticket text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_from uuid;
  v_via text[];
  v_identities jsonb;
  v_sessions int;
  v_moved_messenger boolean := false;
  v_from_psid text;
  v_from_psid_at timestamptz;
  v_event bigint;
begin
  if v_uid is null or p_ticket is null or length(p_ticket) <> 48 then
    return jsonb_build_object('ok', false);
  end if;
  if not app_private.flood_guard_take(v_uid, 'account_merge_finish', 10, 30) then
    return jsonb_build_object('ok', false);
  end if;
  v_from := app_private.merge_ticket_from(p_ticket, v_uid);
  if v_from is null then
    return jsonb_build_object('ok', false);
  end if;
  -- Spend the ticket first (a second tap / tab can't run this twice).
  update public.account_merge_tickets
     set used_at = now(), into_user = v_uid
   where token_hash = encode(extensions.digest(p_ticket, 'sha256'), 'hex') and used_at is null;
  if not found then
    return jsonb_build_object('ok', false);
  end if;
  select c.via into v_via from app_private.merge_candidates(v_from) c where c.other = v_uid limit 1;

  -- 1. Free the Facebook sign-in.
  with gone as (
    delete from auth.identities where user_id = v_from and provider = 'facebook'
    returning id, provider_id, identity_data ->> 'email' as email
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'provider_id', provider_id, 'email', email)), '[]'::jsonb)
    into v_identities from gone;
  update auth.users
     set raw_app_meta_data = jsonb_set(
           case when raw_app_meta_data ->> 'provider' = 'facebook'
                then jsonb_set(raw_app_meta_data, '{provider}', to_jsonb(case when email is not null then 'email' else 'phone' end))
                else raw_app_meta_data end,
           '{providers}',
           coalesce((select jsonb_agg(p) from jsonb_array_elements_text(coalesce(raw_app_meta_data -> 'providers', '[]'::jsonb)) p
                      where p <> 'facebook'), '[]'::jsonb)),
         updated_at = now()
   where id = v_from;
  -- 2. Sign the empty account out everywhere.
  with s as (delete from auth.sessions where user_id = v_from returning 1)
  select count(*) into v_sessions from s;
  -- 3. Messenger link: only when the approved account has none.
  select messenger_psid, messenger_verified_at into v_from_psid, v_from_psid_at from public.users where id = v_from;
  if v_from_psid is not null and not exists (select 1 from public.users where id = v_uid and messenger_psid is not null) then
    update public.users set messenger_psid = null, messenger_verified_at = null where id = v_from;
    update public.users set messenger_psid = v_from_psid, messenger_verified_at = v_from_psid_at where id = v_uid;
    update public.messenger_contacts set user_id = v_uid where user_id = v_from;
    v_moved_messenger := true;
  end if;
  -- 4. Record + tell the team.
  insert into public.duplicate_account_events (user_id, other_user_id, kind, via)
  values (v_from, v_uid, 'merged', coalesce(v_via, '{}'))
  on conflict (user_id, other_user_id, kind) do nothing
  returning id into v_event;
  insert into public.admin_audit_logs (actor_user_id, action, target_table, target_user_id, metadata)
  values (v_uid, 'account_merge_facebook_freed', 'users', v_uid, jsonb_build_object(
    'by', 'borrower (account_merge_finish)',
    'empty_account', v_from,
    'via', coalesce(v_via, '{}'),
    'freed_identities', v_identities,
    'revoked_sessions', v_sessions,
    'moved_messenger', v_moved_messenger));
  if v_event is not null then
    perform app_private.pre_screening_call(jsonb_build_object('dup_account', v_event));
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function app_private.dup_proven_via(uuid, uuid) from public;
revoke all on function app_private.dup_others(uuid, boolean) from public;
revoke all on function app_private.merge_enabled(uuid) from public;
revoke all on function app_private.merge_from_ok(uuid) from public;
revoke all on function app_private.merge_candidates(uuid) from public;
revoke all on function app_private.merge_ticket_from(text, uuid) from public;
revoke all on function public.account_merge_offer() from public;
revoke all on function public.account_merge_decline() from public;
revoke all on function public.account_merge_start() from public;
revoke all on function public.account_merge_check(text) from public;
revoke all on function public.account_merge_finish(text) from public;
do $$
declare f text;
begin
  foreach f in array array['app_private.dup_proven_via(uuid, uuid)', 'app_private.dup_others(uuid, boolean)',
    'app_private.merge_enabled(uuid)', 'app_private.merge_from_ok(uuid)', 'app_private.merge_candidates(uuid)',
    'app_private.merge_ticket_from(text, uuid)', 'public.account_merge_offer()', 'public.account_merge_decline()',
    'public.account_merge_start()', 'public.account_merge_check(text)', 'public.account_merge_finish(text)'] loop
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon', f);
    end if;
    if f like 'app_private.%' and exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on function %s from authenticated', f);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.account_merge_offer() to authenticated';
    execute 'grant execute on function public.account_merge_decline() to authenticated';
    execute 'grant execute on function public.account_merge_start() to authenticated';
    execute 'grant execute on function public.account_merge_check(text) to authenticated';
    execute 'grant execute on function public.account_merge_finish(text) to authenticated';
  end if;
end $$;
