-- Overdue Friends on /affiliate: add the WhatsApp number, for the partners the team switched contacts on for.
--
-- 20261211120000 gave codes with referral_codes.share_due_contacts = true a "due in the next 10 days" list with
-- WhatsApp numbers. A partner who helps collect needs the same for friends who are already late, so the overdue
-- list (app_private.affiliate_overdue_for, 20261202100000) now returns 'whatsapp' too.
--
-- Only for friends on a code with the switch on; every other partner still gets null there (no phone numbers).
-- Nothing else in the function changes: same friends, same overdue rule, same order. The two public wrappers
-- (my_affiliate_overdue_friends, admin_affiliate_overdue_friends) are untouched.
-- Rollback: re-run the function from 20261202100000_affiliate_overdue_friends.sql.

create or replace function app_private.affiliate_overdue_for(v_me uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  with my_codes as (
    select rc.id, rc.code, rc.share_due_contacts as share
    from public.referral_codes rc where v_me is not null and rc.owner_user_id = v_me
  ),
  referred as (
    select u.id, c.code, c.share, null::text as claimed_name, null::text as claimed_facebook_url
    from public.users u
    join my_codes c on c.id = u.redeemed_referral_code_id
    where u.id <> v_me
    union
    select u.id, c.code, c.share, rcl.friend_name, rcl.friend_facebook_url
    from public.referral_claims rcl
    join my_codes c on c.id = rcl.referral_code_id
    join public.users u on u.id = rcl.matched_user_id
    where rcl.status = 'approved' and u.id <> v_me
      and u.redeemed_referral_code_id is distinct from c.id
  ),
  late as (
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
      -- Only for codes the team switched on (share_due_contacts): digits only, for a wa.me link.
      case when r.share and length(regexp_replace(coalesce(fu.whatsapp_number, ''), '\D', '', 'g')) >= 8
           then regexp_replace(fu.whatsapp_number, '\D', '', 'g') end as whatsapp,
      l.id as loan_id,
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
      and now() >= app_private.loan_past_due_at(l)
  ),
  per_friend as (
    -- One row per friend: their oldest past-due loan sets the days late; owed adds up all their past-due loans.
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
    from late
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
      -- The last day they could pay on time, in the loan's own timezone.
      'due_date', ((past_due_at - interval '1 second') at time zone tz)::date,
      'days_late', greatest(1, ((now() at time zone tz)::date - ((past_due_at - interval '1 second') at time zone tz)::date)),
      'owed', owed,
      'loans', loans
    ) order by past_due_at asc, owed desc), '[]'::jsonb)
  from per_friend;
$$;

revoke all on function app_private.affiliate_overdue_for(uuid) from public, anon, authenticated;
