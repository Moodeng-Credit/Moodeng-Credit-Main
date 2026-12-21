-- Due-soon friends on /affiliate, WITH contact details, for the partners the team switches it on for.
--
-- A partner (owner of a team-made referral code) whose code has share_due_contacts = true sees the people
-- who signed up through that code and have a payment coming due in the next 10 days: name, Facebook,
-- WhatsApp number, what is owed and the due day, so they can remind them before the deadline.
--
--   referral_codes.share_due_contacts          → per-code switch, off by default. Only admins can change
--                                                 referral_codes (RLS "admins manage referral codes").
--   app_private.affiliate_due_soon_for(v_me)   → jsonb array, soonest first
--   public.my_affiliate_due_soon_friends()     → yours (signed in)
--   public.admin_affiliate_due_soon_friends(p_who) → an admin's read-only view of someone's (@username or id)
--
-- This is the one place a partner is shown phone numbers: affiliate_overdue_for (20261202100000) still shows
-- none. A code without the switch returns nothing here, so every other partner's page is unchanged.
--
-- Who counts as "your friend": the same as affiliate_overdue_for (users who redeemed one of your codes, plus
-- team-approved claims against one of your codes), limited to codes with the switch on.
-- Due soon = a Lent, unpaid, not refunded, not test loan whose app deadline (loan_past_due_at: the next part's
-- due time for two-part loans, else the end of the due day) is still ahead and within 10 days. Past-due loans
-- are not here; they stay on the Overdue Friends list.
--
-- Turn on for one code (run by hand, not part of this file):
--   update public.referral_codes set share_due_contacts = true where code = '<CODE>';
-- Rollback: drop the three functions; alter table public.referral_codes drop column share_due_contacts.

alter table public.referral_codes add column if not exists share_due_contacts boolean not null default false;

comment on column public.referral_codes.share_due_contacts is
  'When true, the code''s owner sees friends with a payment due in the next 10 days on /affiliate, with their WhatsApp number and Facebook.';

create or replace function app_private.affiliate_due_soon_for(v_me uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  with my_codes as (
    select rc.id, rc.code
    from public.referral_codes rc
    where v_me is not null and rc.owner_user_id = v_me and rc.share_due_contacts
  ),
  referred as (
    select u.id, c.code, null::text as claimed_name, null::text as claimed_facebook_url
    from public.users u
    join my_codes c on c.id = u.redeemed_referral_code_id
    where u.id <> v_me
    union
    select u.id, c.code, rcl.friend_name, rcl.friend_facebook_url
    from public.referral_claims rcl
    join my_codes c on c.id = rcl.referral_code_id
    join public.users u on u.id = rcl.matched_user_id
    where rcl.status = 'approved' and u.id <> v_me
      and u.redeemed_referral_code_id is distinct from c.id
  ),
  soon as (
    select
      r.id as user_id,
      r.code,
      coalesce(
        r.claimed_name,
        nullif(split_part(trim(fu.display_name), ' ', 1), ''),
        nullif(trim(fu.username), ''),
        'Friend'
      ) as first_name,
      nullif(trim(fu.display_name), '') as full_name,
      nullif(trim(fu.username), '') as username,
      nullif(trim(fu.facebook_name), '') as facebook_name,
      coalesce(
        case when fu.facebook_profile_url ~* '^https?://([a-z0-9-]+\.)?(facebook|fb)\.com/' then fu.facebook_profile_url end,
        case when fu.facebook_contact ~* '^https?://([a-z0-9-]+\.)?(facebook|fb)\.com/' then fu.facebook_contact end,
        case when r.claimed_facebook_url ~* '^https?://([a-z0-9-]+\.)?(facebook|fb)\.com/' then r.claimed_facebook_url end
      ) as facebook_url,
      -- Digits only, so the page can build a wa.me link; anything too short to be a number is dropped.
      case when length(regexp_replace(coalesce(fu.whatsapp_number, ''), '\D', '', 'g')) >= 8
           then regexp_replace(fu.whatsapp_number, '\D', '', 'g') end as whatsapp,
      app_private.loan_past_due_at(l) as past_due_at,
      coalesce(l.due_timezone, 'Asia/Manila') as tz,
      greatest(coalesce(l.total_repayment_amount, 0) - coalesce(l.repaid_amount, 0), 0) as owed
    from referred r
    join public.users fu on fu.id = r.id
    join public.loans l on l.borrower_user_id = r.id
    where l.loan_status = 'Lent'
      and coalesce(l.repayment_status::text, 'Unpaid') <> 'Paid'
      and l.refunded_at is null
      and not coalesce(l.is_test, false)
      and app_private.loan_past_due_at(l) > now()
      and app_private.loan_past_due_at(l) <= now() + interval '10 days'
  ),
  per_friend as (
    -- One row per friend: their soonest deadline sets the day; owed adds up their loans due in the window.
    select
      user_id,
      min(code) as code,
      min(first_name) as first_name,
      min(full_name) as full_name,
      min(username) as username,
      min(facebook_name) as facebook_name,
      min(facebook_url) as facebook_url,
      min(whatsapp) as whatsapp,
      min(past_due_at) as past_due_at,
      min(tz) as tz,
      round(sum(owed)::numeric, 2) as owed,
      count(*) as loans
    from soon
    group by user_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'first_name', first_name,
      'full_name', full_name,
      'username', username,
      'facebook_name', facebook_name,
      'facebook_url', facebook_url,
      'whatsapp', whatsapp,
      'code', code,
      -- The last day they can pay on time, in the loan's own timezone.
      'due_date', ((past_due_at - interval '1 second') at time zone tz)::date,
      -- 0 = due today, 1 = tomorrow, ...
      'days_left', greatest(0, ((past_due_at - interval '1 second') at time zone tz)::date - (now() at time zone tz)::date),
      'owed', owed,
      'loans', loans
    ) order by past_due_at asc, owed desc), '[]'::jsonb)
  from per_friend;
$$;

revoke all on function app_private.affiliate_due_soon_for(uuid) from public, anon, authenticated;

create or replace function public.my_affiliate_due_soon_friends()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
begin
  if auth.uid() is null then
    return '[]'::jsonb;
  end if;
  return app_private.affiliate_due_soon_for(auth.uid());
end;
$$;

revoke all on function public.my_affiliate_due_soon_friends() from public, anon;
grant execute on function public.my_affiliate_due_soon_friends() to authenticated;

create or replace function public.admin_affiliate_due_soon_friends(p_who text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_who text := lower(trim(both from ltrim(trim(coalesce(p_who, '')), '@')));
  v_id uuid;
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  if v_who ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select id into v_id from public.users where id = v_who::uuid;
  else
    select id into v_id from public.users where lower(username) = v_who order by created_at limit 1;
  end if;
  if v_id is null then
    raise exception 'No user found for %', p_who using errcode = 'P0002';
  end if;
  return app_private.affiliate_due_soon_for(v_id);
end;
$$;

revoke all on function public.admin_affiliate_due_soon_friends(text) from public, anon;
grant execute on function public.admin_affiliate_due_soon_friends(text) to authenticated;
