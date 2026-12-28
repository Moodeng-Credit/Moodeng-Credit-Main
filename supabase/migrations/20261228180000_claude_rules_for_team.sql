-- The rules Claude follows, for the whole team (George 2026-12-28: "put the readme for all the rules Claude follows on
-- our admin panel somewhere so I can send it to another team member", "so anyone can use it").
--
-- Admin → Claude's rules shows these files and packs them as a Claude skill that a team member adds to their own Claude.
-- The text is private and this repo is public: it is uploaded from the owner's computer straight into this table, never
-- from the repo. Until then the page says that the rules are not here yet.
-- Nothing reads this table to decide about anyone.
--
-- ROLLBACK: drop function public.admin_claude_skill(); drop table app_private.claude_skill_files;

create table if not exists app_private.claude_skill_files (
  -- The file's name inside the skill, like SKILL.md. No folders.
  path text primary key check (path ~ '^[A-Za-z0-9_.-]{1,60}$'),
  body text not null check (char_length(body) between 1 and 200000),
  updated_at timestamptz not null default now()
);
revoke all on app_private.claude_skill_files from public, anon, authenticated;
comment on table app_private.claude_skill_files is
  'The rules Claude follows, as the files of a Claude skill (Admin → Claude''s rules). Uploaded from the owner''s computer, never from the repo.';

-- Admin → Claude's rules: every file, and when the newest one changed.
create or replace function public.admin_claude_skill()
returns jsonb
language plpgsql
stable security definer
set search_path to ''
as $function$
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'files', coalesce(jsonb_agg(jsonb_build_object('path', f.path, 'body', f.body, 'updated_at', f.updated_at) order by f.path), '[]'::jsonb),
      'updated_at', max(f.updated_at))
    from app_private.claude_skill_files f
  );
end;
$function$;

revoke all on function public.admin_claude_skill() from public, anon;
grant execute on function public.admin_claude_skill() to authenticated;
