-- One answer per area, as a TEST beside today's rules (George, 2026-12-28: "so many rules fighting against each
-- other … it should just be based on like if these things happen and this happens, for this particular area, we need
-- to look at this particular thing"; then "Yes, build the test").
--
-- It only reads. It decides nothing, sends nothing and changes nothing for a borrower.
--
--   * Areas: who they are, job, pay, money history, betting, other loans, bills, and our own open questions
--     (also an answer of theirs nobody has read, and a call that is over with no decision written down).
--   * Each area gets ONE answer: fine | missing (ask them) | ours (a paper waits for our look) | odd (a person looks at
--     exactly this) | no | reading (our AI is still on it) | later (cannot be told before another area is in).
--   * One order for everybody: a no wins, then missing = ask for all of it, then odd or ours = a person looks,
--     then reading = wait, and all fine = loan without a call.
--   * The score and warnings that fit no area ("weak answers in the interview", "a warning on their page") stop
--     nobody here: they are listed as "not counted", so we see what the new way would drop.
--
-- It stands on the checklist every page already reads (app_private.person_checklist) and on open_issues: never a
-- second list of facts beside them. `today` is what today's rules say for the same person, in the same words, so the
-- two can be compared person by person (Admin → AI rules). One row a day goes to app_private.area_test_log, to
-- compare later with what the team decided in the end.
-- Tests: supabase/tests/area_answers.sh. Safe to run twice.
-- ROLLBACK: select cron.unschedule('area-test-daily'); drop function public.admin_area_test(integer);
--   drop function app_private.area_test_note(); drop function app_private.area_test_people(integer);
--   drop function app_private.area_answers(uuid); drop table app_private.area_test_log;

