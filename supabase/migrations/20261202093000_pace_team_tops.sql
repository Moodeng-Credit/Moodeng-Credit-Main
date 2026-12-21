-- Pace engine: a team-set limit top (borrower_limit_ceilings row) no longer exempts a borrower from pacing
-- (owner, 2026-12-01: "why exempt"). Correcting someone's income tier by hand writes such a row, which
-- silently switched off "play to grow" for early repayers (23 rows, all from 2026-11-29..12-01).
-- Everything else in pace_applies is unchanged: switch mode, legacy joiners (before ladder_legacy_before),
-- Indonesia exemption. Safe to run twice.
-- ROLLBACK: re-create pace_applies with the extra line
--   and not exists (select 1 from public.borrower_limit_ceilings c where c.user_id = p_user)
create or replace function app_private.pace_applies(p_user uuid)
returns boolean
language sql
stable security definer
set search_path to ''
as $function$
  select coalesce(
    (app_private.pace_mode() = 'all'
      or (app_private.pace_mode() = 'test'
          and coalesce((select p_user = any(s.test_users) from public.pace_settings s limit 1), false)))
    and exists (select 1 from public.users u where u.id = p_user and u.created_at >= app_private.ladder_legacy_before()
                and not (u.market is not distinct from 'ID' and app_private.is_id_exempt(u.id))), false);
$function$;
