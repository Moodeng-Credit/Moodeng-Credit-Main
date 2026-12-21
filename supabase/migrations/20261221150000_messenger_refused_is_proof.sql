-- A refused Messenger is proof of the same person (support case 2026-12-14). Someone signs up with a phone number
-- and connects Messenger, later taps "Continue with Facebook" and lands in a second, empty account. Connecting
-- Messenger there is refused (one Messenger = one account, 20261202200000), and the refusal said "sign in to it
-- instead" with a link straight back into the empty account: a loop. The card that gets people out ("You already
-- have a Moodeng account", 20261201110000) never showed, because since that rule the second account can never
-- verify the same Messenger, so "same Messenger" could not be proven any more.
--
-- But the refusal IS the proof: a code made on the second account arrived from the Messenger verified on the first.
--   * messenger_taken_record(user, owner): sendpulse-messenger-verify saves the refusal (duplicate_account_events,
--     kind 'messenger_refused') and gets back how the other account signs in, for the reply. That reply goes to
--     the Messenger verified on the other account, so the last 4 digits only reach their owner.
--   * dup_proven_via / dup_others: a saved refusal counts as 'same Messenger' while the other account still has
--     its Messenger connected. Everything else about the card is unchanged (who sees it, "This isn't me",
--     switch duplicate_account_help, never for rejected / blocked accounts).
-- Nothing is moved, merged, signed out or deleted.
-- Rollback: delete from public.duplicate_account_events where kind = 'messenger_refused'.

alter table public.duplicate_account_events drop constraint if exists duplicate_account_events_kind_check;
alter table public.duplicate_account_events
  add constraint duplicate_account_events_kind_check check (kind in ('shown', 'not_me', 'merged', 'messenger_refused'));

-- Same as 20261202010000 plus the refusal in 'same Messenger'.
create or replace function app_private.dup_proven_via(p_me uuid, p_other uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select array_remove(array[
    case when (m.messenger_psid is not null and m.messenger_verified_at is not null
               and o.messenger_verified_at is not null and o.messenger_psid = m.messenger_psid)
           or exists (select 1 from public.duplicate_account_events e
                       where e.kind = 'messenger_refused'
                         and ((e.user_id = p_me and e.other_user_id = p_other and o.messenger_verified_at is not null)
                           or (e.user_id = p_other and e.other_user_id = p_me and m.messenger_verified_at is not null)))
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

-- Same as 20261202010000, with refused pairs among the candidates too.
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
     where e.kind in ('merged', 'messenger_refused') and p_user in (e.user_id, e.other_user_id)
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

-- Save a refusal; returns {method, phone_last4} of the account that holds the Messenger (method null for a guest
-- account, which can't be signed in to again).
create or replace function public.messenger_taken_record(p_user uuid, p_other uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  m record;
begin
  if p_user is null or p_other is null or p_user = p_other then
    return jsonb_build_object('method', null, 'phone_last4', null);
  end if;
  insert into public.duplicate_account_events (user_id, other_user_id, kind, via)
  values (p_user, p_other, 'messenger_refused', array['same Messenger'])
  on conflict (user_id, other_user_id, kind) do nothing;
  if exists (select 1 from public.users u where u.id = p_other and u.email ~* '^guest_[^@]+@moodeng\.app$') then
    return jsonb_build_object('method', null, 'phone_last4', null);
  end if;
  select * into m from app_private.dup_method(p_other) limit 1;
  return jsonb_build_object('method', m.method, 'phone_last4', m.phone_last4);
end;
$$;

revoke all on function app_private.dup_proven_via(uuid, uuid) from public;
revoke all on function app_private.dup_others(uuid, boolean) from public;
revoke all on function public.messenger_taken_record(uuid, uuid) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.messenger_taken_record(uuid, uuid) from anon';
    execute 'revoke all on function app_private.dup_proven_via(uuid, uuid) from anon';
    execute 'revoke all on function app_private.dup_others(uuid, boolean) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function public.messenger_taken_record(uuid, uuid) from authenticated';
    execute 'revoke all on function app_private.dup_proven_via(uuid, uuid) from authenticated';
    execute 'revoke all on function app_private.dup_others(uuid, boolean) from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.messenger_taken_record(uuid, uuid) to service_role';
  end if;
end $$;
