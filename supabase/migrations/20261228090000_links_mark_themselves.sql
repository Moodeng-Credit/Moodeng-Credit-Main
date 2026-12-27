-- George, 12-28: "no more manual ever". "The rule should be automation."
--
-- A link they answered waited until a person tapped "Looks good", also when the read of every paper on it was fine. On
-- 12-28, 20 links waited like that, 17 of them for more than a day, and a person's tap came 15 hours after the send on
-- average. From now on the read gives each thing we asked for its own mark (callFollowups.ts ItemMark: ok, missing,
-- problem, unseen), and a link where every mark is "ok" and nothing is flagged closes by itself.
--
-- What it never does: decide on a person. It says "this paper is the paper we asked for". Betting, a warning, another
-- name, numbers that do not add up, "I can't get this", and anything about betting agents stay with a person, exactly
-- as before. So does every link the rule is not sure about. The yes for a call or a loan is still one press by the team.
--
-- Closed by itself = reviewed_by 'Papers read clean'. Like 'Papers pass' and 'Papers last check' it counts as the
-- paper being here (paper_link_ok) and never as a person having looked (the betting functions: not like 'Papers %').
--
-- Off: update telegram_bot_settings set value = 'off' where key = 'links_mark_themselves'.

-- ── 1 ── the mark of one answered link ──────────────────────────────────────────────────────────────────────────────
-- clean = close it. missing / problem / person / wait = leave it as it is; "why" says which, for the Admin page.
create or replace function app_private.link_mark(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  p public.proof_requests;
  ai jsonb;
  v_items jsonb;
  v_answers jsonb;
  v_files jsonb;
  v_marks jsonb;
  v_at timestamptz;
  v_label text;
  v_mark text;
  v_state jsonb;
begin
  select * into p from public.proof_requests x where x.id = p_id;
  if not found or p.status <> 'submitted' or p.review is not null or p.submitted_at is null then return null; end if;
  v_items := case when jsonb_typeof(p.items) = 'array' then p.items else '[]'::jsonb end;
  v_answers := case when jsonb_typeof(p.answers) = 'object' then p.answers else '{}'::jsonb end;
  v_files := case when jsonb_typeof(p.files) = 'array' then p.files else '[]'::jsonb end;
  ai := case when jsonb_typeof(p.ai_read) = 'object' then p.ai_read end;
  v_at := app_private.stage_ts(ai ->> 'at');
  if ai is null or v_at is null or v_at < p.submitted_at then
    return jsonb_build_object('mark', 'wait', 'why', 'not read yet');
  end if;
  v_marks := case when jsonb_typeof(ai -> 'marks') = 'array' then ai -> 'marks' else '[]'::jsonb end;
  if jsonb_array_length(v_items) = 0 or jsonb_array_length(v_marks) = 0 then
    return jsonb_build_object('mark', 'wait', 'why', 'read before each paper got its own mark');
  end if;

  -- A person decides these, whatever the papers look like.
  if exists (select 1 from jsonb_array_elements(v_items) i where i ->> 'id' like 'bet\_%' or i ->> 'id' like 'agent\_%') then
    return jsonb_build_object('mark', 'person', 'why', 'about betting: a person decides');
  end if;
  if exists (select 1 from jsonb_each(v_answers) a where jsonb_typeof(a.value) = 'object' and a.value ->> 'missing' = 'true') then
    return jsonb_build_object('mark', 'person', 'why', 'they say they cannot get one of them: a person decides');
  end if;

  -- Problem found.
  select coalesce(i ->> 'label', m ->> 'item') into v_label
    from jsonb_array_elements(v_marks) m
    left join jsonb_array_elements(v_items) i on i ->> 'id' = m ->> 'item'
   where m ->> 'mark' = 'problem' limit 1;
  if v_label is not null then return jsonb_build_object('mark', 'problem', 'why', 'problem found: ' || v_label); end if;
  if ai ->> 'worry' = 'serious' then return jsonb_build_object('mark', 'problem', 'why', 'the read found something serious'); end if;
  if ai ->> 'unchecked' = 'true' then return jsonb_build_object('mark', 'problem', 'why', 'the numbers could not be copied'); end if;
  if exists (select 1 from jsonb_array_elements(case when jsonb_typeof(ai -> 'checks') = 'array' then ai -> 'checks' else '[]'::jsonb end) c
              where c ->> 'tone' = 'warn') then
    return jsonb_build_object('mark', 'problem', 'why', 'a check of the numbers did not add up');
  end if;
  if exists (select 1 from jsonb_array_elements_text(case when jsonb_typeof(ai -> 'reasons') = 'array' then ai -> 'reasons' else '[]'::jsonb end) r
              where r in ('gambling', 'edited', 'numbers', 'other_name')) then
    return jsonb_build_object('mark', 'problem', 'why', 'the read names betting, editing, numbers or another name');
  end if;

  -- Something missing: the read says so, or it has no mark for one of them.
  select i ->> 'label', m ->> 'mark' into v_label, v_mark
    from jsonb_array_elements(v_items) with ordinality t(i, o)
    left join jsonb_array_elements(v_marks) m on m ->> 'item' = i ->> 'id'
   where m ->> 'mark' is distinct from 'ok'
   order by o limit 1;
  if found then
    return case when v_mark = 'missing' then jsonb_build_object('mark', 'missing', 'why', 'something missing: ' || coalesce(v_label, '?'))
                else jsonb_build_object('mark', 'person', 'why', 'the read could not see: ' || coalesce(v_label, '?')) end;
  end if;

  -- Our own look, never the read's word alone.
  -- Nothing was sent for one of them.
  select i ->> 'label' into v_label
    from jsonb_array_elements(v_items) i
   where not exists (select 1 from jsonb_array_elements(v_files) f
                      where jsonb_typeof(f) = 'object' and f ->> 'item' = i ->> 'id' and coalesce(f ->> 'path', '') <> '')
     and btrim(coalesce(v_answers -> (i ->> 'id') ->> 'text', '')) = ''
   limit 1;
  if v_label is not null then return jsonb_build_object('mark', 'missing', 'why', 'nothing sent: ' || v_label); end if;
  -- A file of a pay or history paper that every read of ours found unreadable.
  if exists (select 1 from jsonb_array_elements(v_files) f
               join jsonb_array_elements(v_items) i on i ->> 'id' = f ->> 'item'
              where app_private.paper_of_item(i) in ('papers_history', 'papers_payslips', 'papers_pay_lands') and coalesce(f ->> 'path', '') <> ''
                and exists (select 1 from public.document_scans s
                             where s.user_id = p.user_id and s.origin = 'proof_request' and s.slot = p.id::text and f ->> 'path' = any (s.paths))
                and not exists (select 1 from public.document_scans s
                                 where s.user_id = p.user_id and s.origin = 'proof_request' and s.slot = p.id::text and f ->> 'path' = any (s.paths)
                                   and coalesce(s.readable, true) and coalesce(s.extracted ->> 'readable', 'true') <> 'false')) then
    return jsonb_build_object('mark', 'missing', 'why', 'a file we could not read');
  end if;
  -- The month of history: our own count of the days decides, as on the loan form.
  if exists (select 1 from jsonb_array_elements(v_items) i where app_private.paper_of_item(i) = 'papers_history')
     and not app_private.papers_history_ok(p.user_id) then
    v_state := app_private.paper_link_state(p.user_id, 'papers_history');
    return case when v_state ->> 'state' = 'not_enough'
                then jsonb_build_object('mark', 'missing', 'why', 'the history is not the whole last month')
                else jsonb_build_object('mark', 'person', 'why', 'the history: our count of its days is not sure') end;
  end if;
  -- The payslips for the whole month: the same.
  if exists (select 1 from jsonb_array_elements(v_items) i where app_private.paper_of_item(i) = 'papers_payslips')
     and not app_private.paper_slips_full(p.user_id) then
    v_state := app_private.paper_link_state(p.user_id, 'papers_payslips');
    return case when v_state ->> 'state' = 'not_enough'
                then jsonb_build_object('mark', 'missing', 'why', 'the payslips do not cover the whole month')
                else jsonb_build_object('mark', 'person', 'why', 'the payslips: the month could not be worked out') end;
  end if;
  -- Where the pay arrives: only our own look for the pay in it settles that (pay_landings, papers_after_landing).
  if exists (select 1 from jsonb_array_elements(v_items) i where app_private.paper_of_item(i) = 'papers_pay_lands')
     and (select l.status from public.pay_landings l where l.user_id = p.user_id) is distinct from 'landed' then
    return jsonb_build_object('mark', 'person', 'why', 'where the pay arrives: the pay is not seen in it yet');
  end if;

  return jsonb_build_object('mark', 'clean');
exception when others then
  raise warning 'link_mark(%): %', p_id, sqlerrm;
  return jsonb_build_object('mark', 'wait', 'why', 'could not be worked out just now');
end;
$$;
revoke all on function app_private.link_mark(uuid) from public, anon, authenticated;
comment on function app_private.link_mark(uuid) is
  'One answered link nobody has reviewed: clean (every asked thing is marked ok and nothing is flagged), missing, problem, person or wait. Null = not waiting.';

-- ── 2 ── clean links close by themselves ────────────────────────────────────────────────────────────────────────────
create or replace function app_private.links_mark_themselves(p_dry boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  m jsonb;
  v_seen int := 0;
  v_closed int := 0;
  v_marks jsonb := '[]'::jsonb;
begin
  if not p_dry and coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'links_mark_themselves'), 'on') = 'off' then
    return jsonb_build_object('off', true);
  end if;
  for r in
    select q.id from public.proof_requests q
     where q.status = 'submitted' and q.review is null
       -- ten minutes: the read and our own look at the files come just after the send
       and q.submitted_at between now() - interval '30 days' and now() - interval '10 minutes'
     order by q.submitted_at
  loop
    v_seen := v_seen + 1;
    m := app_private.link_mark(r.id);
    if p_dry then
      v_marks := v_marks || jsonb_build_array(jsonb_build_object('link', left(r.id::text, 8)) || coalesce(m, '{}'::jsonb));
      continue;
    end if;
    continue when m ->> 'mark' is distinct from 'clean';
    update public.proof_requests
       set review = 'ok', status = 'reviewed', reviewed_at = now(), reviewed_by = 'Papers read clean'
     where id = r.id and status = 'submitted' and review is null;
    if found then v_closed := v_closed + 1; end if;
  end loop;
  return jsonb_build_object('seen', v_seen, 'closed', v_closed) || case when p_dry then jsonb_build_object('marks', v_marks) else '{}'::jsonb end;
