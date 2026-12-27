-- QUIET MONEY QUESTIONS, the database part (George, 2026-12-27: "if we keep telling them upfront users will find ways to hiding it")
--
-- What it does:
--   1. borrower_statements.used_by: "Who uses this account?", one tap right after they sent their history. statement_mark
--      takes it, bet_whose_load gives it to "whose betting is it", and the checklist of a person shows it.
--   2. bet_gate: the question on a betting link asks what the payments to apps and sites were for. No betting, no site name
--      and no excuse to pick. The ids of the items stay, and they are what our own code looks at.
--   3. person_checklist: "Betting: none seen" was wrong for somebody whose betting was found before a person let them back in.
--      It now says that it was found, with the amount.
--
-- The agreement they sign keeps naming betting: they must know what they sign.
-- The bodies are the live ones of 2026-12-27 (pg_get_functiondef) with only these changes.
--
-- DEPLOY ORDER: before the site and the functions. ROLLBACK: put the older bodies back; the column may stay.
-- Idempotent.

alter table public.borrower_statements add column if not exists used_by text;
alter table public.borrower_statements drop constraint if exists borrower_statements_used_by_check;
alter table public.borrower_statements add constraint borrower_statements_used_by_check
  check (used_by is null or used_by in ('me', 'me_and_other', 'not_mine'));
comment on column public.borrower_statements.used_by is
  'Who uses this account, as they tapped it right after they sent the history (2026-12-27). For the team; decides nothing.';

-- Betting that betting_finds leaves out because a person let them go on, in words for the checklist. null = nothing. The
-- biggest amount, of the same 90 days as person_risk_facts.
create or replace function app_private.betting_left_out(p_user uuid)
 returns text
 language sql
 stable security definer
 set search_path to ''
as $function$
  select case when x.back then 'found before we let them back in' else 'found before, and a person passed it' end
         || case when x.php > 0 then ', ₱' || to_char(round(x.php), 'FM999,999,999') || case when x.open then ' or more' else '' end
                 else ', the amount could not be read' end
  from (
    select false as back,
           case when jsonb_typeof(f->'bet'->'php') = 'number' then (f->'bet'->>'php')::numeric
                else replace(substring(f->>'detail' from 'PHP ([0-9][0-9,]*(?:\.[0-9]+)?) out'), ',', '')::numeric end as php,
           case when jsonb_typeof(f->'bet'->'open') = 'number' then (f->'bet'->>'open')::numeric > 0 else false end as open
    from public.income_documents d
    cross join lateral jsonb_array_elements(case when jsonb_typeof(d.flags) = 'array' then d.flags else '[]'::jsonb end) f
    where d.user_id = p_user and d.created_at >= now() - interval '90 days' and f->>'code' = 'gambling'
      and d.decision = 'approved' and coalesce(d.decided_by, 'auto') not like 'auto%' and d.decided_by not like 'AI%'
    union all
    select false,
           case when jsonb_typeof(p.grade->'gambling'->'bet'->'php') = 'number' then (p.grade->'gambling'->'bet'->>'php')::numeric end,
           case when jsonb_typeof(p.grade->'gambling'->'bet'->'open') = 'number' then (p.grade->'gambling'->'bet'->>'open')::numeric > 0 else false end
    from public.pre_screenings p
    where p.user_id = p_user and p.created_at >= now() - interval '90 days'
      and case when jsonb_typeof(p.grade->'gambling'->'count') = 'number' then (p.grade->'gambling'->>'count')::numeric > 0 else false end
      and p.team_decision = 'good' and p.team_decided_by is not null
      and p.team_decided_by not like 'auto%' and p.team_decided_by not like 'AI %' and p.team_decided_by not like 'AI(%'
    union all
    select exists (select 1 from public.linked_account_alerts c where c.user_id = p_user and c.team_cleared_at > (q.bet_find->>'at')::timestamptz),
           case when jsonb_typeof(q.bet_find->'php') = 'number' then (q.bet_find->>'php')::numeric end,
           case when jsonb_typeof(q.bet_find->'open') = 'number' then (q.bet_find->>'open')::numeric > 0 else false end
    from public.proof_requests q
    where q.user_id = p_user and q.bet_find->>'counts' = 'true' and (q.bet_find->>'at')::timestamptz >= now() - interval '90 days'
      and (coalesce(q.review = 'ok' and coalesce(q.reviewed_by, '') <> 'Papers pass' and q.reviewed_at > (q.bet_find->>'at')::timestamptz, false)
           or exists (select 1 from public.linked_account_alerts c where c.user_id = p_user and c.team_cleared_at > (q.bet_find->>'at')::timestamptz))
  ) x
  order by x.php desc nulls last, x.back desc
  limit 1;
$function$;
revoke all on function app_private.betting_left_out(uuid) from public, anon, authenticated;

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
      if v_used.used_by = 'me_and_other' then v_parts := v_parts || 'they say somebody else uses the account too'::text; end if;
    elsif k = 'betting' then
      -- "seen" = a person knows about it. It is never "all clean" (clean_for_loan), so no yes goes out by itself.
      if v_left is not null then v_state := 'seen'; v_parts := array[v_left];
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

