-- "Is this labelled right?" on the person and call pages (George, 16 Dec 2026: "see how its labelled… and check if its
-- labelled correctly").
--
-- 1) public.file_label_checks: the team's mark on one file label: right, or wrong and what it really is. One row per
--    label, kept under the first file the label covers. `shown` is the label they judged: when the AI reads the file
--    again and calls it something else, the page treats the old mark as not made.
-- 2) public.admin_file_labels(p_user_id): the marks, and which paper a loan-form send was for (paper_sends has no
--    grants, so the page cannot read it itself). Admins only.
-- 3) public.admin_check_file_label(...): saves or takes back one mark. Admins only.
--
-- A mark is a note for the team. Nothing reads it: no score, limit, hold, approval or message. It never changes
-- income_documents.doc_type or document_scans, because a new label there grades the paper again, and that can approve
-- or message the borrower.
--
-- Edge functions: none. Safe to run twice.
-- ROLLBACK: drop function public.admin_check_file_label(uuid, text, text, text, text), public.admin_file_labels(uuid);
--           drop table public.file_label_checks;
-- Tests: supabase/tests/file_label_checks.test.sql

create table if not exists public.file_label_checks (
  user_id uuid not null references public.users(id) on delete cascade,
  path text not null check (length(path) between 3 and 500),
  shown text not null check (shown ~ '^[a-z_]{2,40}$'),
  verdict text not null check (verdict in ('right', 'wrong')),
  correct text check (correct ~ '^[a-z_]{2,40}$'),
  checked_by uuid,
  checked_at timestamptz not null default now(),
  primary key (user_id, path),
  constraint file_label_checks_wrong_says_what check ((verdict = 'wrong') = (correct is not null))
);
comment on table public.file_label_checks is 'Team marks on file labels (right, or wrong and what it is). A note only: nothing reads it to decide anything.';
alter table public.file_label_checks enable row level security;
revoke all on public.file_label_checks from public, anon, authenticated;
grant select on public.file_label_checks to service_role;

create or replace function public.admin_file_labels(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'checks', (
      select coalesce(jsonb_agg(jsonb_build_object('path', c.path, 'shown', c.shown, 'verdict', c.verdict, 'correct', c.correct,
               'by', coalesce(u.display_name, u.username), 'at', c.checked_at) order by c.checked_at desc), '[]'::jsonb)
        from public.file_label_checks c left join public.users u on u.id = c.checked_by
       where c.user_id = p_user_id),
    'sent_for', (
      select coalesce(jsonb_object_agg(s.doc_id, s.paper), '{}'::jsonb) from public.paper_sends s where s.user_id = p_user_id)
  );
end;
$$;

-- p_verdict null = take the mark back. Returns what admin_file_labels returns, so the page redraws from one answer.
create or replace function public.admin_check_file_label(p_user_id uuid, p_path text, p_shown text, p_verdict text, p_correct text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  if p_verdict is null then
    delete from public.file_label_checks where user_id = p_user_id and path = p_path;
  else
    insert into public.file_label_checks (user_id, path, shown, verdict, correct, checked_by, checked_at)
    values (p_user_id, p_path, p_shown, p_verdict, case when p_verdict = 'wrong' then p_correct end, auth.uid(), now())
    on conflict (user_id, path) do update
      set shown = excluded.shown, verdict = excluded.verdict, correct = excluded.correct, checked_by = excluded.checked_by, checked_at = excluded.checked_at;
  end if;
  return public.admin_file_labels(p_user_id);
end;
$$;

revoke all on function public.admin_file_labels(uuid) from public, anon;
grant execute on function public.admin_file_labels(uuid) to authenticated;
revoke all on function public.admin_check_file_label(uuid, text, text, text, text) from public, anon;
grant execute on function public.admin_check_file_label(uuid, text, text, text, text) to authenticated;
