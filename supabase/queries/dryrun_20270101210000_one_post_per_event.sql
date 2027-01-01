-- DRY RUN of 20270101210000_one_post_per_event. Changes nothing, posts nothing.
-- Run this ONE statement. The last line raises an error on purpose: everything is rolled back (the migration too) and the comparison comes back
-- in the error text. It holds only counts and made-up names.
--
-- "rules_added" MUST be 4 (0 when it ran already).
-- "saved_titles" = the first lines of the last 14 days whose level changes, by level before and after. Only posts about 1 to 3 people are saved,
--    so "✅ … repaid" may not be there. Anything that goes to "act" and is not one of the two new 🛑 lines is a mistake.
-- "lines" = the new first lines, with the level before and after.
-- "calls" = what the afternoon line would count now (day people only before 5 PM in Manila), all of them, and the morning's number: null until
--    loan-weekly-digest is uploaded and has sent one list. Equal to "all" = no line this afternoon.
-- "nudge_lines_changed" = lines of call_queue_nudge that are new, and that are gone: gone MUST be 0.
do $do$
declare
  v_titles jsonb;
  v_lines jsonb;
  v_rules int;
  v_nudge text;
  v_new text;
  v_out jsonb;
  c_level constant text := $q$
    select coalesce((select r.level from public.team_post_rules r
      where r.active and (r.chat_key is null or exists (select 1 from public.telegram_bot_settings s where s.key = r.chat_key and btrim(s.value, E'" \n') = $2))
        and $1 ~* r.pattern order by r.position, r.id limit 1), 'normal') $q$;
  r record;
  v_level text;
  v_loans_due text := (select btrim(value, E'" \n') from public.telegram_bot_settings where key = 'loans_due_chat_id');
begin
  set local lock_timeout = '3s';
  create temp table dry_lines (id bigint, line text, chat text, was text, is_now text, saved boolean) on commit drop;
  insert into dry_lines select t.id, t.title, t.chat_id, null, null, true from public.team_posts t where t.last_at > now() - interval '14 days';
  insert into dry_lines values
    (-1, '🛑 Payment to check · $23.00 · @maria · T-12', 'x', null, null, false),
    (-2, '🛑 Limit did not grow · @maria · T-12', 'x', null, null, false),
    (-3, '✅ Maria Santos repaid $23.00 · 4 loans left, $90', v_loans_due, null, null, false),
    (-4, '✅ Loan repaid', 'x', null, null, false),
    (-5, '✅ APPROVED BY ITSELF · Maria Santos · nothing to do', 'x', null, null, false),
    (-6, '🚫 TURNED DOWN BY ITSELF · Maria Santos · nothing to do', 'x', null, null, false),
    (-7, '↩️ SENT BACK TO THEM · Maria Santos', 'x', null, null, false),
    (-8, '👉 YOUR DECISION · Maria Santos · betting was found', 'x', null, null, false),
    (-9, '📄 Paper read: 👉 YOUR DECISION · Maria Santos', 'x', null, null, false);
  for r in select * from dry_lines loop
    execute c_level into v_level using r.line, r.chat;
    update dry_lines d set was = v_level where d.id = r.id;
  end loop;
  select count(*) into v_rules from public.team_post_rules;
  v_nudge := pg_get_functiondef('public.call_queue_nudge(timestamptz, boolean)'::regprocedure);
  execute $mig$
-- The team's posts: one thing that happened = one post (2027-01-01, round 1 of the clean-up).
--
-- 1) call_queue_nudge: "📞 9 calls not made today" at 3 PM in Manila repeated the last line of the morning's Loans Due list. It only comes when
--    the number is another one by then. loan-weekly-digest saves the morning's number (setting call_queue_morning); without it the line comes as
--    before, so this can go before or after the function.
-- 2) How loud the new first lines are (public.team_post_rules):
--      a payment somebody has to book, a limit that did not grow  → NEEDS YOU, also at night
--      a paper that decided itself, or was sent back              → without sound
--      "Paper read: …" under a pre-screening card                 → without sound
--      "✅ … repaid $… · N loans left" in Loans Due               → saved, not posted ("✅ Loan repaid" says it in Repayments & Ops)
--
-- Nothing is sent by this file. Safe to run again.
set lock_timeout = '3s';

-- ── 1 ── ───────────────────────────────────────────────────────────────────────
-- From the live definition; my lines are marked.
create or replace function public.call_queue_nudge(p_at timestamp with time zone default now(), p_dry boolean default false)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_day date := (p_at at time zone 'Asia/Manila')::date;
  v_hour int := extract(hour from p_at at time zone 'Asia/Manila')::int;
  v_n int;
  v_said jsonb; -- 20270101210000