CREATE OR REPLACE FUNCTION public.statement_mark(p_id uuid, p_what text, p_value text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_row public.borrower_statements;
begin
  if v_uid is null then
    raise exception 'sign_in' using errcode = '42501';
  end if;
  select * into v_row from public.borrower_statements s where s.id = p_id and s.user_id = v_uid;
  if v_row.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  -- The follow-up answer comes after Send (within the hour); everything else only while it is open.
  if p_what = 'followup' then
    if p_value is null or p_value not in ('bet_yes', 'bet_less', 'bet_more', 'bet_not_me') then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    if v_row.submitted_at is null or v_row.submitted_at < now() - interval '1 hour' then
      raise exception 'closed' using errcode = 'P0001';
    end if;
    update public.borrower_statements s set followup = p_value where s.id = p_id;
    return jsonb_build_object('ok', true);
  end if;
  -- "Who uses this account?" (2026-12-27): asked right after Send, like the follow-up. The first answer stays.
  if p_what = 'used_by' then
    if p_value is null or p_value not in ('me', 'me_and_other', 'not_mine') then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    if v_row.submitted_at is null or v_row.submitted_at < now() - interval '1 hour' then
      raise exception 'closed' using errcode = 'P0001';
    end if;
    update public.borrower_statements s set used_by = coalesce(s.used_by, p_value) where s.id = p_id;
    return jsonb_build_object('ok', true);
  end if;
  if v_row.status <> 'open' then
    raise exception 'closed' using errcode = 'P0001';
  end if;
  if p_what = 'problem' then
    -- read_failed (fix round 2026-11-30): our read itself failed (an error / timeout, not the file) twice after
    -- the first try, and they went on; a person looks (the team line says "could not check").
    if p_value is null or p_value not in ('wrong_doc', 'unreadable', 'blank', 'other_name', 'locked', 'old', 'picker_blocked', 'no_screenshot', 'password_failed', 'upload_failed', 'read_failed') then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    update public.borrower_statements s
       set problems = case when p_value = any (s.problems) then s.problems else s.problems || p_value end
     where s.id = p_id;
  elsif p_what = 'route' then
    if p_value is null or p_value not in ('file', 'screenshots', 'photo', 'website', 'messenger', 'alternative') then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    update public.borrower_statements s set route = p_value where s.id = p_id;
  elsif p_what = 'source_app' then
    if p_value is null or p_value !~ '^[a-z0-9_]{2,20}$' then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    update public.borrower_statements s set source_app = p_value where s.id = p_id;
  elsif p_what = 'second_account' then
    -- Little money in the first account: the app they add as well, or 'none' ("This is the only one I use").
    if p_value is null or p_value !~ '^[a-z0-9_]{2,20}$' then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    update public.borrower_statements s set second_account = p_value where s.id = p_id;
  elsif p_what = 'howto' then
    if p_value is null or p_value not in ('asked', 'idle_60s', 'wrong_doc') then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    update public.borrower_statements s set howto = coalesce(s.howto, p_value) where s.id = p_id;
  elsif p_what = 'that_is_all' then
    update public.borrower_statements s set that_is_all = true where s.id = p_id;
  elsif p_what = 'holder_mine' then
    update public.borrower_statements s set holder_said_mine = true where s.id = p_id;
  elsif p_what = 'alternative' then
    if p_value is null or p_value not in ('passbook', 'remittance', 'atm_receipts', 'employer_chat_deposits') then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    update public.borrower_statements s set alternative = p_value, route = 'alternative' where s.id = p_id;
  elsif p_what = 'no_statement' then
    -- "I can't do any of these" / "None of these": a person decides. Closes the statement.
    update public.borrower_statements s
       set status = 'no_statement', alternative = coalesce(s.alternative, 'none'), submitted_at = now()
     where s.id = p_id
     returning * into v_row;
    delete from public.borrower_statement_drafts d where d.statement_id = p_id;
    perform app_private.statement_intake_person(v_row);
    return jsonb_build_object('ok', true, 'status', 'no_statement');
  else
    raise exception 'bad_what' using errcode = '22023';
  end if;
  return jsonb_build_object('ok', true);
end;
$function$;

CREATE OR REPLACE FUNCTION public.bet_whose_load(p_user uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'on', app_private.bet_whose_since() is not null,
    'merchants', coalesce((select case when jsonb_typeof(m.v) = 'array' then m.v end
                           from (select s.value::jsonb as v from public.telegram_bot_settings s where s.key = 'gambling_merchants') m), '[]'::jsonb),
    'contact', (select c.contact_id::text from public.messenger_contacts c join public.users u on u.id = c.user_id
                where c.user_id = p_user order by (c.contact_id::text = u.messenger_psid) desc nulls last, c.last_seen_at desc nulls last limit 1),
    -- From the ID check, else as they typed it: a history in another person's name is left out.
    'name', coalesce(
      (select k.full_name from public.kyc_identities k where k.user_id = p_user and btrim(coalesce(k.full_name, '')) <> ''
       order by k.session_created_at desc nulls last limit 1),
      (select p.name from public.pre_screenings p where p.user_id = p_user and btrim(coalesce(p.name, '')) <> ''
       order by p.created_at desc limit 1)),
    'news_at', (select p.news_at from app_private.bet_whose_people() p where p.user_id = p_user),
    -- "Who uses this account?", tapped when they sent their history (borrower_statements.used_by).
    'account', (select jsonb_build_object('by', b.used_by, 'at', b.submitted_at) from public.borrower_statements b
                where b.user_id = p_user and b.used_by is not null and b.submitted_at > now() - interval '120 days'
                order by b.submitted_at desc limit 1),
    'before', (select jsonb_build_object('whose', w.whose, 'seen', w.seen) from public.bet_whose w where w.user_id = p_user),
    'docs', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'type', d.doc_type, 'holder', d.holder, 'rows', d.rows) order by d.created_at desc)
      from (
        select x.id, x.created_at, x.doc_type, x.extracted ->> 'holder_name' as holder, x.extracted -> 'transactions' as rows
        from (
          select s.id, s.created_at, s.doc_type, s.extracted from public.document_scans s where s.user_id = p_user
          union all
          select i.id, i.created_at, i.doc_type, i.extracted from public.income_documents i where i.user_id = p_user and i.status = 'done'
        ) x
        where x.created_at > now() - interval '120 days'
          and case when jsonb_typeof(x.extracted -> 'transactions') = 'array' then jsonb_array_length(x.extracted -> 'transactions') >= 3 else false end
          and coalesce(nullif(x.extracted ->> 'currency', ''), 'PHP') = 'PHP'
        order by x.created_at desc limit 16
      ) d), '[]'::jsonb));
