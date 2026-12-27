-- The "Betting" line of the checklist (person_checklist), two more cases (George, 2026-12-27: "Fix the line"). On top of
-- 20261227210000, which made it say so when a person had let somebody go on after betting was found.
--
-- 1. Found after a person's yes, on the same day. The facts give only the day of a find, so it looked older than the yes and
--    the line said "a person has said yes since". It now goes by the time.
-- 2. "None seen" while a paper was not checked for betting yet, or while our second look at their photos found some.
--
-- It decides nothing. "All clean" (clean_for_loan) reads this line and already stopped at a paper nobody had checked; now
-- the line says the same.
-- ROLLBACK: person_checklist as in 20261227210000.

CREATE OR REPLACE FUNCTION app_private.person_checklist(p_user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  v_left text;                  -- betting that was found, and a person let them go on
  v_used record;                -- who uses the account, as they tapped it (borrower_statements.used_by)
  v_bet_at timestamptz;         -- when the newest betting was found, with the time: the facts only give the day
  v_late_php numeric;           -- betting our second look at their photos found (late_bets), and when
  v_late_at timestamptz;
  v_bet_open text;              -- why "none seen" cannot be said yet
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

  -- Left out of the finds because a person let them go on. True for the automatic rules, but then "none seen" is not.
  begin
    v_left := app_private.betting_left_out(p_user);
  exception when others then
    raise warning 'person_checklist(%) betting before: %', p_user, sqlerrm;
  end;
  begin
    select max(b.at) into v_bet_at from app_private.betting_finds(p_user, now() - interval '90 days') b;
    select b.php, c.tried_at into v_late_php, v_late_at from app_private.late_bets(p_user) b
      join app_private.late_photo_checks c on c.paper = b.paper and c.paper_id = b.paper_id
     order by c.tried_at desc nulls last limit 1;
    if app_private.paper_not_checked(p_user) is distinct from '[]'::jsonb then v_bet_open := 'a paper is not checked for betting yet'; end if;
  exception when others then
    raise warning 'person_checklist(%) betting: %', p_user, sqlerrm;
    v_bet_open := 'the check could not be read just now';
  end;
  select b.used_by, b.submitted_at into v_used from public.borrower_statements b
   where b.user_id = p_user and b.used_by is not null order by b.submitted_at desc nulls last limit 1;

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
        ('history', 'they say it is not their own account', v_used.used_by = 'not_mine', v_used.submitted_at),
        ('betting', 'betting seen in what they sent', jsonb_typeof(f -> 'finds' -> 'betting') = 'array', coalesce(v_bet_at, app_private.stage_ts(f -> 'finds' -> 'betting' -> 0 ->> 'at'))),
        ('betting', 'betting seen on their photos' || coalesce(', ₱' || to_char(round(nullif(v_late_php, 0)), 'FM999,999,999'), ''), v_late_at is not null, v_late_at),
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
      if v_used.used_by = 'me_and_other' then v_parts := v_parts || 'they say somebody else uses the account too'::text; end if;
    elsif k = 'betting' then
      -- "seen" = a person knows about it. It is never "all clean" (clean_for_loan), so no yes goes out by itself.
      if v_left is not null then v_state := 'seen'; v_parts := array[v_left];
      elsif v_history_done and v_bet_open is not null then v_state := 'later'; v_parts := array['none seen so far, ' || v_bet_open];
      elsif v_history_done then v_state := 'done'; v_parts := array['none seen'];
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
$function$;
