-- ONE CHECKLIST PER PERSON (George, 2026-12-25: "it's quite scattered on how to figure out if someone is eligible for a
-- loan after they submit documents and what they're missing"). The checks were each right and each somewhere else: the
-- score, the red flags, the money questions, the goals, the papers. This reads them all and gives one list with one
-- answer on top. The person page, the card in the team chat and the borrower's own Home card show it, inside what they had.
-- Read only: nothing here approves, turns down, holds, asks or messages anyone.
--
--   app_private.person_checklist(user)     {answer, line, stage, whose, blocker, lines: [{key, label, state, text}], missing: [labels]}
--   public.admin_person_checklist(user)    the same for admins and the service role (person page, team chat card)
--   app_private.person_papers(user)        their papers as rows, by the loan form's own check
--   public.papers_look(pre_screening)      what is missing for a new user, WITHOUT asking (papers_for_prescreen asks)
--   public.my_next_step()                  now also `have`: their own papers we have, or are checking
--
-- ANSWER (closed list):
--   ready    everything is here and nothing waits for a person's eye; the yes itself is still a person's
--   them     we wait for them
--   us       a person of the team must look or decide
--   system   our AI is reading or checking
--   no       turned down, not a fit, blocked, or "not yet"
--   active   a loan is out, or nothing to do
-- LINES: id · job · pay · history · betting · loans · bills, and `other` ("To look at") only when there is something.
-- STATE of a line:
--   done · missing · checking (our AI) · person (a person must look)
--   seen     there was something to look at, and a person has said yes since
--   later    asked at a later step, or cannot be told before their money history is in
--   none     not needed for this person
--
-- No rule is written a second time: papers come from app_private.paper_states, betting, lenders and pay from
-- app_private.person_risk_facts, where they stand from app_private.person_stage, a warning's words from
-- app_private.stage_flag_words (health is never spelled out). No score is returned for anyone, only facts.
-- Undo: drop the new functions; stage_papers and my_next_step as in 20261225219000 / 20261225212000, papers_for_prescreen as
-- in 20261215250000.

-- ── 1 ── one paper row: whose move it is, and its words for the team ─────────────────────────────────────

-- theirs = missing, not enough, or a question about it is open · reading = our AI · ours = sent, a person looks · done
create or replace function app_private.paper_tone(p jsonb)
returns text
language sql
immutable
set search_path to ''
as $$
  select case
    when jsonb_array_length(case when jsonb_typeof(p -> 'ask' -> 'open') = 'array' then p -> 'ask' -> 'open' else '[]'::jsonb end) > 0 then 'theirs'
    when jsonb_typeof(p -> 'whose') = 'object' and coalesce(p -> 'whose' ->> 'who', '') = '' then 'theirs'
    when p ->> 'checking' = 'true' or p ->> 'state' = 'reading' then 'reading'
    when p ->> 'state' = 'done' then 'done'
    when p ->> 'none' = 'said' or p ->> 'cash' = 'said' then 'ours'
    when p ->> 'state' in ('missing', 'not_enough') then 'theirs'
    else 'ours' end;
$$;
revoke all on function app_private.paper_tone(jsonb) from public, anon, authenticated;

create or replace function app_private.paper_words(p jsonb)
returns text
language sql
stable
set search_path to ''
as $$
  select case app_private.paper_tone(p)
    when 'done' then 'here'
    when 'reading' then 'our AI is reading it'
    when 'ours' then case when p ->> 'cash' = 'said' then 'they say they are paid in cash'
                          when p ->> 'none' = 'said' then 'they say they have none'
                          else 'sent, nobody has looked yet' end
    else case
      when p ->> 'state' in ('done', 'waiting_team') then 'here, with a question they have not answered'
      when p ->> 'state' = 'not_enough' then case p ->> 'code'
        when 'locked_pdf' then 'a locked PDF, we need the password'
        when 'short_history' then 'only ' || coalesce((p ->> 'days') || ' days', 'part of the month')
        when 'old_history' then 'too old'
        when 'wrong_paper' then 'not the paper we asked for'
        when 'cut_off' then 'cut off'
        when 'no_money' then 'shows no money coming in'
        when 'half_month' then 'half of the month only'
        when 'short_earnings' then 'not the whole month'
        else 'could not be read' end || ', asked for again'
      else 'not here yet' end
      || coalesce(', asked ' || app_private.stage_day(app_private.stage_ts(p ->> 'asked_at')), '') end;
$$;
revoke all on function app_private.paper_words(jsonb) from public, anon, authenticated;

-- As in 20261225219000; only whose move a paper is now comes from app_private.paper_tone (the very same rule).
create or replace function app_private.stage_papers(p_user uuid, p_reason text, p_market text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v jsonb;
  v_park boolean;
begin
  if not coalesce(app_private.papers_rule_on(), false) or p_market = 'ID' then return null; end if;
  if exists (select 1 from public.paper_passes p where p.user_id = p_user and p.cancelled_at is null and now() < p.ends_at) then
    return null;
  end if;
  v_park := coalesce((select g.is_on from app_private.proof_guard_settings() g), false);
  v := app_private.papers_with_names(p_user,
         app_private.papers_with_questions(p_user, app_private.paper_states(p_user, coalesce(p_reason, ''))));
  return (
    select jsonb_build_object(
      'missing', coalesce(jsonb_agg(t.label order by t.o) filter (where t.tone = 'theirs'), '[]'::jsonb),
      'papers', coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'label', t.label) order by t.o) filter (where t.tone = 'theirs'), '[]'::jsonb),
      'reading', coalesce(jsonb_agg(t.label order by t.o) filter (where t.tone = 'reading'), '[]'::jsonb),
      'ours', coalesce(jsonb_agg(t.label order by t.o) filter (where t.tone = 'ours'), '[]'::jsonb),
      'blocks', coalesce(jsonb_agg(t.label order by t.o) filter (where t.tone = 'ours' and not v_park and not t.said), '[]'::jsonb),
      'question', coalesce(bool_or(t.asked), false))
    from (
      select o, p ->> 'id' as id, coalesce(nullif(p ->> 'label', ''), p ->> 'id', 'a paper') as label,
             coalesce(p ->> 'none' = 'said', false) or coalesce(p ->> 'cash' = 'said', false) as said,
             jsonb_array_length(case when jsonb_typeof(p -> 'ask' -> 'open') = 'array' then p -> 'ask' -> 'open' else '[]'::jsonb end) > 0 as asked,
             app_private.paper_tone(p) as tone
        from jsonb_array_elements(case when jsonb_typeof(v) = 'array' then v else '[]'::jsonb end) with ordinality x(p, o)
    ) t);