$function$;

CREATE OR REPLACE FUNCTION app_private.bet_gate(p_user uuid, p_loan uuid, p_bet jsonb DEFAULT NULL::jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  st jsonb;
  v_stage text;
  v_item jsonb;
  n public.proof_requests;
  t public.proof_requests;
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('bet_gate:' || p_user::text, 0));
  st := app_private.bet_gate_state(p_user, p_bet);
  v_stage := st->>'stage';
  if v_stage is null or v_stage not in ('proof', 'promise', 'explain', 'contract') then return false; end if;
  if app_private.loan_funded_anyway(p_user, p_loan) or exists (select 1 from public.loan_cap_overrides o where o.loan_id = p_loan) then return false; end if;
  v_item := case v_stage
    when 'contract' then app_private.bet_contract_item(p_user, st->>'said', app_private.gambling_pay_percent())
    -- Since 2026-12-27 the words do not say betting (George: people hide it once we tell them what we look for). The ids do:
    -- betting_goal_people and bettingGoalRun.ts know a betting link by them. What was found is in "bet", for the team.
    when 'explain' then jsonb_build_object('id', 'bet_explain', 'kind', 'question', 'label', 'About some payments in your history',
      'hint', 'Some payments in your history went out to apps and sites. Tell us what they were for, and who uses this account.',
      'bet', jsonb_build_object('php', st->'php', 'open', st->'open', 'names', st->'names'))
    when 'proof' then jsonb_build_object('id', 'bet_business', 'kind', 'proof', 'label', 'Where the money for these payments came from',
      'hint', 'Some payments in your history went out to apps and sites. Show us where that money came from: receipts, or your chats with the people who sent it.',
      'bet', jsonb_build_object('php', st->'php', 'open', st->'open', 'names', st->'names'))
    else jsonb_build_object('id', 'bet_promise', 'kind', 'promise', 'label', 'Sign your promise', 'hint', 'Read it, then type your full name.') end;
  select * into n from public.proof_requests p where p.user_id = p_user
  order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1;
  select * into t from public.proof_requests p
  where p.user_id = p_user and p.status in ('open', 'submitted') and app_private.link_asks(p.items, v_item->>'id')
  order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1;
  if t.id is not null and t.id = n.id and app_private.proof_link_holds(t, p_user) then return true; end if;
  -- We may be inside the update that puts this very request back on the board: the link we make must not start a second
  -- pass over the same row (sync_proof_holds stops on this mark), or both are undone and the request stays stuck.
  perform set_config('moodeng.bet_gate', 'on', true);
  if t.id is not null then
    update public.proof_requests p set sent_at = clock_timestamp(), expires_at = greatest(p.expires_at, now() + interval '7 days') where p.id = t.id;
    if t.status = 'open' then perform app_private.proof_request_call('proof_request_send', t.id); end if;
    perform set_config('moodeng.bet_gate', '', true);
    return true;
  end if;
  insert into public.proof_requests (user_id, items, created_by, next_to, created_at)
  values (p_user, jsonb_build_array(v_item), 'Betting rule', case when n.status = 'submitted' then n.id end, clock_timestamp())
  returning id into v_id;
  perform app_private.proof_request_call('proof_request_send', v_id);
  perform set_config('moodeng.bet_gate', '', true);
  return true;
end;
$function$;
