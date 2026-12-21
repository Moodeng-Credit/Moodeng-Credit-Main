-- Admin search and Users list: hide an EMPTY second account when the same person has one with something in it
-- (George, 2026-12-15: the team opened the empty one and thought the data was missing).
-- Team-only and read-only. It deletes, merges and blocks nothing: the hidden account's own page still opens, and its
-- email or username still finds the person, on their real account.
--
-- Empty  = no loan or request, no graded pre-screening, no proof of income, no statement sent, no call booked, no
--          ID or World ID check, no decision (approved / rejected), not blocked.
-- Same person = the rule of admin_same_person: the same full name AND something shared (public.linked_accounts).
-- The name decides first, so linked_accounts (slow) runs only for the few empty accounts that have a namesake.
create or replace function public.admin_empty_twins()
returns table (empty_id uuid, main_id uuid, main_username text, main_email text)
language plpgsql
stable
security definer
set search_path to ''
as $function$
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return query
  with people as materialized (
    select u.id, u.username, u.email, u.created_at, u.loan_access_status::text as access,
           (select count(*) from public.loans l where l.borrower_user_id = u.id and l.funded_at is not null) as funded,
           coalesce(u.loan_access_status::text <> 'none'
             or u.account_status::text <> 'active'
             or u.blocked_for_good_at is not null
             or coalesce(u.is_didit, '') = 'ACTIVE'
             or coalesce(u.is_world_id::text, '') = 'ACTIVE'
             or u.didit_submitted_at is not null
             or u.video_call_scheduled_at is not null
             or coalesce(u.user_role, '') = 'affiliate'  -- 'lender' alone is one tap at sign-up, not data
             or exists (select 1 from public.loans l where u.id in (l.borrower_user_id, l.lender_user_id))
             or exists (select 1 from public.pre_screenings p where p.user_id = u.id and p.status <> 'open')
             or exists (select 1 from public.income_documents i where i.user_id = u.id)
             or exists (select 1 from public.borrower_statements s where s.user_id = u.id and coalesce(s.files_count, 0) > 0), true) as has_data
      from public.users u
  ),
  names as materialized (
    select distinct u.id, n.nm
      from public.users u
      cross join lateral (values
        (lower(regexp_replace(btrim(u.display_name), '\s+', ' ', 'g'))),
        (lower(regexp_replace(btrim(u.facebook_name), '\s+', ' ', 'g')))) n(nm)
     where position(' ' in n.nm) > 0  -- a full name: one shared first name is not a match
  ),
  namesakes as materialized (
    select distinct e.id as empty_id, m.id as main_id
      from people e
      join names en on en.id = e.id
      join names mn on mn.nm = en.nm and mn.id <> e.id
      join people m on m.id = mn.id and m.has_data
     where not e.has_data
  ),
  linked as materialized (
    select e.empty_id, (j ->> 'user_id')::uuid as other
      from (select distinct n.empty_id from namesakes n) e
      cross join lateral jsonb_array_elements(coalesce(public.linked_accounts(e.empty_id), '[]'::jsonb)) j
  )
  select distinct on (n.empty_id) n.empty_id, m.id, m.username, m.email
    from namesakes n
    join linked l on l.empty_id = n.empty_id and l.other = n.main_id
    join people m on m.id = n.main_id
   -- the account the team means: approved first, then the most loans, then the oldest
   order by n.empty_id, (m.access = 'approved') desc, m.funded desc, m.created_at, m.id;
end;
$function$;

revoke all on function public.admin_empty_twins() from public, anon;
grant execute on function public.admin_empty_twins() to authenticated;
