-- A note next to each paper on the loan form (George 2026-12-16: "add context").
--
-- The upload starts the moment a file is picked, and the bill and the GScore go another way than the other papers, so a
-- note is its own small thing: one per paper, saved whenever they write it.
--   public.paper_notes                       one row per paper; writing again within a day changes that row
--   public.save_paper_note(paper, note)      the signed-in borrower, their own; an empty note takes it back
--   public.my_paper_notes()                  what they wrote in the last day, so the box is filled in again
--   public.admin_paper_notes(user)           for the team: the newest for each paper in the last 180 days. Admins only
-- A note never makes a paper done, never starts or stops a hold, a reminder or a removal, and no AI reads it: a person
-- does. Nothing else in the database reads this table.
--
-- ROLLBACK: drop function public.save_paper_note(text, text), public.my_paper_notes(), public.admin_paper_notes(uuid);
--           drop table public.paper_notes.
-- Tests: supabase/tests/paper_notes.test.sql

create table if not exists public.paper_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  paper text not null check (paper in ('papers_history', 'papers_payslips', 'papers_bill', 'papers_gscore', 'papers_pay_lands')),
  note text not null check (char_length(note) between 1 and 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.paper_notes is 'What a borrower wrote next to a paper on the loan form. For the team to read; nothing decides on it.';
create index if not exists paper_notes_user_idx on public.paper_notes (user_id, paper, updated_at desc);
alter table public.paper_notes enable row level security;
revoke all on public.paper_notes from public, anon, authenticated;
grant select on public.paper_notes to service_role;

create or replace function public.save_paper_note(p_paper text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  -- one line of plain text: no control characters, no long gaps
  v_note text := left(btrim(regexp_replace(coalesce(p_note, ''), '[[:space:][:cntrl:]]+', ' ', 'g')), 300);
  v_id uuid;
begin
  if v_uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if p_paper is null or p_paper not in ('papers_history', 'papers_payslips', 'papers_bill', 'papers_gscore', 'papers_pay_lands') then
    return jsonb_build_object('ok', false);
  end if;
  -- two taps at once: one row, not two
  perform pg_advisory_xact_lock(hashtextextended('paper_note:' || v_uid::text || p_paper, 0));
  select n.id into v_id from public.paper_notes n
  where n.user_id = v_uid and n.paper = p_paper and n.created_at > now() - interval '1 day'
  order by n.created_at desc limit 1;
  if v_note = '' then
    delete from public.paper_notes n where n.id = v_id;
  elsif v_id is not null then
    update public.paper_notes n set note = v_note, updated_at = now() where n.id = v_id and n.note is distinct from v_note;
  else
    insert into public.paper_notes (user_id, paper, note) values (v_uid, p_paper, v_note);
  end if;
  return jsonb_build_object('ok', true, 'note', v_note);
end;
$$;

-- Only notes they can still change (written in the last day) fill the box; an older one belongs to an older request.
create or replace function public.my_paper_notes()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(x.paper, x.note), '{}'::jsonb)
  from (select distinct on (n.paper) n.paper, n.note from public.paper_notes n
        where n.user_id = auth.uid() and n.created_at > now() - interval '1 day'
        order by n.paper, n.created_at desc) x;
$$;

create or replace function public.admin_paper_notes(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.current_user_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('paper', x.paper, 'note', x.note, 'at', x.updated_at) order by x.updated_at desc)
    from (select distinct on (n.paper) n.paper, n.note, n.updated_at from public.paper_notes n
          where n.user_id = p_user_id and n.updated_at > now() - interval '180 days'
          order by n.paper, n.updated_at desc) x), '[]'::jsonb);
end;
$$;

revoke all on function public.save_paper_note(text, text), public.my_paper_notes(), public.admin_paper_notes(uuid) from public, anon;
grant execute on function public.save_paper_note(text, text), public.my_paper_notes(), public.admin_paper_notes(uuid) to authenticated;
