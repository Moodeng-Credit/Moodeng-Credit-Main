-- The daily Claude batch (George 2026-12-27): he starts it by hand on his own computer, Claude reads the papers of
-- everyone who sent something, and saves a suggestion here: lend, ask or reject, each with its proof. It runs next to
-- our main AI for now, so the two can be compared.
--
-- A suggestion changes nothing by itself: no message, no approval, no hold. A person on the team opens
-- Admin → All tools → Claude's answers, marks it right or wrong, and decides on the pages that already exist.
-- One row = one person in one batch, with every paper they sent, never one row per paper.

create table if not exists public.claude_reads (
  id uuid primary key default gen_random_uuid(),
  batch_at timestamptz not null,
  user_id uuid null references public.users(id) on delete cascade,
  pre_screening_id uuid null references public.pre_screenings(id) on delete cascade,
  -- The new sends this answer is about: [{"kind": "sign_up" | "income" | "proof", "id": "…", "at": "…"}]
  covers jsonb not null check (jsonb_typeof(covers) = 'array' and jsonb_array_length(covers) > 0),
  outcome text not null check (outcome in ('lend', 'ask', 'reject')),
  repay_chance smallint null check (repay_chance between 0 and 100),
  -- papers, income, betting, good, bad, why, questions, left_out
  read jsonb not null check (jsonb_typeof(read) = 'object'),
  -- What our main AI had said about the same sends when this was saved.
  main_ai jsonb not null default '[]'::jsonb check (jsonb_typeof(main_ai) = 'array'),
  model text null,
  effort text null,
  judged text null check (judged in ('right', 'wrong')),
  right_outcome text null check (right_outcome in ('lend', 'ask', 'reject')),
  judged_note text null check (char_length(judged_note) <= 500),
  judged_by uuid null references public.users(id) on delete set null,
  judged_at timestamptz null,
  created_at timestamptz not null default now(),
  check (user_id is not null or pre_screening_id is not null)
);

create index if not exists claude_reads_created_idx on public.claude_reads (created_at desc);
create index if not exists claude_reads_user_idx on public.claude_reads (user_id);
create index if not exists claude_reads_pre_screening_idx on public.claude_reads (pre_screening_id);
create index if not exists claude_reads_judged_by_idx on public.claude_reads (judged_by);
create index if not exists claude_reads_covers_idx on public.claude_reads using gin (covers jsonb_path_ops);

alter table public.claude_reads enable row level security;
-- Read and judged only through the two functions below; written by the batch with the owner's own database sign-in.
revoke all on public.claude_reads from anon, authenticated;
grant select, insert, update, delete on public.claude_reads to service_role;

-- The page: newest first, with the name and what the team has decided since about the same sends.
create or replace function public.admin_claude_reads(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(
             (to_jsonb(c) - 'judged_by' - 'created_at')
             || jsonb_build_object(
                  'name', coalesce(nullif(btrim(p.name), ''), nullif(btrim(u.display_name), ''), u.username, 'No name'),
                  'judged_by', nullif(btrim(coalesce(j.display_name, j.username)), ''),
                  'team', coalesce((
                    select jsonb_agg(jsonb_build_object('kind', s.kind, 'answer', s.answer, 'by', s.by) order by s.kind)
                      from (
                        select 'sign_up' as kind, ps.team_decision as answer, ps.team_decided_by as by
                          from jsonb_array_elements(c.covers) x
                          join public.pre_screenings ps on ps.id = (x->>'id')::uuid
                         where x->>'kind' = 'sign_up' and ps.team_decision is not null
                        union all
                        select 'income', d.decision, d.decided_by
                          from jsonb_array_elements(c.covers) x
                          join public.income_documents d on d.id = (x->>'id')::uuid
                         where x->>'kind' = 'income' and d.decision is not null
                        union all
                        select 'proof', r.review, r.reviewed_by
                          from jsonb_array_elements(c.covers) x
                          join public.proof_requests r on r.id = (x->>'id')::uuid
                         where x->>'kind' = 'proof' and r.review is not null
                      ) s), '[]'::jsonb))
             order by c.batch_at desc, c.created_at desc, c.id)
      from public.claude_reads c
      left join public.users u on u.id = c.user_id
      left join public.pre_screenings p on p.id = c.pre_screening_id
      left join public.users j on j.id = c.judged_by
     where c.created_at > now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 120))), '[]'::jsonb);
end;
$$;
revoke all on function public.admin_claude_reads(integer) from public, anon;
grant execute on function public.admin_claude_reads(integer) to authenticated;

-- A person says whether the suggestion was right. Wrong needs the right answer; the note teaches the next batch.
-- p_judged null = take it back. Nothing is sent and nobody is approved or turned down by this.
create or replace function public.admin_judge_claude_read(p_id uuid, p_judged text, p_right_outcome text default null, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_outcome text;
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if p_judged is not null and p_judged not in ('right', 'wrong') then
    raise exception 'right or wrong' using errcode = '22023';
  end if;
  select outcome into v_outcome from public.claude_reads where id = p_id for update;
  if not found then
    raise exception 'no such answer' using errcode = 'P0002';
  end if;
  if p_judged = 'wrong' and (p_right_outcome is null or p_right_outcome not in ('lend', 'ask', 'reject') or p_right_outcome = v_outcome) then
    raise exception 'say what the right answer is' using errcode = '22023';
  end if;
  update public.claude_reads set
    judged = p_judged,
    right_outcome = case p_judged when 'wrong' then p_right_outcome when 'right' then v_outcome end,
    judged_note = case when p_judged is null then null else nullif(left(btrim(coalesce(p_note, '')), 500), '') end,
    judged_by = case when p_judged is null then null else auth.uid() end,
    judged_at = case when p_judged is null then null else now() end
  where id = p_id;
end;
$$;
revoke all on function public.admin_judge_claude_read(uuid, text, text, text) from public, anon;
grant execute on function public.admin_judge_claude_read(uuid, text, text, text) to authenticated;