end;
$$;
revoke all on function app_private.links_mark_themselves(boolean) from public, anon, authenticated;
comment on function app_private.links_mark_themselves(boolean) is
  'Every 30 minutes: an answered link whose every paper is marked ok closes by itself (reviewed_by Papers read clean). dry = only say what it would do.';

insert into public.telegram_bot_settings (key, value, description)
values ('links_mark_themselves', 'on', 'on = an answered link whose every paper reads fine closes by itself, no "Looks good" tap. off = a person taps, as before.')
on conflict (key) do nothing;

-- ── 3 ── closed by itself is never "a person looked at it for betting" ─────────────────────────────────────────────
-- paper_not_checked lists a money history on a link that no person has looked at since it was sent. Its list of
-- automatic closers gets ours, so a history the betting check has not read in full is still named after the close.
do $$
declare
  c_old constant text := $x$not in ('Papers pass', 'Papers rule', 'Signed by them')$x$;
  c_new constant text := $x$not in ('Papers pass', 'Papers rule', 'Papers read clean', 'Signed by them')$x$;
  v_def text;
begin
  select pg_get_functiondef(f.oid) into v_def
    from pg_proc f join pg_namespace n on n.oid = f.pronamespace
   where n.nspname = 'app_private' and f.proname = 'paper_not_checked';
  if v_def is null then raise exception 'paper_not_checked is gone'; end if;
  if position(c_new in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, c_old, ''))) / length(c_old) <> 1 then
    raise exception 'paper_not_checked: its list of automatic closers is not there once';
  end if;
  execute replace(v_def, c_old, c_new);
end;
$$;

-- ── 4 ── every 30 minutes, on the shared connection (docs/SCHEDULED_JOBS.md) ───────────────────────────────────────
select cron.schedule('links-mark-themselves-30min', '14,44 * * * *', 'select app_private.links_mark_themselves()');
insert into private.cron_tasks (jobname, every_min, offset_min, utc_hours, expected_schedule, priority)
values ('links-mark-themselves-30min', 30, 14, null, '14,44 * * * *', 60)
on conflict (jobname) do nothing;
select private.cron_fold('links-mark-themselves-30min');
