-- The team's second sign-in step was checked only by the admin page. Now the two staff checks ask for it too:
-- someone on the team who has set up a second step must have passed it in this session.
--
-- Nothing changes today: 4 active staff, none with a second step set up. Once someone sets one up, their sign-ins
-- without the code stop reading team data. The question sits inside the staff lookup, so everyone who is not staff
-- never reaches it (these checks run in 117 row policies).
-- Both bodies are the live ones of 2026-12-25 plus that one condition (md5 of prosrc before:
-- current_user_is_admin e8760755c19b7ca46e9a5cd3da54b9f4, is_moodeng_admin e9658e119074f1df165d462b41f1b7f1).
-- The block at the end refuses the whole file if a team member without a second step would lose access:
-- run it in one transaction. Safe to run again.
--
-- ROLLBACK (the bodies before this file):
--   create or replace function private.current_user_is_admin()
--    returns boolean language sql stable security definer set search_path to '' as $function$
--      select exists (
--         select 1 from public.admin_users where user_id = auth.uid() and active = true
--      );
--   $function$;
--   create or replace function app_private.is_moodeng_admin()
--    returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
--     select exists (
--       select 1
--       from public.admin_users au
--       where au.user_id = auth.uid()
--         and au.active = true
--         and au.role in ('owner', 'admin', 'support')
--     );
--   $function$;

create or replace function private.current_user_is_admin()
returns boolean
language sql
stable security definer
set search_path to ''
as $function$
   select exists (
      select 1 from public.admin_users au
       where au.user_id = auth.uid() and au.active = true
         -- Someone with a second step must have passed it in this session.
         and (coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
              or not exists (select 1 from auth.mfa_factors f
                              where f.user_id = au.user_id and f.status = 'verified'))
   );
$function$;

create or replace function app_private.is_moodeng_admin()
returns boolean
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  select exists (
    select 1
    from public.admin_users au
    where au.user_id = auth.uid()
      and au.active = true
      and au.role in ('owner', 'admin', 'support')
      -- Someone with a second step must have passed it in this session.
      and (coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
           or not exists (select 1 from auth.mfa_factors f
                           where f.user_id = au.user_id and f.status = 'verified'))
  );
$function$;

do $$
declare
  r record;
begin
  for r in
    select au.user_id, au.role from public.admin_users au
     where au.active and au.user_id is not null
       and not exists (select 1 from auth.mfa_factors f where f.user_id = au.user_id and f.status = 'verified')
  loop
    perform set_config('request.jwt.claims',
      json_build_object('sub', r.user_id, 'role', 'authenticated', 'aal', 'aal1')::text, true);
    if not private.current_user_is_admin()
       or (r.role in ('owner', 'admin', 'support') and not app_private.is_moodeng_admin()) then
      raise exception 'staff check would lock out a team member: nothing changed';
    end if;
  end loop;
  perform set_config('request.jwt.claims', '', true);
end;
$$;
