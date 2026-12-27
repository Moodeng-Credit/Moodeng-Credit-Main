-- Approve for loan, no call (George, 2026-12-27: "if they submit everything and it looks good, they just get funding, no
-- need for a call"). A call is for people with something to talk about.
--
-- 1. One test, "all clean", on top of the checklist the team already sees (person_checklist, 20261226000000): every line is
--    done, and none of our other checks has anything open. The ID may still come (the loan form asks for it) and a bill may
--    be "not asked for". Whatever could not be read or checked is not clean. "A person has said yes since" is not clean
--    either: that yes was for a call, and the call is where it is talked about.
-- 2. The checklist: "a proof of income we could not read" goes away once a pay paper that we could read is here.
-- 3. When somebody was told about it (loan_offer_at) and who was approved without a call (loan_no_call_at, loan_no_call_by),
--    so loans with and without a call can be compared later.
-- It decides nothing: a person of the team presses the button.

alter table public.pre_screenings
  add column if not exists loan_check_at timestamptz,
  add column if not exists loan_offer_at timestamptz,
  add column if not exists loan_no_call_at timestamptz,
  add column if not exists loan_no_call_by text;
comment on column public.pre_screenings.loan_check_at is 'Our check for warnings was last started for the loan without a call. One that failed waits 3 hours.';
comment on column public.pre_screenings.loan_offer_at is 'The team was told once: everything is in and nothing is odd, they can approve for a loan without a call.';
comment on column public.pre_screenings.loan_no_call_at is 'Approved for a loan without a call.';
comment on column public.pre_screenings.loan_no_call_by is 'Who approved them for a loan without a call.';

-- As in 20261226000000, with v_pay_read.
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
  v_pay_read boolean;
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
  -- The interview's "could not be read" is said once and never taken back. A pay paper that is here and read since settles it.
  v_pay_read := exists (select 1 from jsonb_array_elements(v_rows) x where x ->> 'id' = 'papers_payslips' and x ->> 'tone' = 'done')
    or coalesce((f -> 'pay' ->> 'proven')::boolean, false);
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
         where not (x = 'no_read' and v_pay_read)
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

-- {"clean": true} or {"clean": false, "why": "...", "needs_check": true}. needs_check = everything else is clean, only our own
-- check for warnings has not run since their newest paper: the 30-minute run does that one first (loanOffer.ts).
create or replace function app_private.clean_for_loan(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  u public.users;
  s public.pre_screenings;
  c jsonb;
  p jsonb;
  v jsonb;
  v_why text;
  v_checked timestamptz;
  v_newest timestamptz;
begin
  select * into u from public.users x where x.id = p_user;
  if not found or coalesce(u.market, 'PH') <> 'PH' or coalesce(u.loan_access_status::text, 'none') in ('approved', 'rejected') then
    return jsonb_build_object('clean', false, 'why', 'there is no yes or no to give');
  end if;
  -- The one the checklist reads.
  select * into s from public.pre_screenings x where x.user_id = p_user and x.graded_at is not null
   order by x.sent_at desc nulls last, x.created_at desc limit 1;
  if not found or s.team_decision = 'not_fit' then
    return jsonb_build_object('clean', false, 'why', 'there is no yes or no to give');
  end if;
  if exists (select 1 from public.linked_account_alerts a where a.user_id = p_user and a.hold_at is not null and a.hold_released_at is null) then
    return jsonb_build_object('clean', false, 'why', 'on hold, one borrower per home');
  end if;

  c := app_private.person_checklist(p_user);
  -- Our yes or no, or a yes for a call with no time picked. A booked call stays.
  if c is null or not coalesce((c ->> 'stage' = 'decision' and c ->> 'blocker' = 'team_decision') or c ->> 'stage' = 'book_call', false) then
    return jsonb_build_object('clean', false, 'why', coalesce(nullif(c ->> 'line', ''), 'they are at another step'));
  end if;
  select (x ->> 'label') || ': ' || (x ->> 'text') into v_why
    from jsonb_array_elements(c -> 'lines') with ordinality t(x, o)
   where x ->> 'state' <> 'done' and not (x ->> 'key' = 'id' and x ->> 'state' = 'later') and not (x ->> 'key' = 'bills' and x ->> 'state' = 'none')
   order by array_position(array['missing', 'person', 'checking'], x ->> 'state') nulls last, o limit 1;
  if v_why is not null then return jsonb_build_object('clean', false, 'why', v_why); end if;
  if (select count(distinct x ->> 'key') from jsonb_array_elements(c -> 'lines') x where x ->> 'key' in ('id', 'job', 'pay', 'history', 'betting', 'loans', 'bills')) < 7 then
    return jsonb_build_object('clean', false, 'why', 'their papers could not be checked just now');
  end if;

  -- The checklist goes on when one of its reads breaks. Here a broken read is never "nothing found".
  p := app_private.person_papers(p_user);
  v := app_private.person_risk_facts(p_user);
  if p is null or not coalesce((p ->> 'on')::boolean, false) or coalesce((p ->> 'pass')::boolean, false)
     or not exists (select 1 from jsonb_array_elements(p -> 'rows') x where x ->> 'id' = 'papers_history')
     or exists (select 1 from jsonb_array_elements(p -> 'rows') x where x ->> 'tone' is distinct from 'done')
     or v is null or v -> 'errors' is distinct from '[]'::jsonb then
    return jsonb_build_object('clean', false, 'why', 'their papers could not be checked just now');
  end if;
  v := app_private.open_issues(p_user, false);
  if v is distinct from '[]'::jsonb then
    return jsonb_build_object('clean', false, 'why', coalesce(v -> 0 ->> 'text', 'something is still open'));
  end if;
  if app_private.paper_not_checked(p_user) is distinct from '[]'::jsonb then
    return jsonb_build_object('clean', false, 'why', 'a paper nobody has checked for betting yet');
  end if;

  -- Our check for warnings (another name, a bad account in the same home, an edited paper), run since their newest paper.
  v := case when jsonb_typeof(s.auto_check -> 'flags') = 'array' then s.auto_check -> 'flags' end;
  if exists (select 1 from jsonb_array_elements_text(coalesce(v, '[]'::jsonb)) x where x !~ '^income questions:') then
    return jsonb_build_object('clean', false, 'why', 'a warning a person must look at');
  end if;
  -- "income questions" = it stopped at those and never looked for warnings.
  v_checked := case when v = '[]'::jsonb then app_private.stage_ts(s.auto_check ->> 'at') end;
  v_newest := greatest(s.sent_at,
    (select max(d.created_at) from public.income_documents d where d.user_id = p_user),
    (select max(q.submitted_at) from public.proof_requests q where q.user_id = p_user),
    (select max(coalesce(b.submitted_at, b.created_at)) from public.borrower_statements b where b.user_id = p_user));
  if v_checked is null or v_checked < v_newest then
    return jsonb_build_object('clean', false, 'needs_check', true, 'why', 'our check for warnings has not run since their newest paper');
  end if;
  return jsonb_build_object('clean', true);
exception when others then
  raise warning 'clean_for_loan(%): %', p_user, sqlerrm;
  return jsonb_build_object('clean', false, 'why', 'their papers could not be checked just now');
end;
$$;

create or replace function public.clean_for_loan(p_user uuid) returns jsonb
language sql stable security definer set search_path to '' as $$ select app_private.clean_for_loan(p_user) $$;

-- The board and the pre-screening list: which of these people are all clean.
create or replace function public.admin_clean_for_loan(p_users uuid[]) returns uuid[]
language plpgsql stable security definer set search_path to '' as $$
begin
  if coalesce((select auth.role()), '') <> 'service_role' and not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return coalesce((select array_agg(x.id) from (select distinct unnest(p_users[1:100]) as id) x
                    where (app_private.clean_for_loan(x.id) ->> 'clean')::boolean), '{}'::uuid[]);
end;
$$;

-- The 30-minute run: who to tell the team about once, and whose check for warnings has to run first. Only people with a card
-- to tell it under, and a check that failed waits 3 hours, so nobody can hold one of its few places for ever.
create or replace function public.clean_for_loan_due() returns jsonb
language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'needs_check', x.look ? 'needs_check') order by x.sent_at), '[]'::jsonb)
    from (select distinct on (s.user_id) s.id, s.name, s.sent_at, s.loan_offer_at, s.loan_check_at, coalesce(s.team_card, s.followup_card) as card, app_private.clean_for_loan(s.user_id) as look
            from public.pre_screenings s
            join public.users u on u.id = s.user_id
           where s.graded_at is not null and s.sent_at > now() - interval '45 days' and s.team_decision is distinct from 'not_fit'
             and s.loan_no_call_at is null and coalesce(u.loan_access_status::text, 'none') not in ('approved', 'rejected') and u.ghosted_at is null
           order by s.user_id, s.sent_at desc nulls last, s.created_at desc) x
   where jsonb_typeof(x.card) = 'object'
     and case when x.look ? 'needs_check' then x.loan_check_at is null or x.loan_check_at < now() - interval '3 hours'
              else (x.look ->> 'clean')::boolean and x.loan_offer_at is null end;
$$;

revoke all on function app_private.clean_for_loan(uuid) from public, anon, authenticated;
revoke all on function public.clean_for_loan(uuid) from public, anon, authenticated;
revoke all on function public.admin_clean_for_loan(uuid[]) from public, anon;
revoke all on function public.clean_for_loan_due() from public, anon, authenticated;
grant execute on function public.clean_for_loan(uuid) to service_role;
grant execute on function public.admin_clean_for_loan(uuid[]) to authenticated, service_role;
grant execute on function public.clean_for_loan_due() to service_role;
