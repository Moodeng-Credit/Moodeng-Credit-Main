-- How many are in school? (2027-01-02). "About you" asks it in one more row, only of someone with kids, and she may leave it open. The team's pay box
-- then counts school for the children who go, and not for every child.
--
-- users.about_kids_in_school / about_kids_in_school_at   the answer (0 up to her number of kids; the card's "5+" saves 5) and when it was given
-- save_about_you                                         now 5 arguments (the 4-argument one is dropped: two of them would make named calls
--                                                        ambiguous). p_kids_in_school defaults to null, so an app from before this still saves the
--                                                        rest as before. Null keeps the earlier answer, unless the number of kids is another one now.
-- admin_user_dossier                                     + both, next to about_others (patched in place on what is live)
--
-- Self-reported and team only on the way out. Nothing here approves, rejects or changes a limit. Safe to run twice.
-- Rollback: take the two keys out of admin_user_dossier (the same replace() the other way round), drop
--   function public.save_about_you(text, integer, integer, integer, integer), run section 1 of 20261214180000_about_family_size.sql again, then
--   alter table public.users drop column about_kids_in_school, drop column about_kids_in_school_at;
set lock_timeout = '5s';

alter table public.users
  add column if not exists about_kids_in_school smallint check (about_kids_in_school between 0 and 20),
  add column if not exists about_kids_in_school_at timestamptz;

drop function if exists public.save_about_you(text, integer, integer, integer);

create or replace function public.save_about_you(
  p_gender text, p_age integer, p_kids integer, p_others integer default null, p_kids_in_school integer default null)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if p_gender is null or p_age is null or p_kids is null
     or p_gender not in ('female', 'male') or p_age not between 18 and 99 or p_kids not between 0 and 20
     or (p_others is not null and p_others not between 0 and 20)
     or (p_kids_in_school is not null and p_kids_in_school not between 0 and p_kids) then
    raise exception 'bad answer' using errcode = '22023';
  end if;
  -- No p_others or no p_kids_in_school (an older app, or left open): what they said before, if anything, is kept. For the school answer only while
  -- it is about the same number of kids.
  update public.users
     set about_gender = p_gender, about_age = p_age, about_kids = p_kids, about_you_at = now(),
         about_others = coalesce(p_others, about_others),
         about_others_at = case when p_others is not null then now() else about_others_at end,
         about_kids_in_school = case when p_kids_in_school is not null then p_kids_in_school
                                     when about_kids = p_kids then about_kids_in_school end,
         about_kids_in_school_at = case when p_kids_in_school is not null then now()
                                        when about_kids = p_kids then about_kids_in_school_at end
   where id = auth.uid();
  return found;
end;
$$;
revoke all on function public.save_about_you(text, integer, integer, integer, integer) from public, anon;
grant execute on function public.save_about_you(text, integer, integer, integer, integer) to authenticated;

do $do$
declare
  v_def text;
  v_at constant text := '''about_others_at'', u.about_others_at,';
begin
  if to_regproc('public.admin_user_dossier') is null then
    raise notice 'admin_user_dossier not found, the answer is not shown to the team';
    return;
  end if;
  select pg_get_functiondef('public.admin_user_dossier'::regproc) into v_def;
  if position('about_kids_in_school' in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_at, ''))) <> length(v_at) then
    raise exception 'admin_user_dossier: about_others_at is not there exactly once';
  end if;
  execute replace(v_def, v_at, v_at || ' ''about_kids_in_school'', u.about_kids_in_school, ''about_kids_in_school_at'', u.about_kids_in_school_at,');
end;
$do$;
