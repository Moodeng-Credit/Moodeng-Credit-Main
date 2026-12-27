-- We asked for one paper and another one came: it is still missing, and it is their turn (2026-12-27).
-- When the files on a link are another paper than the one we asked for, the checklist said "sent, nobody has looked yet", so
-- everybody waited: the team for the paper, the person for us.
--
-- 1. app_private.link_paper_is_another(link, paper)   what the AI's own copy of each file (document_scans.doc_type) says:
--    every file on the link was read, none is the paper we asked for, and each one sent for it can be read and is clearly
--    another kind. Anything less sure is false, and stays with the team: a file nobody read, one that cannot be read, "other",
--    or a note they wrote with it.
-- 2. app_private.paper_link_state   then answers "not enough, another paper" like a wrong paper on the loan form, so the
--    checklist, the loan form and the stuck list say the same.
-- 3. app_private.owed_papers        such a paper is theirs to send while the rest of that link waits for our look. Their Home
--    card names it with one button (/papers opens a new link for it), and the check on quiet applications writes to them in the
--    words of that card. No new message is made here.
-- 4. app_private.person_stage       "We asked them", their turn (blocker wrong_paper). The team's line says why.
-- A held loan request stays with the team, as before.
--
-- ROLLBACK: put paper_link_state (20261223200000), owed_papers and my_next_step (20261227110000) back, take the pieces marked
--   wrong_paper out of person_stage and stage_team_line, drop link_wrong_papers and link_paper_is_another.

-- ── 1 ──
create or replace function app_private.link_paper_is_another(p_link uuid, p_paper text)
returns boolean
language sql
stable security definer
set search_path to ''
as $$
  with want as (
    select case p_paper when 'papers_history' then array['gcash_history', 'maya_history', 'bank_statement']
                        when 'papers_payslips' then array['payslip', 'coe', 'salary_notice', 'contract', 'freelance_earnings', 'gig_earnings', 'seller_payout'] end as types
  ),
  link as (
    select k.* from public.proof_requests k, want
     where k.id = p_link and k.status = 'submitted' and want.types is not null and jsonb_typeof(k.files) = 'array'
  ),
  -- one row per file and read of it (after a send-back only the new reads count)
  read as (
    select coalesce(app_private.paper_of_item(jsonb_build_object('id', x ->> 'item')) = p_paper, false) as mine, d.typ, d.ok
      from link k
      cross join lateral jsonb_array_elements(k.files) x
      left join lateral (
        select coalesce(s.doc_type, s.extracted ->> 'doc_type') as typ,
               coalesce(s.readable, true) and coalesce(s.extracted ->> 'readable', 'true') <> 'false' as ok
          from public.document_scans s
         where s.user_id = k.user_id and s.origin = 'proof_request' and s.slot = k.id::text and x ->> 'path' = any (s.paths)
           and (k.review is distinct from 'ask_again' or s.created_at > coalesce(k.reviewed_at, '-infinity'::timestamptz))) d on true
     where jsonb_typeof(x) = 'object' and coalesce(x ->> 'path', '') <> ''
  )
  select coalesce(bool_or(r.mine)
              and bool_and(r.typ is not null)
              and not bool_or(coalesce(r.typ = any (want.types), false))
              and bool_and(not r.mine or (r.ok and r.typ not in ('other', 'unknown'))), false)
     -- they wrote something with it, or "I can't get this": a person reads that
     and not exists (
       select 1 from link k, lateral jsonb_each(case when jsonb_typeof(k.answers) = 'object' then k.answers else '{}'::jsonb end) a
        where app_private.paper_of_item(jsonb_build_object('id', a.key)) = p_paper and jsonb_typeof(a.value) = 'object'
          and (btrim(coalesce(a.value ->> 'text', '')) <> '' or a.value ->> 'missing' = 'true'))
    from read r, want;
$$;
revoke all on function app_private.link_paper_is_another(uuid, text) from public, anon, authenticated;
comment on function app_private.link_paper_is_another(uuid, text) is
  'Every file on this answered link was read, and what they sent for this paper is clearly another kind. Unsure = false.';