create or replace function app_private.area_answers(p_user uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to ''
as $function$
declare
  c jsonb;
  s public.pre_screenings;
  v_bet numeric;
  v_limit numeric := 1000;
  v_asked boolean := false;       -- asked whose bets they are (an agent, or held): a person decides
  v_areas jsonb := '{}'::jsonb;   -- key → {label, answer, why}
  v_skip jsonb := '[]'::jsonb;    -- what stops them today and fits no area
  v_issues jsonb;
  v_clean jsonb;
  x jsonb;
  k text;
  v_state text;
  v_warn text;
  v_answer text;
  v_was text;
  v_today text;
  v_new text;
  v_text text;
  c_order constant text[] := array['id', 'job', 'pay', 'history', 'betting', 'loans', 'bills', 'answers', 'call'];
begin
  c := app_private.person_checklist(p_user);
  if c is null or jsonb_typeof(c -> 'lines') <> 'array' or jsonb_array_length(c -> 'lines') = 0 then
    return null;
  end if;
  select * into s from public.pre_screenings p
   where p.user_id = p_user and p.graded_at is not null order by p.sent_at desc nulls last, p.created_at desc limit 1;

  -- Betting: the most any of our counts found. Two counts that differ no longer give two answers.
  begin
    select max(z.php) into v_bet from (
      select f.php from app_private.betting_finds(p_user, now() - interval '90 days') f
      union all
      select b.php from app_private.late_bets(p_user) b) z;
  exception when others then
    v_bet := null;
  end;

  begin
    v_limit := coalesce(app_private.small_bets_under(), 1000);
    select exists (select 1 from public.betting_goals g where g.user_id = p_user and (g.matter = 'agent' or g.held_at is not null)) into v_asked;
  exception when others then
    v_asked := false;
  end;

  for x in select l from jsonb_array_elements(c -> 'lines') l loop
    k := x ->> 'key';
    v_state := x ->> 'state';
    v_warn := (select string_agg(w, '; ') from jsonb_array_elements_text(case when jsonb_typeof(x -> 'warn') = 'array' then x -> 'warn' else '[]'::jsonb end) w);
    if k = 'other' then
      v_skip := v_skip || case when jsonb_typeof(x -> 'warn') = 'array' then x -> 'warn' else jsonb_build_array(x ->> 'text') end;
      continue;
    end if;
    v_answer := case
      -- Our limit for an automatic no: their own betting. Somebody we ask whose bets they are (an agent of a betting
      -- site, or held for that question) is looked at by a person, as today.
      when k = 'betting' and v_warn is not null and coalesce(v_bet, 0) >= v_limit and not v_asked then 'no'
      when v_state = 'missing' then 'missing'
      when v_state = 'person' and v_warn is not null then 'odd'
      when v_state = 'person' then 'ours'
      when v_state = 'checking' then 'reading'
      when v_state = 'later' and k <> 'id' then 'later'
      else 'fine' end;
    v_areas := v_areas || jsonb_build_object(k, jsonb_build_object(
      'label', case when k = 'id' then 'Who they are' else x ->> 'label' end,
      'answer', v_answer,
      'why', case
        when v_answer = 'no' then 'betting of ₱' || to_char(round(v_bet), 'FM999,999,990') || ', our limit is ₱' || to_char(v_limit, 'FM999,999,990') || ', and nothing says they are an agent'
        when v_answer = 'odd' and k = 'betting' and v_bet >= v_limit then 'betting of ₱' || to_char(round(v_bet), 'FM999,999,990') || ', asked whose bets they are (an agent or not): a person decides'
        when v_answer = 'odd' and k = 'betting' and v_bet > 0 then 'betting of ₱' || to_char(round(v_bet), 'FM999,999,990') || ', under our limit of ₱' || to_char(v_limit, 'FM999,999,990')
        when v_answer = 'odd' then v_warn
        else x ->> 'text' end)
      -- Missing AND odd: the paper is asked for first, the odd thing is not lost.
      || case when v_answer = 'missing' and v_warn is not null then jsonb_build_object('also', v_warn) else '{}'::jsonb end);
  end loop;

  -- One borrower per home: a hold on another account they are linked to.
  if exists (select 1 from public.linked_account_alerts a where a.user_id = p_user and a.hold_at is not null and a.hold_released_at is null)
     and v_areas -> 'id' ->> 'answer' not in ('odd', 'no') then
    v_areas := jsonb_set(v_areas, '{id}', (v_areas -> 'id') || jsonb_build_object('answer', 'odd', 'why', 'linked to another account that is on hold (one borrower per home)'));
  end if;

  -- Our own move that no paper shows: an answer of theirs nobody has read, a call that is over with nothing written down.
  if c ->> 'blocker' = 'answer_not_read' then
    v_areas := v_areas || jsonb_build_object('answers', jsonb_build_object('label', 'Our questions', 'answer', 'ours', 'why', 'they answered what we asked, nobody has read it yet'));
  elsif c ->> 'blocker' in ('call_no_outcome', 'call_done_no_decision') then
    v_areas := v_areas || jsonb_build_object('call', jsonb_build_object('label', 'Call', 'answer', 'ours', 'why', 'the call is over, the decision is not written down'));
  end if;

  -- What our other checks found, each in its own area. An area a person already looks at keeps its words.
  begin
    v_issues := app_private.open_issues(p_user, false);
  exception when others then
    v_issues := '[]'::jsonb;
  end;
  for x in select i from jsonb_array_elements(case when jsonb_typeof(v_issues) = 'array' then v_issues else '[]'::jsonb end) i loop
    k := case x ->> 'key'
      when 'pay_not_found' then 'pay' when 'no_pay_seen' then 'pay' when 'payslip_math' then 'pay'
      when 'payslip_sent_before_period_end' then 'pay' when 'repayment_vs_income' then 'pay'
      when 'passing' then 'history' when 'spending_account' then 'history'
      when 'betting' then 'betting'
      when 'name_mismatch' then 'id'
      when 'ai_label' then case when x ->> 'text' ~* 'payslip|certificate|contract' then 'pay' else 'history' end
      when 'unanswered' then 'answers'
      -- "Papers not finished": the areas above already say which paper.
      when 'papers' then 'papers'
      else null end;
    if k = 'papers' then
      continue;
    elsif k is null then
      v_skip := v_skip || jsonb_build_array(x ->> 'text');
    elsif k = 'answers' then
      v_areas := v_areas || jsonb_build_object('answers', jsonb_build_object('label', 'Our questions', 'answer', 'missing', 'why', x ->> 'text')
        || case when v_areas ? 'answers' then jsonb_build_object('also', v_areas -> 'answers' ->> 'why') else '{}'::jsonb end);
    elsif v_areas ? k then
      v_was := v_areas -> k ->> 'answer';
      if v_was in ('fine', 'later', 'reading') then
        v_areas := jsonb_set(v_areas, array[k], (v_areas -> k) || jsonb_build_object('answer', 'odd', 'why', x ->> 'text'));
      elsif v_was in ('missing', 'ours') and not (v_areas -> k ? 'also') then
        v_areas := jsonb_set(v_areas, array[k], (v_areas -> k) || jsonb_build_object('also', x ->> 'text'));
      end if;
    end if;
  end loop;

  -- One order for everybody.
  v_new := case
    when exists (select 1 from jsonb_each(v_areas) a where a.value ->> 'answer' = 'no') then 'no'
    when exists (select 1 from jsonb_each(v_areas) a where a.value ->> 'answer' = 'missing') then 'ask'
    when exists (select 1 from jsonb_each(v_areas) a where a.value ->> 'answer' in ('odd', 'ours')) then 'look'
    when exists (select 1 from jsonb_each(v_areas) a where a.value ->> 'answer' in ('reading', 'later')) then 'wait'
    else 'loan' end;

  -- Today's rules, for the same person. Whatever is missing or odd above also keeps them from "all clean" today,
  -- so the heavier check only runs when the areas found nothing.
  if v_new in ('loan', 'wait') then
    begin
      v_clean := app_private.clean_for_loan(p_user);
    exception when others then
      v_clean := null;
    end;
    -- Our own check for warnings has not run since their newest paper: nobody's move but ours.
    if v_new = 'loan' and coalesce((v_clean ->> 'needs_check')::boolean, false) then v_new := 'wait'; end if;
  end if;
  v_today := case
    when coalesce((v_clean ->> 'clean')::boolean, false) then 'loan'
    when c ->> 'stage' in ('book_call', 'call') then 'call'
    when c ->> 'answer' = 'them' then 'ask'
    when c ->> 'answer' = 'system' then 'wait'
    else 'look' end;

  v_text := case v_new
    when 'no' then (select 'No: ' || string_agg(a.value ->> 'why', '; ' order by array_position(c_order, a.key))
                      from jsonb_each(v_areas) a where a.value ->> 'answer' = 'no')
    when 'ask' then (select 'Ask them for: ' || string_agg((a.value ->> 'label') || ' (' || (a.value ->> 'why') || ')', '; ' order by array_position(c_order, a.key))
                       from jsonb_each(v_areas) a where a.value ->> 'answer' = 'missing')
                    -- What a person looks at once it is in: named, so nothing is lost behind the ask.
                    || coalesce((select '. Then a person looks at: ' || string_agg(a.value ->> 'label', ', ' order by array_position(c_order, a.key))
                                   from jsonb_each(v_areas) a where a.value ->> 'answer' in ('odd', 'ours')), '')
    when 'look' then (select 'A person looks at: ' || string_agg((a.value ->> 'label') || ' (' || (a.value ->> 'why') || ')', '; ' order by array_position(c_order, a.key))
                        from jsonb_each(v_areas) a where a.value ->> 'answer' in ('odd', 'ours'))
    when 'wait' then coalesce((select 'We are still checking: ' || string_agg((a.value ->> 'label') || ' (' || (a.value ->> 'why') || ')', '; ' order by array_position(c_order, a.key))
                                 from jsonb_each(v_areas) a where a.value ->> 'answer' in ('reading', 'later')),
                              'Our check for warnings has to run on their newest paper')
    else 'Everything is in and fine: loan, no call' end;

  return jsonb_build_object(
    'user_id', p_user,
    'name', coalesce(nullif(btrim(s.name), ''), 'No name'),
    'score', s.score,
    'today', v_today,
    'today_text', coalesce(nullif(c ->> 'line', ''), 'No line for this step'),
    'new', v_new,
    'new_text', v_text,
    -- A call and "a person looks" are the same kind of step: the areas only say what the call is about.
    'differs', v_today <> v_new and not (v_today = 'call' and v_new = 'look'),
    'areas', (select jsonb_agg(jsonb_build_object('key', a.key) || a.value order by array_position(c_order, a.key)) from jsonb_each(v_areas) a),
    'not_counted', v_skip,
    -- Today says "not all clean" for a reason no area holds.
    'today_why', case when v_new = 'loan' and v_today <> 'loan' then v_clean ->> 'why' end);
end;
$function$;

-- Who waits for our yes or no: a graded sign-up of the last 30 days, not turned down, not approved yet.
create or replace function app_private.area_test_people(p_limit integer default 40)
returns setof uuid
language sql
stable security definer
set search_path to ''
as $function$
  select z.user_id from (
    select distinct on (p.user_id) p.user_id, p.sent_at, p.team_decision
      from public.pre_screenings p
      join public.users u on u.id = p.user_id
     where p.graded_at is not null and p.sent_at > now() - interval '30 days'
       and coalesce(u.market, 'PH') = 'PH' and not coalesce(u.is_test, false)
       and coalesce(u.loan_access_status::text, 'none') not in ('approved', 'rejected')
     order by p.user_id, p.sent_at desc nulls last, p.created_at desc) z
   where z.team_decision is distinct from 'not_fit'
   order by z.sent_at desc
   limit greatest(1, least(coalesce(p_limit, 40), 60));
$function$;

-- Admin → AI rules: both answers for everyone who waits, the different ones first. About 4 seconds for 30 people
-- (measured on live, 2026-12-28): the page asks for it on a tap only, never by itself.
create or replace function public.admin_area_test(p_limit integer default 40)
returns jsonb
language plpgsql
stable security definer
set search_path to ''
set statement_timeout to '25s'
as $function$
begin
  if coalesce((select auth.role()), '') <> 'service_role' and not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  -- MATERIALIZED: each person is read once (about a tenth of a second). Without it the planner copies the call into
  -- every place the answer is used below, and the list takes four times as long.
  return coalesce((
    with z as materialized (select app_private.area_answers(w.id) as a from app_private.area_test_people(p_limit) as w(id))
    select jsonb_agg(z.a order by (z.a ->> 'differs')::boolean desc, z.a ->> 'name') from z where z.a is not null), '[]'::jsonb);
end;
$function$;

-- One row a day per person, only when an answer changed. Read later against what the team decided in the end.
create table if not exists app_private.area_test_log (
  user_id uuid not null references public.users(id) on delete cascade,
  at timestamptz not null default now(),
  today text not null,
  new text not null,
  differs boolean not null,
  answers jsonb not null,
  primary key (user_id, at)
);
alter table app_private.area_test_log enable row level security;

create or replace function app_private.area_test_note()
returns integer
language plpgsql
security definer
set search_path to ''
set statement_timeout to '60s'
as $function$
declare
  w uuid;
  a jsonb;
  n integer := 0;
begin
  for w in select app_private.area_test_people(60) loop
    begin
      a := app_private.area_answers(w);
      if a is null then continue; end if;
      if not exists (
        select 1 from (select l.today, l.new, l.answers -> 'areas' as areas from app_private.area_test_log l where l.user_id = w order by l.at desc limit 1) last
         where last.today = a ->> 'today' and last.new = a ->> 'new' and last.areas = a -> 'areas') then
        insert into app_private.area_test_log (user_id, today, new, differs, answers)
        values (w, a ->> 'today', a ->> 'new', (a ->> 'differs')::boolean, a - 'name');
        n := n + 1;
      end if;
    exception when others then
      raise warning 'area_test_note(%): %', w, sqlerrm;
    end;
  end loop;
  return n;
end;
$function$;

revoke all on function app_private.area_answers(uuid) from public, anon, authenticated;
revoke all on function app_private.area_test_people(integer) from public, anon, authenticated;
revoke all on function app_private.area_test_note() from public, anon, authenticated;
revoke all on function public.admin_area_test(integer) from public, anon;
grant execute on function public.admin_area_test(integer) to authenticated, service_role;
revoke all on table app_private.area_test_log from public, anon, authenticated;

-- Once a day at a quiet hour (05:40 in Manila), on its own: a job that runs once a day stays out of the shared
-- dispatcher (docs/SCHEDULED_JOBS.md), and this one reads for a few seconds.
select cron.schedule('area-test-daily', '40 21 * * *', 'select app_private.area_test_note()');
