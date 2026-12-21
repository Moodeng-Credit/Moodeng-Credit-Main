-- Overdue friends on /affiliate: a partner (team-made referral code, e.g. MAHJID) sees which of the people who
-- signed up through their code are past due, so they can remind them kindly.
--
--   app_private.affiliate_overdue_for(v_me)  → jsonb array, worst first (most days late, then most owed)
--   public.my_affiliate_overdue_friends()    → yours (signed in)
--   public.admin_affiliate_overdue_friends(p_who) → an admin's read-only view of someone's (@username or id)
--
-- Who counts as "your friend" is the same as affiliate_dashboard_for's team-code rows: users who redeemed one of
-- your referral_codes, plus friends the team approved on a claim against one of your codes. Everyday borrowers'
-- personal invite codes are left out on purpose (friends seeing each other's debts).
--
-- Overdue = the same rule as app_private.has_overdue_loan: a Lent, unpaid, not refunded, not test loan whose
-- app deadline (loan_past_due_at: the next part's due time for two-part loans, else the end of the due day) has
-- passed. Shown: name, Facebook (as the dashboard already shows), days late, amount still owed, due day. No phone
-- numbers, no email, nothing about why. Read-only, no tables, no switches; nothing else changes.
-- Rollback: drop the three functions.

create or replace function app_private.affiliate_overdue_for(v_me uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  with my_codes as (
    select rc.id, rc.code from public.referral_codes rc where v_me is not null and rc.owner_user_id = v_me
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

create or replace function public.my_affiliate_overdue_friends()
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
  return app_private.affiliate_overdue_for(auth.uid());
end;
$$;

revoke all on function public.my_affiliate_overdue_friends() from public, anon;
grant execute on function public.my_affiliate_overdue_friends() to authenticated;

create or replace function public.admin_affiliate_overdue_friends(p_who text)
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
  return app_private.affiliate_overdue_for(v_id);
end;
$$;

revoke all on function public.admin_affiliate_overdue_friends(text) from public, anon;
grant execute on function public.admin_affiliate_overdue_friends(text) to authenticated;