-- ── 3 ── (before 2 and 4 use it)
-- As in 20261227110000. New: while something they sent waits for our look, a paper that came back as another one is still theirs.
create or replace function app_private.owed_papers(p_user uuid, p_rows jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_owed jsonb;
  v_cannot jsonb;
  v_waits boolean;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' then return '[]'::jsonb; end if;
  v_waits := exists (select 1 from public.proof_requests k where k.user_id = p_user and k.status = 'submitted');
  select coalesce(jsonb_agg(x order by o), '[]'::jsonb) into v_owed
    from jsonb_array_elements(p_rows) with ordinality t(x, o)
   where x ->> 'tone' = 'theirs' and x ->> 'state' in ('missing', 'not_enough') and coalesce(x ->> 'label', '') <> ''
     -- "doc" = it was sent on the loan form: not what came back on the link
     and (not v_waits or (x ->> 'state' = 'not_enough' and x ->> 'code' = 'wrong_paper' and not x ? 'doc'));
  if jsonb_array_length(v_owed) = 0 then return v_owed; end if;
  v_cannot := app_private.stage_cannot_get(p_user, v_owed, now() - interval '90 days') -> 'cannot_get';
  if jsonb_typeof(v_cannot) is distinct from 'array' then return v_owed; end if;
  return coalesce((select jsonb_agg(x order by o) from jsonb_array_elements(v_owed) with ordinality t(x, o)
                    where not v_cannot ? (x ->> 'label')), '[]'::jsonb);
end;
$$;
revoke all on function app_private.owed_papers(uuid, jsonb) from public, anon, authenticated;

-- The names of the papers this answered link brought another paper for, when they still have to send them. Null = none.
-- Cheap first: the whole check of their papers runs only for a link that has one.
create or replace function app_private.link_wrong_papers(p_user uuid, p_link uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ids text[] := array(select p from unnest(array['papers_history', 'papers_payslips']) p where app_private.link_paper_is_another(p_link, p));
begin
  if cardinality(v_ids) = 0 then return null; end if;
  return (select jsonb_agg(x ->> 'label' order by o)
            from jsonb_array_elements(app_private.owed_papers(p_user, app_private.person_papers(p_user) -> 'rows')) with ordinality t(x, o)
           where x ->> 'id' = any (v_ids) and x ->> 'code' = 'wrong_paper');
exception when others then
  raise warning 'link_wrong_papers(%): %', p_user, sqlerrm;
  return null;
end;
$$;
revoke all on function app_private.link_wrong_papers(uuid, uuid) from public, anon, authenticated;

-- ── 2 and 4 ── pieces of four long functions. Each piece must be there exactly once, or nothing changes.
do $patch$
declare
  f record;
  v_def text;
begin
  for f in
    select * from (values
      ('app_private.paper_link_state(uuid, text, boolean)', 'v_another', array[
$a$  v_span int;
begin
$a$, $a$    return jsonb_build_object('state', 'waiting_team', 'sent', f.sent);
  end loop;
$a$, $a$  if found then return jsonb_build_object('state', 'waiting_team', 'sent', f.sent); end if;
  return null;
$a$], array[
$a$  v_span int;
  v_another timestamptz;
begin
$a$, $a$    -- All of it was read and is clearly another paper: still missing, unless an earlier link of theirs has it.
    if f.status = 'submitted' and f.item = any(v_own) and v_reads > 0 and v_match = 0 and app_private.link_paper_is_another(f.id, p_paper) then
      v_another := coalesce(v_another, f.sent);
      continue;
    end if;
    return jsonb_build_object('state', 'waiting_team', 'sent', f.sent);
  end loop;
$a$, $a$  if found then return jsonb_build_object('state', 'waiting_team', 'sent', f.sent); end if;
  if v_another is not null then return jsonb_build_object('state', 'not_enough', 'code', 'wrong_paper', 'sent', v_another); end if;
  return null;
$a$]),
      ('app_private.person_stage(uuid)', 'wrong_paper', array[
$a$  v_call_waits boolean := false;
$a$, $a$  v_unread := k.id is not null and k.status = 'submitted' and (k.reviewed_at is null or k.submitted_at > k.reviewed_at);
$a$, $a$        elsif v_link_answered and k.submitted_at >= v_first then
$a$], array[
$a$  v_call_waits boolean := false;
  v_wrong jsonb;
$a$, $a$  v_unread := k.id is not null and k.status = 'submitted' and (k.reviewed_at is null or k.submitted_at > k.reviewed_at);
  -- they sent another paper than we asked for: that one is still theirs to send
  if v_unread then v_wrong := app_private.link_wrong_papers(u.id, k.id); end if;
$a$, $a$        elsif v_wrong is not null then
          v_stage := 'asked'; v_whose := 'them'; v_blocker := 'wrong_paper'; v_since := k.submitted_at;
          v_detail := v_detail || jsonb_build_object('answered_at', k.submitted_at, 'missing', v_wrong);
        elsif v_link_answered and k.submitted_at >= v_first then
$a$]),
      ('app_private.stage_team_line(jsonb)', 'wrong_paper', array[
$a$    when b = 'answer_not_read' then
$a$], array[
$a$    when b = 'wrong_paper' then
      'They sent another paper than we asked for (' || coalesce(app_private.stage_day(app_private.stage_ts(dt ->> 'answered_at')), 'day not saved')
      || '). Still missing: ' || coalesce(v_missing, 'a paper') || '. Their page asks for it again, nothing new yet (' || v_ago || ').'
    when b = 'answer_not_read' then
$a$]),
      ('public.my_next_step()', 'wrong_paper', array[
$a$  -- A stage this function has no words for: no card rather than a wrong one.
$a$], array[
$a$  -- They sent another paper than we asked for. No link is open for it yet: "Our turn, and a paper of theirs is still missing"
  -- below names it and opens one.
  if s->>'blocker' = 'wrong_paper' then v_stage := 'decision'; v_whose := 'us'; end if;
  -- A stage this function has no words for: no card rather than a wrong one.
$a$])
    ) t(sig, mark, old, new)
  loop
    v_def := pg_get_functiondef(f.sig::regprocedure);
    if position(f.mark in v_def) > 0 then continue; end if;
    for i in 1 .. array_length(f.old, 1) loop
      if (length(v_def) - length(replace(v_def, f.old[i], ''))) / length(f.old[i]) <> 1 then
        raise exception '% changed: piece % is not there once', f.sig, i;
      end if;
      v_def := replace(v_def, f.old[i], f.new[i]);
    end loop;
    execute v_def;
  end loop;
end;
$patch$;