exception when others then
  raise warning 'stage_papers(%): %', p_user, sqlerrm;
  return null;
end;
$$;
revoke all on function app_private.stage_papers(uuid, text, text) from public, anon, authenticated;

-- ── 2 ── their papers ────────────────────────────────────────────────────────────────────────────────

-- What the loan is for, by a new user's money questions: the words papers_check looks for.
create or replace function app_private.prescreen_reason(p_intake jsonb)
returns text
language sql
immutable
set search_path to ''
as $$
  select concat_ws(' ',
    case p_intake -> 'purpose' ->> 'v' when 'school' then 'school fees' when 'health' then 'medicine' else p_intake -> 'purpose' ->> 'v' end,
    p_intake -> 'purpose' ->> 'other');
$$;
revoke all on function app_private.prescreen_reason(jsonb) from public, anon, authenticated;

-- {on, pass, rows: [paper_states' own row + tone, asked_at]}. For the request that waits, else the form they started, else what
-- they said the loan is for. on = false: the papers rule is off, or it is not for their market.
create or replace function app_private.person_papers(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_market text;
  v_reason text;
  v_items jsonb;
  v_asked timestamptz;
  v jsonb;
begin
  select u.market into v_market from public.users u where u.id = p_user;
  if not found or v_market = 'ID' or not coalesce(app_private.papers_rule_on(), false) then
    return jsonb_build_object('on', false, 'pass', false, 'rows', '[]'::jsonb);
  end if;
  if exists (select 1 from public.paper_passes p where p.user_id = p_user and p.cancelled_at is null and now() < p.ends_at) then
    return jsonb_build_object('on', true, 'pass', true, 'rows', '[]'::jsonb);
  end if;
  v_reason := coalesce(
    (select l.reason from public.loans l
      where l.borrower_user_id = p_user and l.loan_status::text = 'Requested' and l.funded_at is null and not coalesce(l.is_test, false)
        and l.created_at > now() - interval '7 days' order by l.created_at desc limit 1),
    (select d.reason from public.loan_request_drafts d
      where d.user_id = p_user and d.sent_at is null
        and not exists (select 1 from public.loans n where n.borrower_user_id = p_user and n.created_at >= d.updated_at)
      order by d.updated_at desc limit 1),
    (select app_private.prescreen_reason(coalesce(p.intake, p.draft_intake)) from public.pre_screenings p
      where p.user_id = p_user and p.sent_at is not null order by p.sent_at desc limit 1), '');
  select case when jsonb_typeof(k.items) = 'array' then k.items else '[]'::jsonb end, coalesce(k.sent_at, k.created_at) into v_items, v_asked
    from public.proof_requests k
   where k.user_id = p_user and k.status = 'open' and k.declined_at is null and k.expires_at > now()
   order by coalesce(k.sent_at, k.created_at) desc limit 1;
  v := app_private.papers_with_names(p_user,
         app_private.papers_with_questions(p_user, app_private.paper_states(p_user, v_reason)));
  return jsonb_build_object('on', true, 'pass', false, 'rows', coalesce((
    select jsonb_agg(jsonb_strip_nulls(x.p || jsonb_build_object(
             'tone', app_private.paper_tone(x.p),
             'asked_at', case when exists (select 1 from jsonb_array_elements(coalesce(v_items, '[]'::jsonb)) i
                                            where app_private.paper_of_item(i) = x.p ->> 'id') then v_asked end)) order by x.o)
      from jsonb_array_elements(case when jsonb_typeof(v) = 'array' then v else '[]'::jsonb end) with ordinality x(p, o)), '[]'::jsonb));
end;
$$;
revoke all on function app_private.person_papers(uuid) from public, anon, authenticated;

-- What papers_for_prescreen would ask a new user for, and nothing else: no link, no message, nothing written. It is looked at
-- before any hold (preScreeningAsk.ts), and it is the dry run of the ask.
create or replace function public.papers_look(p_pre_screening uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_user uuid;
  v_intake jsonb;
  v_states jsonb;
  v_missing jsonb;
  v_waiting jsonb;
  v_skip text;
begin
  if not app_private.papers_rule_on() then return jsonb_build_object('on', false); end if;
  select p.user_id, coalesce(p.intake, p.draft_intake) into v_user, v_intake from public.pre_screenings p where p.id = p_pre_screening;
  if v_user is null then return jsonb_build_object('on', true, 'no_account', true, 'missing', '[]'::jsonb); end if;
  if exists (select 1 from public.users u where u.id = v_user and (coalesce(u.is_test, false) or u.market is not distinct from 'ID'))
     or app_private.papers_pass(v_user) then
    return jsonb_build_object('on', true, 'missing', '[]'::jsonb);
  end if;
  v_states := app_private.paper_states(v_user, app_private.prescreen_reason(v_intake));
  select coalesce(jsonb_agg(x -> 'label' order by o) filter (where x ->> 'state' in ('missing', 'not_enough')), '[]'::jsonb),
         coalesce(jsonb_agg(x -> 'label' order by o) filter (where x ->> 'state' in ('reading', 'waiting_team')), '[]'::jsonb)
    into v_missing, v_waiting
  from jsonb_array_elements(v_states) with ordinality t(x, o);
  if jsonb_array_length(v_missing) = 0 and jsonb_array_length(v_waiting) = 0 then
    return jsonb_build_object('on', true, 'missing', '[]'::jsonb);
  end if;
  -- Nobody is asked first who was turned down, blocked or told "not now"; who is let in already is asked by the loan form.
  select case when u.loan_access_status::text = 'rejected' or u.blocked_for_good_at is not null or u.ghosted_at is not null
                   or exists (select 1 from public.intake_interviews i where i.pre_screening_id = p_pre_screening and i.not_now_until > (now() at time zone 'Asia/Manila')::date) then 'closed'
              when u.loan_access_status::text = 'approved' then 'approved' end
    into v_skip from public.users u where u.id = v_user;
  return jsonb_strip_nulls(jsonb_build_object('on', true, 'missing', v_missing, 'waiting', v_waiting,
    'asked_before', exists (select 1 from public.proof_requests p where p.pre_screening_id = p_pre_screening), 'skip', v_skip));
end;
$$;
revoke all on function public.papers_look(uuid) from public, anon, authenticated;
grant execute on function public.papers_look(uuid) to service_role;

-- As in 20261215250000: the same look, then the one link. Its answer has not changed.
create or replace function public.papers_for_prescreen(p_pre_screening uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v jsonb := public.papers_look(p_pre_screening);
  v_user uuid;
  v_intake jsonb;
  v_id uuid;
begin
  if v ->> 'on' is distinct from 'true' or v ? 'no_account'
     or (jsonb_array_length(v -> 'missing') = 0 and jsonb_array_length(coalesce(v -> 'waiting', '[]'::jsonb)) = 0) then return v; end if;
  select p.user_id, coalesce(p.intake, p.draft_intake) into v_user, v_intake from public.pre_screenings p where p.id = p_pre_screening;
  v_id := app_private.papers_ask(v_user, app_private.prescreen_reason(v_intake), p_pre_screening);
  return jsonb_build_object('on', true, 'missing', v -> 'missing', 'waiting', v -> 'waiting', 'asked', v_id is not null, 'proof_id', v_id,
    'asked_before', v_id is null and exists (select 1 from public.proof_requests p where p.pre_screening_id = p_pre_screening));
end;
$$;
revoke all on function public.papers_for_prescreen(uuid) from public, anon, authenticated;
grant execute on function public.papers_for_prescreen(uuid) to service_role;

-- ── 3 ── the checklist ───────────────────────────────────────────────────────────────────────────────

-- The line a warning belongs to, by its words (app_private.stage_flag_words: a closed list). Unknown = "To look at".
create or replace function app_private.checklist_key(p_words text)
returns text
language sql
immutable
set search_path to ''
as $$
  select case
    when p_words ~ 'betting' then 'betting'
    when p_words = 'borrowing to repay other loans' then 'loans'
    when p_words ~ '^(a bill they are months late|nothing left after)' then 'bills'
    when p_words = 'no bank or e-wallet history' then 'history'
    when p_words ~ '(income|family|relatives|small loan|does not fit them|their own business|pay it back)' then 'pay'
    when p_words ~ '(job|work)' then 'job'
    when p_words ~ '^(the name on a paper|linked to)' then 'id'
    else 'other' end;
$$;
revoke all on function app_private.checklist_key(text) from public, anon, authenticated;

-- A hold of the money questions (intakeEvaluate.ts HOLD_LABEL) in the words its flag already has. null = nothing to add: the
-- history row says it by itself.
create or replace function app_private.hold_words(p_hold text)
returns text
language sql
immutable
set search_path to ''
as $$
  select case p_hold
    when 'health' then 'a warning on their page'
    when 'unsure' then 'not sure how they will pay it back'
    when 'remit' then 'money from family'
    when 'famirreg' then 'family money that is not regular'
    when 'relatives' then 'money from other relatives'
    when 'loanloan' then 'borrowing to repay other loans'
    when 'late' then 'a bill they are months late with'
    when 'debtlate' then 'a bill they are months late with, and a debt too'
    when 'costs' then 'nothing left after rent, bills and debts'
    when 'bet' then 'betting, by their own answers'
    when 'betmiss' then 'betting, by their own answers'
    when 'no_read' then 'a proof of income we could not read'
    when 'incomplete' then 'income answers that are missing'
    when 'unproven' then 'said far more income than the proof shows'
    when 'tier1_pass' then 'low income, a person decides'
    when 'tier1_not_now' then 'low income, a person decides'
    when 'no_history' then null
    else 'a warning on their page' end;
$$;
revoke all on function app_private.hold_words(text) from public, anon, authenticated;

-- The one answer, from where they stand and what the lines say.
create or replace function app_private.checklist_answer(p_stage text, p_whose text, p_blocker text, p_lines jsonb)
returns text
language sql
immutable
set search_path to ''
as $$
  select case
    when p_stage = 'closed' then 'no'
    when p_stage = 'active' then 'active'
    when p_whose in ('them', 'system') then p_whose
    -- our own move, whatever the papers say
    when p_blocker in ('answer_not_read', 'call_no_outcome', 'call_done_no_decision', 'paper_cannot_get', 'ai_grade_failed') or p_stage in ('team_check', 'papers') then 'us'
    when p_stage = 'board' then 'ready'
    when missing > 0 then case when p_whose = 'us' then 'us' else 'them' end
    -- a call is booked: that is where a person looks
    when p_whose = 'nobody' then 'ready'
    when person > 0 then 'us'
    when checking > 0 then 'system'
    else 'ready' end
  from (select count(*) filter (where x ->> 'state' = 'missing') as missing, count(*) filter (where x ->> 'state' = 'person') as person,
               count(*) filter (where x ->> 'state' = 'checking') as checking
          from jsonb_array_elements(case when jsonb_typeof(p_lines) = 'array' then p_lines else '[]'::jsonb end) x) n;
$$;
revoke all on function app_private.checklist_answer(text, text, text, jsonb) from public, anon, authenticated;

create or replace function app_private.person_checklist(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  c_lines constant text[] := array['id', 'job', 'pay', 'history', 'betting', 'loans', 'bills', 'other'];
  c_labels constant text[] := array['ID', 'Job', 'Pay', 'Money history', 'Betting', 'Other loans', 'Bills', 'To look at'];
  s jsonb;
  v_stage text;
  v_id_ok boolean;
  v_access text;
  v_yes_at timestamptz;
  v_part boolean;
  v_graded boolean := false;
  v_grade jsonb;
  v_holds jsonb;
  v_flags jsonb;
  v_team text;
  v_score numeric;
  v_bar numeric;
  g jsonb := '{}'::jsonb;       -- goal → result
  f jsonb := '{}'::jsonb;       -- person_risk_facts
  pp jsonb;
  v_rows jsonb;
  v_pass boolean;
  v_warn jsonb := '{}'::jsonb;  -- line → [words] a person must look at
  v_seen jsonb := '{}'::jsonb;  -- line → [words] a person has said yes to since
  v_lines jsonb := '[]'::jsonb;
  v_missing jsonb;
  k text;
  r record;
  v_state text;
  v_text text;
  v_worst text;
  v_parts text[];
  v_words text[];
  v_history_done boolean;
begin
  s := app_private.person_stage(p_user);
  if s is null or jsonb_typeof(s) <> 'object' then return null; end if;
  v_stage := s ->> 'stage';
  -- Nothing to tick yet, or nothing left to tick.
  if v_stage in ('signup', 'contact', 'interview_start', 'interview_open', 'active', 'closed') then
    return jsonb_build_object('answer', app_private.checklist_answer(v_stage, s ->> 'whose', s ->> 'blocker', '[]'::jsonb),
      'line', app_private.stage_team_line(s), 'stage', v_stage, 'whose', s ->> 'whose', 'blocker', s ->> 'blocker', 'lines', '[]'::jsonb, 'missing', '[]'::jsonb);
  end if;
  -- is_world_id is a word too, never empty: only 'ACTIVE' counts.
  select coalesce(u.is_didit::text = 'ACTIVE' or u.is_world_id::text = 'ACTIVE', false), u.loan_access_status::text,
         case when u.loan_access_status::text = 'approved' then coalesce(u.loan_access_approved_at, u.created_at) end into v_id_ok, v_access, v_yes_at
    from public.users u where u.id = p_user;
  select true, p.grade, p.intake_result -> 'holds', p.auto_check -> 'flags', p.team_decision,
         -- Only a person's yes: the automatic one has looked at nobody.
         greatest(v_yes_at, case when p.team_decision = 'good' and coalesce(p.team_decided_by, '') !~* '^(ai|auto)\M' then p.team_decided_at end),
         case when p.asks -> '_loop' ->> 'score' ~ '^\d+(\.\d+)?$' then (p.asks -> '_loop' ->> 'score')::numeric else p.score end
    into v_graded, v_grade, v_holds, v_flags, v_team, v_yes_at, v_score
    from public.pre_screenings p where p.user_id = p_user and p.graded_at is not null order by p.sent_at desc nulls last, p.created_at desc limit 1;
  if not found then
    v_graded := false;
    select case when u.loan_access_status::text = 'approved' then coalesce(u.loan_access_approved_at, u.created_at) end into v_yes_at from public.users u where u.id = p_user;
  end if;
  -- The automatic yes needs this much (preScreeningAsk.ts goodBarOf). Under it a person decides; the number itself is never said.
  select case when btrim(t.value) ~ '^\d{1,3}$' then btrim(t.value)::numeric end into v_bar from public.telegram_bot_settings t where t.key = 'prescreen_auto_good_at';

  begin
    f := coalesce(app_private.person_risk_facts(p_user), '{}'::jsonb);
  exception when others then
    raise warning 'person_checklist(%) facts: %', p_user, sqlerrm;
  end;
  begin
    pp := app_private.person_papers(p_user);
  exception when others then
    raise warning 'person_checklist(%) papers: %', p_user, sqlerrm;
  end;
  v_rows := coalesce(pp -> 'rows', '[]'::jsonb);
  v_pass := coalesce((pp ->> 'pass')::boolean, false);
  v_history_done := exists (select 1 from jsonb_array_elements(v_rows) x where x ->> 'id' = 'papers_history' and x ->> 'tone' = 'done')
    or (not exists (select 1 from jsonb_array_elements(v_rows) x where x ->> 'id' = 'papers_history') and coalesce((f -> 'pay' ->> 'history')::boolean, false));
  v_part := not v_history_done and coalesce((f -> 'pay' ->> 'history')::boolean, false);
  select coalesce(jsonb_object_agg(x ->> 'goal', x ->> 'result'), '{}'::jsonb) into g
    from jsonb_array_elements(case when jsonb_typeof(v_grade -> 'goal_check' -> 'goals') = 'array' then v_grade -> 'goal_check' -> 'goals' else '[]'::jsonb end) x
   where x ->> 'goal' is not null;

  -- What a person must look at, each on its own line, each once. Once a person has said yes with it in front of them it is
  -- "seen"; what came in after that yes is new again.
  for r in
    select distinct on (key, words) key, words, coalesce(v_yes_at >= came, false) as seen from (
      select app_private.checklist_key(z.words) as key, z.words, z.o, '-infinity'::timestamptz as came from (
        select app_private.stage_flag_words(x) as words, o from jsonb_array_elements_text(case when jsonb_typeof(v_flags) = 'array' then v_flags else '[]'::jsonb end) with ordinality t(x, o)
         where x !~ '^income questions:'
        union all
        select app_private.hold_words(x), 100 + o from jsonb_array_elements_text(case when jsonb_typeof(v_holds) = 'array' then v_holds else '[]'::jsonb end) with ordinality t(x, o)
      ) z where z.words is not null
      union all
      select e.key, e.words, 200, e.came from (values
        ('id', 'two things about who they are do not match', g ->> 'who' = 'contradicted', '-infinity'::timestamptz),
        ('job', 'two things about their work do not match', g ->> 'work' = 'contradicted', '-infinity'),
        ('pay', 'two things about their pay do not match', g ->> 'income' = 'contradicted', '-infinity'),
        ('history', 'two things about their money do not match', g ->> 'spending' = 'contradicted', '-infinity'),
        ('pay', 'something on a payslip does not add up', f -> 'pay' -> 'payslip' ? 'wrong', app_private.stage_ts(f -> 'pay' -> 'payslip' ->> 'sent')),
        ('betting', 'betting seen in what they sent', jsonb_typeof(f -> 'finds' -> 'betting') = 'array', app_private.stage_ts(f -> 'finds' -> 'betting' -> 0 ->> 'at')),
        ('other', 'weak answers in the interview', v_graded and v_score < coalesce(v_bar, 80) and v_team is null, '-infinity')
      ) e(key, words, there, came) where e.there
    ) a order by key, words, o
  loop
    if r.seen then v_seen := jsonb_set(v_seen, array[r.key], coalesce(v_seen -> r.key, '[]'::jsonb) || to_jsonb(r.words));
    else v_warn := jsonb_set(v_warn, array[r.key], coalesce(v_warn -> r.key, '[]'::jsonb) || to_jsonb(r.words)); end if;
  end loop;

  for n in 1 .. array_length(c_lines, 1) loop
    k := c_lines[n];
    v_worst := null; v_parts := '{}'; v_state := null; v_text := null;
    -- Their papers of this line, by the loan form's own check.
    for r in
      select x, x ->> 'tone' as tone, app_private.stage_list(jsonb_build_array(coalesce(nullif(x ->> 'label', ''), 'a paper'))) as label, app_private.paper_words(x) as words
        from jsonb_array_elements(v_rows) with ordinality t(x, o)
       where k = case x ->> 'id' when 'papers_history' then 'history' when 'papers_payslips' then 'pay' when 'papers_pay_lands' then 'pay'
                   when 'papers_gscore' then 'loans' when 'papers_bill' then 'bills' when 'papers_electric' then 'bills' else 'other' end
       order by o
    loop
      v_state := case r.tone when 'theirs' then 'missing' when 'reading' then 'checking' when 'ours' then 'person' else 'done' end;
      if v_worst is null or array_position(array['missing', 'checking', 'person', 'done'], v_state) < array_position(array['missing', 'checking', 'person', 'done'], v_worst) then
        v_worst := v_state;
      end if;
      v_parts := v_parts || case when k = 'history' then r.words else r.label || ': ' || r.words end;
    end loop;
    v_state := v_worst;

    if k = 'id' then
      if v_id_ok then v_state := 'done'; v_parts := array['checked'];
      elsif v_access is not distinct from 'approved' then v_state := 'missing'; v_parts := array['not checked yet, the loan form asks for it'];
      else v_state := 'later'; v_parts := array['checked on the loan form']; end if;
    elsif k = 'job' then
      if g ->> 'work' = 'proven' then v_state := 'done'; v_parts := array['shown by what they sent'];
      elsif f -> 'pay' -> 'payslip' ? 'employer' then v_state := 'done'; v_parts := array['on their payslip'];
      elsif exists (select 1 from jsonb_array_elements(v_rows) x where x ->> 'id' = 'papers_payslips' and x ->> 'tone' = 'done') then v_state := 'done'; v_parts := array['shown by their pay papers'];
      elsif exists (select 1 from jsonb_array_elements(v_rows) x where x ->> 'id' = 'papers_payslips') then v_state := 'later'; v_parts := array['only what they told us, their pay papers will show it'];
      else v_state := 'none'; v_parts := array['only what they told us']; end if;
    elsif k = 'pay' then
      if v_state is null then
        if coalesce((f -> 'pay' ->> 'proven')::boolean, false) then v_state := 'done'; v_parts := array['shown by what they sent'];
        else v_state := 'none'; v_parts := array['no pay paper needed']; end if;
      elsif v_state = 'done' and f -> 'pay' ? 'landed' then v_parts := v_parts || 'seen arriving in their account'::text;
      end if;
    elsif k = 'history' then
      if v_state is null then
        if v_history_done then v_state := 'done'; v_parts := array['here'];
        else v_state := 'none'; v_parts := array[case when v_pass then 'let go on without it' else 'not asked for' end]; end if;
      elsif v_part and v_parts[1] ~ '^not here yet' then v_parts[1] := replace(v_parts[1], 'not here yet', 'part of one is here, not the whole last month');
      end if;
    elsif k = 'betting' then
      if v_history_done then v_state := 'done'; v_parts := array['none seen'];
      else v_state := 'later'; v_parts := array[case when v_part then 'none seen so far, the whole month is not here' else 'we can tell once their money history is here' end]; end if;
    elsif k = 'loans' then
      if jsonb_typeof(f -> 'finds' -> 'lenders') = 'array' then
        v_parts := array[(select string_agg(a, ', ') from jsonb_array_elements_text(f -> 'finds' -> 'lenders') a) || ' seen'] || v_parts;
        v_state := coalesce(v_state, 'done');
      elsif v_state is null then
        if v_history_done then v_state := 'done'; v_parts := array['none seen'];
        else v_state := 'later'; v_parts := array['we can tell once their money history is here']; end if;
      end if;
    elsif k = 'bills' then
      if v_state is null then v_state := 'none'; v_parts := array['no bill asked for yet']; end if;
    end if;

    -- A person's look comes after what is still missing or being read: those come first, and may settle it.
    v_words := array(select jsonb_array_elements_text(coalesce(v_warn -> k, '[]'::jsonb)));
    if cardinality(v_words) > 0 or v_seen ? k then
      if k = 'betting' or v_state in ('done', 'none', 'later') then v_parts := '{}'; end if;
      if v_state is null or v_state not in ('missing', 'checking', 'person') then v_state := case when cardinality(v_words) > 0 then 'person' else 'seen' end; end if;
      v_parts := v_parts || v_words;
      if v_seen ? k then
        v_parts := v_parts || ((select string_agg(x, '; ') from jsonb_array_elements_text(v_seen -> k) x) || ' (a person has said yes since)');
      end if;
    end if;
    if k = 'other' and v_state is null then continue; end if;
    v_lines := v_lines || jsonb_build_object('key', k, 'label', c_labels[n], 'state', v_state, 'text', array_to_string(v_parts, '; '));
  end loop;

  select coalesce(jsonb_agg(app_private.stage_list(jsonb_build_array(x -> 'label')) order by o), '[]'::jsonb) into v_missing
    from jsonb_array_elements(v_rows) with ordinality t(x, o) where x ->> 'tone' = 'theirs';
  return jsonb_build_object('answer', app_private.checklist_answer(v_stage, s ->> 'whose', s ->> 'blocker', v_lines),
    'line', app_private.stage_team_line(s), 'stage', v_stage, 'whose', s ->> 'whose', 'blocker', s ->> 'blocker', 'lines', v_lines, 'missing', v_missing);
end;
$$;
revoke all on function app_private.person_checklist(uuid) from public, anon, authenticated;

create or replace function public.admin_person_checklist(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  if coalesce((select auth.role()), '') <> 'service_role' and not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return app_private.person_checklist(p_user);
end;
$$;
revoke all on function public.admin_person_checklist(uuid) from public, anon;
grant execute on function public.admin_person_checklist(uuid) to authenticated, service_role;
comment on function public.admin_person_checklist(uuid) is
  'One person''s checklist for the team: ready / them / us / system / no, and a line each for ID, job, pay, history, betting, loans, bills. Facts only.';

-- ── 4 ── the borrower's own Home card ────────────────────────────────────────────────────────────────
-- As in 20261225212000, plus `have` just before the end.
create or replace function public.my_next_step()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_off constant jsonb := jsonb_build_object('on', false);
  v_uid uuid := auth.uid();
  v_call timestamptz;
  v_outcome text;
  v_access text;
  v_retry timestamptz;
  v_closed text;
  v_blocker text;
  v_held boolean := false;
  v_has_draft boolean := false;
  v_resume boolean := false;
  v_request uuid;
  v_hold text;
  v_past_due boolean;
  v_gated boolean;
  v_on_request boolean;
  v_asked_again boolean := false;
  s jsonb;
  v_stage text;
  v_whose text;
  v_since timestamptz;
  v_step text;
  v_info jsonb;
  v_items jsonb := '[]'::jsonb;
  v_have jsonb := '[]'::jsonb;
  v_token text;
  v_locked_doc boolean := false;
  v_link text;
  v_amount numeric;
  v_usual integer;
  v_done text;
  v_total text;
begin
  if v_uid is null or not app_private.next_step_card_on() then return v_off; end if;
  select u.video_call_starts_at, u.video_call_outcome, u.loan_access_status::text, u.loan_access_retry_at
    into v_call, v_outcome, v_access, v_retry from public.users u
    where u.id = v_uid and not coalesce(u.is_test, false) and u.market is distinct from 'ID';
  if not found then return v_off; end if;

  -- The one source of truth. Not there yet, or it failed: no card (the handler at the end).
  s := app_private.person_stage(v_uid);
  if s is null or jsonb_typeof(s) <> 'object' then return v_off; end if;
  v_stage := s->>'stage';
  v_whose := case when s->>'whose' in ('them', 'us', 'system', 'nobody') then s->>'whose' end;
  begin
    v_since := (s->>'since')::timestamptz;
  exception when others then
    v_since := null;
  end;
  -- A stage this function has no words for: no card rather than a wrong one.
  if v_stage is null or v_stage not in ('signup', 'contact', 'interview_start', 'interview_open', 'grading', 'decision',
       'asked', 'book_call', 'call', 'form', 'papers', 'team_check', 'board', 'active', 'closed') then
    return v_off;
  end if;
  -- Turned down keeps the closed words. person_stage says "answer_not_read" only for a link our team made after its last
  -- yes or no; their open link from after the no is looked up here (public.my_info_needed is empty for them).
  if v_access = 'rejected' and v_stage <> 'active' and not (v_stage = 'decision' and s->>'blocker' = 'answer_not_read') then
    select 'asked', 'them', coalesce(k.sent_at, k.created_at), k.token,
           -- sent back with "one more thing": the note says what, as in public.my_info_needed
           case when k.review = 'ask_again' and coalesce(k.review_note, '') <> ''
                then jsonb_build_array(jsonb_build_object('label', 'One more thing for our team', 'kind', null, 'hint', left(k.review_note, 400)))
                else (select jsonb_agg(jsonb_build_object('label', left(i->>'label', 120), 'kind', i->>'kind', 'hint', left(i->>'hint', 400)) order by o)
              from jsonb_array_elements(case when jsonb_typeof(k.items) = 'array' then k.items else '[]'::jsonb end) with ordinality t(i, o)
             where coalesce(i->>'label', '') <> '') end
      into v_stage, v_whose, v_since, v_token, v_items
      from (select * from public.proof_requests p where p.user_id = v_uid order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1) k
     where k.status = 'open' and k.expires_at > now()
       and k.created_at > (select max(e.created_at) from public.state_events e
                            where e.user_id = v_uid and e.kind = 'loan_access' and e.to_state = 'rejected');
    v_asked_again := found and v_items is not null;
    if not v_asked_again then
      v_stage := 'closed'; v_whose := 'nobody'; v_token := null; v_items := '[]'::jsonb;
    end if;
  end if;
  if v_asked_again then
    return jsonb_strip_nulls(jsonb_build_object('on', true, 'stage', v_stage, 'whose', v_whose, 'step', 'answer_again',
      'since', v_since, 'link', '/proof/' || v_token)) || jsonb_build_object('items', v_items);
  end if;
  -- Funded or nothing to do: no card.
  if v_stage = 'active' then
    return jsonb_build_object('on', true, 'stage', v_stage, 'whose', v_whose, 'step', null);
  end if;
  -- Closed: the kind closed words, chosen from their own loans as closedWords.ts does (repaid / owing / old_loan /
  -- applied), and the day they can ask again when it is closed only for now. Never why. Blocked some other way: no card.
  if v_stage = 'closed' then
    if v_access is distinct from 'rejected' then
      return jsonb_build_object('on', true, 'stage', v_stage, 'whose', v_whose, 'step', null);
    end if;
    select case when coalesce(bool_or(l.repayment_status is distinct from 'Paid' and l.offplatform_settled_at is null), false) then 'owing'
                when coalesce(bool_or(l.repayment_status = 'Paid'), false) then 'repaid'
                else 'applied' end
      into v_closed
      from public.loans l
     where l.borrower_user_id = v_uid and l.loan_status = 'Lent' and l.refunded_at is null;
    -- An old loan still being paid off: never "you don't owe us anything", never "thank you for applying".
    if v_closed <> 'owing' and app_private.old_loan_left(v_uid) > 0 then v_closed := 'old_loan'; end if;
    return jsonb_strip_nulls(jsonb_build_object('on', true, 'stage', v_stage, 'whose', v_whose, 'step', 'closed',
      'closed_kind', v_closed, 'retry_at', case when v_retry > now() then v_retry end));
  end if;

  -- Their newest request that is not funded.
  select l.id, l.loan_amount, case when l.on_hold_since is not null then coalesce(l.on_hold_reason, '') end,
         coalesce(app_private.loan_past_due_at(l) <= now(), false)
    into v_request, v_amount, v_hold, v_past_due from public.loans l
   where l.borrower_user_id = v_uid and l.loan_status = 'Requested' and l.funded_at is null and not coalesce(l.is_test, false)
     -- after 7 days it has run out: not sent, not held, not on the board
     and l.created_at > now() - interval '7 days'
   order by l.created_at desc limit 1;
  -- Our team keeps the first two to itself (src/lib/borrowerCreditUsage.ts QUIET_HOLDS): the very same answer as "nothing
  -- to say", so home stays as it was and nothing here hints at it. not_sent: the request check stopped it, and the board
  -- and our message say so; public.my_request_status is silent for it too.
  if v_hold in ('team_hidden', 'risk_stop', 'not_sent') then
    return jsonb_build_object('on', true, 'stage', 'active', 'whose', 'nobody', 'step', null);
  end if;
  -- Its due day is over: no lender can see or fund it any more.
  if v_past_due then v_request := null; v_hold := null; v_amount := null; end if;
  v_held := v_hold is not null;
  -- An unsent one ("Your request" can take them straight back into it only when it stopped at the papers or the video
  -- answers, for 7 days: public.my_request_status).
  if v_request is null then
    select true, d.stopped_at in ('papers', 'video_answers') and d.updated_at > now() - interval '7 days', d.amount
      into v_has_draft, v_resume, v_amount
      from public.loan_request_drafts d where d.user_id = v_uid and d.sent_at is null and d.amount > 0
       and not exists (select 1 from public.loans n where n.borrower_user_id = v_uid and n.created_at >= d.updated_at)
      order by d.updated_at desc limit 1;
    v_has_draft := coalesce(v_has_draft, false);
    v_resume := coalesce(v_resume, false);
  end if;

  -- They answered a link from after our last yes or no and nobody has read it. After a no (or "ghosted") that is all we can
  -- say. After a yes their own next step has not changed: the call, or the loan form. Anything else: no card.
  if v_stage = 'decision' and s->>'blocker' = 'answer_not_read' then
    case s->'detail'->>'after'
      when 'rejected' then null;
      when 'ghosted' then null;
      when 'good' then
        v_stage := case when v_call is null and v_outcome is null then 'book_call' else 'call' end;
        v_whose := 'nobody';
        v_since := coalesce(v_call, v_since);
      when 'approved' then v_stage := 'form'; v_whose := 'them';
      else return jsonb_build_object('on', true, 'stage', v_stage, 'whose', v_whose, 'step', null);
    end case;
  end if;

  -- What we wait for from them, by name: the same list their screens already show (an open proof link, a locked PDF).
  -- They told us they can't get any of it: our turn, and nothing is asked for again.
  if v_stage in ('asked', 'papers', 'decision', 'team_check') and s->>'blocker' is distinct from 'paper_cannot_get' then
    v_info := public.my_info_needed();
    v_items := coalesce((
      select jsonb_agg(jsonb_build_object('label', left(i->>'label', 120), 'kind', i->>'kind', 'hint', left(i->>'hint', 400)) order by o)
        from jsonb_array_elements(case when jsonb_typeof(v_info->'items') = 'array' then v_info->'items' else '[]'::jsonb end)
             with ordinality t(i, o)
       where coalesce(i->>'label', '') <> ''), '[]'::jsonb);
    v_token := coalesce(nullif(v_info->>'token', ''), nullif(v_info->'locked_link'->>'token', ''));
    v_locked_doc := jsonb_typeof(v_info->'locked') = 'object';
    if jsonb_typeof(v_info->'locked_link') = 'object' or v_locked_doc then
      v_items := v_items || jsonb_build_array(jsonb_build_object('label', 'Your PDF password', 'kind', 'pdf_password', 'hint', null));
    end if;
    -- No link and no locked PDF: the papers still missing, by the names the loan form uses.
    if v_stage = 'papers' and v_whose = 'them' and jsonb_array_length(v_items) = 0 then
      v_items := coalesce((
        select jsonb_agg(jsonb_build_object('label', left(t.x, 120), 'kind', 'paper', 'hint', null) order by t.o)
          from jsonb_array_elements_text(case when jsonb_typeof(s->'detail'->'missing') = 'array' then s->'detail'->'missing' else '[]'::jsonb end)
               with ordinality t(x, o)
         where coalesce(t.x, '') <> '' and t.o <= 30), '[]'::jsonb);
    end if;
  end if;

  v_step := case when s->>'blocker' = 'paper_cannot_get' then 'cannot_get' else case v_stage
    when 'signup' then 'finish_signup'
    when 'contact' then 'connect'
    when 'interview_start' then 'start_interview'
    -- Nothing answered yet, or left over 20 hours ago (public.pre_screening_start_base makes a new one then): "finish" and
    -- a count of what is done would not be true.
    when 'interview_open' then case
      when s->>'blocker' = 'nothing_answered' then 'start_interview'
      when exists (select 1 from public.pre_screenings p
                    where p.user_id = v_uid and p.status = 'open' and p.created_at > now() - interval '20 hours') then 'finish_interview'
      else 'start_interview' end
    when 'grading' then 'reading'
    -- Our team has not decided, and something of theirs is still open: their turn.
    when 'decision' then case when s->>'blocker' = 'answer_not_read' then 'answers_in' when jsonb_array_length(v_items) > 0 then 'answer' else 'reading' end
    when 'asked' then case when jsonb_array_length(v_items) > 0 then 'answer' else 'answer_chat' end
    when 'book_call' then case when v_outcome = 'no_show' then 'rebook_call' else 'book_call' end
    when 'call' then case
      -- Booked and not over (a call takes 15 minutes; the app's own call screen keeps "Join" for 30).
      when v_call is not null and v_call > now() - interval '30 minutes' then 'call_booked'
      when v_outcome = 'no_show' then 'rebook_call'
      -- An older call is over and a new one is needed (a request waits for it).
      when s->>'blocker' in ('call_not_booked', 'call_slot_released') then 'book_call'
      when v_outcome = 'attended' then 'call_done'
      when v_call is null then 'book_call'
      -- The time has passed and nobody has written down if they joined: never "thanks for joining", never "we missed you".
      -- For a day that is ours to sort out. After it, waiting brings nothing: they pick a new time.
      when v_call < now() - interval '1 day' and coalesce(v_access, 'none') not in ('pending', 'approved') then 'call_again'
      else 'call_over' end
    -- A request they started and did not send, stopped on any step, however long ago.
    -- Their last request ran out. Not approved = the form would not take a new one: no card, the screens as before.
    when 'form' then case
      when s->>'blocker' = 'request_expired' and v_access is distinct from 'approved' then null
      when v_has_draft then 'finish_request'
      when s->>'blocker' = 'request_expired' then 'request_ended'
      else 'request' end
    when 'papers' then case
      when jsonb_array_length(v_items) = 0 and v_whose is distinct from 'them' then 'papers_check'
      when v_token is not null or v_locked_doc then 'send_papers'
      -- The papers belong to a form they left before its papers step: the form comes first, the papers are named.
      when v_has_draft and not v_resume then 'finish_request'
      else 'send_papers' end
    -- Held for our team, and something of theirs is still open: their turn.
    when 'team_check' then case when jsonb_array_length(v_items) > 0 then 'send_papers' else 'team_check' end
    when 'board' then 'on_board'
  end end;
  -- No request younger than 7 days with its due day ahead: nothing is with our team or on the board, whatever the stage says.
  if v_request is null and (v_step in ('team_check', 'on_board') or s->'detail' ? 'request_id') then v_step := null; end if;

  -- Through the gate (approved, ID checked, or a loan before): the sign-up, interview and booking pages send them on to the
  -- loan form, so none of those is a step of theirs. The call a request of theirs waits for is booked on the request itself.
  v_gated := coalesce(public.needs_pre_kyc_gate(v_uid), false);
  v_on_request := v_request is not null and not v_gated;
  if not v_gated and v_request is null and v_step in ('finish_signup', 'connect', 'start_interview', 'finish_interview',
       'book_call', 'rebook_call', 'call_again', 'call_booked', 'call_over', 'call_done') then
    v_step := null;
  end if;

  -- While our team holds their request (whatever the reason), the card never says moo-lenders can see it.
  if v_step = 'on_board' and v_held then v_step := 'team_check'; v_whose := 'us'; end if;
  if v_step in ('call_over', 'call_done', 'cannot_get') then v_whose := 'us'; end if;
  if v_step in ('book_call', 'rebook_call', 'call_again') then v_whose := 'them'; end if;

  -- person_stage said "our move", and their own screens show something still open for them: the card says the same
  -- as those screens (their turn), and so does `whose`.
  if v_stage in ('decision', 'team_check', 'papers') and v_step in ('answer', 'send_papers') then v_whose := 'them'; end if;

  if v_step not in ('send_papers', 'papers_check', 'finish_request', 'team_check', 'on_board')
     and not (v_step = 'cannot_get' and v_stage = 'papers') then
    v_amount := null;
  end if;

  v_link := case v_step
    when 'finish_signup' then '/continue?via=next_step'
    when 'connect' then '/onboarding/connect'
    when 'start_interview' then '/screen'
    when 'finish_interview' then '/screen'
    when 'answer' then case when v_token is not null then '/proof/' || v_token when v_locked_doc then '/documents?again=1' else '/screen' end
    -- Asked in the chat: the app opens Messenger (its own help link).
    when 'answer_chat' then 'messenger'
    -- A request of theirs waits for the call: the booking is on the request itself. Everyone else: the onboarding page, with
    -- no step named, so it asks what is still missing first and opens the calendar when nothing is.
    when 'book_call' then case when v_on_request then '/request-board?highlight=' || v_request else '/onboarding/connect' end
    when 'rebook_call' then case when v_on_request then '/request-board?highlight=' || v_request else '/onboarding/connect' end
    when 'call_again' then case when v_on_request then '/request-board?highlight=' || v_request else '/onboarding/connect' end
    when 'call_booked' then case when v_on_request then '/request-board?highlight=' || v_request else '/onboarding/connect' end
    when 'request' then '/request-board?applyLoan=1'
    when 'request_ended' then '/request-board?applyLoan=1'
    when 'finish_request' then '/request-board?applyLoan=1'
    when 'send_papers' then case
      when v_token is not null then '/proof/' || v_token
      when v_locked_doc then '/documents?again=1'
      when v_resume then '/request-board?continue=1'
      else '/documents?again=1' end
  end;

  -- "Usually within N days": measured, never promised. Interviews sent 2 to 30 days ago, from sent to our team's
  -- decision (still waiting = counted as waiting until now), 75th percentile, rounded up to whole days.
  -- Too few to tell, or over 5 days: no number, and the card says nothing about time.
  if v_step = 'reading' then
    select case when count(*) >= 10 then
             greatest(1, ceil(percentile_cont(0.75) within group (
               order by extract(epoch from (coalesce(p.team_decided_at, now()) - p.sent_at)) / 86400.0))::integer) end
      into v_usual
      from public.pre_screenings p join public.users x on x.id = p.user_id
     where p.sent_at > now() - interval '30 days' and p.sent_at < now() - interval '2 days'
       and not coalesce(x.is_test, false);
    if v_usual > 5 then v_usual := null; end if;
  end if;

  -- How far they are in the interview, only as two small whole numbers (never free text from person_stage), and only
  -- while its first questions are open: after them comes a part with no count, and "8 of 8" would read as done.
  if v_step = 'finish_interview' and s->'detail'->>'part' = 'questions' then
    v_done := s->'detail'->>'answered';
    v_total := s->'detail'->>'total';
    if v_done ~ '^\d{1,2}$' and v_total ~ '^\d{1,2}$' then
      if v_done::integer = 0 or v_done::integer >= v_total::integer then
        v_done := null;
      end if;
    else
      v_done := null;
    end if;
  end if;

  -- Next to what is still missing: their own papers we have, and the ones we are checking, by the loan form's own check and
  -- names (app_private.person_papers). Never why one waits. Left out when the card asks for that same paper again.
  if v_step in ('answer', 'send_papers', 'finish_request', 'papers_check', 'reading', 'team_check') then
    begin
      select coalesce(jsonb_agg(jsonb_build_object('label', left(x ->> 'label', 120), 'state', case when x ->> 'tone' = 'done' then 'done' else 'checking' end) order by o), '[]'::jsonb)
        into v_have
        from jsonb_array_elements(app_private.person_papers(v_uid) -> 'rows') with ordinality t(x, o)
       where x ->> 'tone' in ('done', 'reading', 'ours') and coalesce(x ->> 'label', '') <> ''
         and not exists (select 1 from jsonb_array_elements(v_items) i where i ->> 'label' = x ->> 'label');
    exception when others then
      v_have := '[]'::jsonb;
    end;
  end if;

  -- For our own measuring only (PostHog): their own missing step, never a reason of ours.
  if s->>'whose' = 'them' and v_whose = 'them' and s->>'blocker' ~ '^[a-z0-9_]{1,40}$'
     and s->>'blocker' !~ '(^|_)(risk|fraud|scam|flag|flags|flagged|hidden|block|blocked|gamble|gambling|bet|bets|betting|linked|mule|fake|dup|duplicate|ban|banned|stop|reject|rejected|decline|declined|score|bad|hold|held)(_|$)' then
    v_blocker := s->>'blocker';
  end if;

  return jsonb_strip_nulls(jsonb_build_object(
    'on', true, 'stage', v_stage, 'whose', v_whose, 'step', v_step, 'since', v_since, 'blocker', v_blocker,
    'call_at', case when v_step = 'call_booked' then v_call end,
    'amount', v_amount, 'link', v_link, 'usual_days', v_usual,
    'progress', case when v_done is not null then jsonb_build_object('done', v_done::integer, 'total', v_total::integer) end))
    || jsonb_build_object('items', case when v_step in ('answer', 'send_papers', 'finish_request') then v_items else '[]'::jsonb end, 'have', v_have);
exception when others then
  -- person_stage not deployed yet, or anything above failed: the home screen must never break over this card.
  return jsonb_build_object('on', false);
end;
$$;
revoke all on function public.my_next_step() from public, anon;
grant execute on function public.my_next_step() to authenticated;