begin
  if not app_private.call_queue_on() then return null; end if;
  if v_hour < 15 then return null; end if;
  if not coalesce(p_dry, false) and exists (select 1 from public.call_queue_nudges n where n.day = v_day) then return null; end if;
  select count(*)::int into v_n from private.call_queue_rows() r where not r.night or v_hour >= 17;
  if coalesce(p_dry, false) or v_n = 0 then return v_n; end if;
  insert into public.call_queue_nudges (day, rows) values (v_day, v_n) on conflict (day) do nothing;
  if not found then return null; end if;
  -- 20270101210000: the same number as this morning's list (which counts night-shift people too) is no news. The day stays recorded, so a
  -- later hour does not ask again.
  begin
    select s.value::jsonb into v_said from public.telegram_bot_settings s where s.key = 'call_queue_morning';
  exception when others then
    v_said := null; -- unreadable = not known: the line comes
  end;
  if v_said->>'day' = v_day::text and v_said->>'n' = (select count(*)::text from private.call_queue_rows()) then return v_n; end if;
  if not private.call_queue_post('📞 ' || v_n || case when v_n = 1 then ' call' else ' calls' end
       || ' not made today: https://moodeng.app/admin/call-today') then
    delete from public.call_queue_nudges where day = v_day;
    return null;
  end if;
  return v_n;
end;
$function$;
revoke all on function public.call_queue_nudge(timestamp with time zone, boolean) from public, anon, authenticated;
grant execute on function public.call_queue_nudge(timestamp with time zone, boolean) to service_role;

-- ── 2 ── ───────────────────────────────────────────────────────────────────────
insert into public.team_post_rules (position, pattern, level, label, chat_key, urgent, active, note)
select r.position, r.pattern, r.level, r.label, r.chat_key, r.urgent, true, r.note
  from (values
    (8,  '^🛑 (Payment to check|Limit did not grow) · ',                                        'act', 'payments to book',        null,                true,  'moneyNote.ts'),
    (47, '^✅ .+ repaid .*· ([0-9]+ loans? left, |no loans left on the list)',                   'log', 'repaid, loans left',      'loans_due_chat_id', false, 'teamLoansDue.ts: "✅ Loan repaid" says it in Repayments & Ops'),
    (58, '^(✅ APPROVED BY ITSELF|🚫 TURNED DOWN BY ITSELF|↩️ SENT BACK TO THEM) · ',           'fyi', 'papers decided by a rule', null,               false, 'proofPost.ts'),
    (58, '^📄 Paper read: ',                                                                    'fyi', 'papers read',             null,                false, 'incomeDocs.ts: one line under the pre-screening card')
  ) as r(position, pattern, level, label, chat_key, urgent, note)
 where not exists (select 1 from public.team_post_rules t where t.pattern = r.pattern);

  $mig$;
  for r in select * from dry_lines loop
    execute c_level into v_level using r.line, r.chat;
    update dry_lines d set is_now = v_level where d.id = r.id;
  end loop;
  v_new := pg_get_functiondef('public.call_queue_nudge(timestamptz, boolean)'::regprocedure);
  select coalesce(jsonb_object_agg(x.k, x.n), '{}') into v_titles
    from (select was || ' -> ' || is_now as k, count(*) as n from dry_lines where saved and was is distinct from is_now group by 1) x;
  select jsonb_object_agg(line, was || ' -> ' || is_now) into v_lines from dry_lines where not saved;
  select jsonb_build_object(
    'rules_added', (select count(*) from public.team_post_rules) - v_rules,
    'saved_titles', v_titles,
    'lines', v_lines,
    'calls', jsonb_build_object(
      'day', (select count(*) from private.call_queue_rows() q where not q.night),
      'all', (select count(*) from private.call_queue_rows()),
      'morning', (select value from public.telegram_bot_settings where key = 'call_queue_morning')),
    'nudge_lines_changed', jsonb_build_object(
      'new', (select count(*) from (select unnest(string_to_array(v_new, E'\n')) except select unnest(string_to_array(v_nudge, E'\n'))) a),
      'gone', (select count(*) from (select unnest(string_to_array(v_nudge, E'\n')) except select unnest(string_to_array(v_new, E'\n'))) b))
  ) into v_out;
  raise exception 'DRYRUN %', v_out;
end
$do$;
