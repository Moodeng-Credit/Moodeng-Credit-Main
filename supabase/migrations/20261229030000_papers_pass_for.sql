-- The Fund window said "no proof of income" about people the team itself let borrow without papers (2026-12-29).
-- The risk check (supabase/functions/_shared/riskVerdict.ts) can now ask whether somebody has that pass.
-- One rule: app_private.papers_pass. Read only, for our own functions only.
-- Undo: drop function public.papers_pass_for(uuid);
create or replace function public.papers_pass_for(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$ select coalesce(app_private.papers_pass(p_user), false) $$;

revoke all on function public.papers_pass_for(uuid) from public, anon, authenticated;
grant execute on function public.papers_pass_for(uuid) to service_role;
