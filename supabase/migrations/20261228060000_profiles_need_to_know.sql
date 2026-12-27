-- A person's name is for the people who need it.
--
-- George, 28 December 2026: "Close the name list".
--
-- public_user_profiles and get_user_id_by_username() answer about a person only to
--   * that person,
--   * the team (app_private.is_moodeng_admin),
--   * the other side of a funded loan: a lender sees who they funded, a borrower sees who funded them,
--   * people with an account, while the person has an open request on the board, except whoever invited
--     them: on their own account an inviter does not read a friend's name here (see 20261228020000).
-- Nothing here looks at users.user_role: people choose it themselves at sign-up.
-- A loan note listed for sale shows "A Moodeng borrower", not the name.
--
-- Not changed: the columns, the income rule (private.can_see_borrower_finances), server code, guests (own row only).
-- Tests: supabase/tests/profiles_need_to_know.sh. Safe to run twice.
set lock_timeout = '3s';

-- Worked out once per request, not once per person: the view reads the answer as a list.
create or replace function private.visible_profile_ids()
returns setof uuid
language plpgsql
stable security definer
set search_path to ''
as $function$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then return; end if;
  return next v_me;
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then return; end if;

  if app_private.is_moodeng_admin() then
    return query select u.id from public.users u where u.id <> v_me;
    return;
  end if;

  return query
    select l.borrower_user_id from public.loans l where l.lender_user_id = v_me
    union
    select l.lender_user_id from public.loans l where l.borrower_user_id = v_me and l.lender_user_id is not null
    union
    select l.borrower_user_id from public.loans l
     where l.loan_status = 'Requested'::public.loan_status and l.on_hold_since is null
       -- Everyone the caller invited: the same sources as app_private.affiliate_partner_view, and who we paid them for.
       and not exists (select 1 from public.users u
                         join public.referral_codes c on c.id = u.redeemed_referral_code_id
                        where u.id = l.borrower_user_id and c.owner_user_id = v_me)
       and not exists (select 1 from public.friend_referrals f
                        where f.referred_user_id = l.borrower_user_id and f.referrer_user_id = v_me)
       and not exists (select 1 from public.referral_claims rcl
                         left join public.referral_codes c on c.id = rcl.referral_code_id
                        where rcl.matched_user_id = l.borrower_user_id and v_me in (rcl.owner_user_id, c.owner_user_id))
       and not exists (select 1 from public.referral_code_payouts p
                        where p.referred_user_id = l.borrower_user_id and p.owner_user_id = v_me);
end;
$function$;

comment on function private.visible_profile_ids() is
  'Whose name the caller may see: their own, everyone for the team, the other side of a funded loan, and open requests on the board (not of people they invited).';
revoke all on function private.visible_profile_ids() from public;
-- The server too: whoever reads the view must be allowed to run the function in it.
grant execute on function private.visible_profile_ids() to anon, authenticated, service_role;

-- The view: the same columns, only the last condition is new.
do $view$
declare
  v_def text := pg_get_viewdef('public.public_user_profiles'::regclass);
  v_new text;
begin
  if v_def like '%visible\_profile\_ids%' then return; end if;
  v_new := regexp_replace(v_def, 'WHERE \(\(u\.id = \( SELECT auth\.uid\(\) AS uid\)\) OR \(CURRENT_USER.*$',
    $w$WHERE CURRENT_USER NOT IN ('anon', 'authenticated') OR u.id = ANY (ARRAY(SELECT private.visible_profile_ids()))$w$);
  if v_new = v_def then raise exception 'public_user_profiles is not the one we know'; end if;
  execute 'create or replace view public.public_user_profiles as ' || v_new;
end;
$view$;

comment on view public.public_user_profiles is
  'Safe columns of users, for whoever private.visible_profile_ids() allows. A visitor with no account gets no rows; a guest reads only their own.';

create or replace function public.get_user_id_by_username(p_username text)
returns uuid
language sql
security definer
set search_path to 'public'
as $function$
  select id from public.users
  where username = p_username
    and (
      id = any (array(select private.visible_profile_ids()))
      or coalesce((select auth.jwt()) ->> 'role', '') = 'service_role'
    )
  limit 1;
$function$;
