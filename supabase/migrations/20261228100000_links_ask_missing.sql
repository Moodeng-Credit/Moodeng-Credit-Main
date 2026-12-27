-- A paper on a link is still missing: the app asks again by itself (George, 2026-12-28: "no more manual ever", "Build it").
--
-- Before: app_private.link_mark said "missing", and the link then waited for a person to tap "Ask again" and type what to
-- send (6 of the 20 links that waited on 12-28; each had already answered the AI's questions once).
-- Now: every 30 minutes, 8 am to 9 pm in Manila, the links marked "missing" go to kyc-cross-check
-- ({"proof_ask_missing": id}, _shared/askMissing.ts). It writes the note in fixed sentences, opens the link again and
-- sends the same "Ask again" message a person's tap sends. At most twice for one link, never to someone we said no to,
-- never a link about betting, with a problem found, or where they say they can't get the paper: a person decides those.
--
-- Switch telegram_bot_settings.links_ask_missing: on | off. It starts OFF: George reads the sentences first.
-- Also here: a link that was asked for again and came back is "submitted" with review "ask_again" still on it. link_mark
-- and links_mark_themselves skipped those (they looked for review null), so they waited for a person whatever the read
-- said. They now count as waiting, like a first send.

-- ── 1 ── how often the app asked, and the send it left to a person ───────────────────────────────────────────────────
alter table public.proof_requests
  add column if not exists app_asks smallint not null default 0,
  add column if not exists app_ask_skip integer;
comment on column public.proof_requests.app_asks is 'How many times the app itself asked again for something missing (askMissing.ts). At most 2, then a person.';
comment on column public.proof_requests.app_ask_skip is 'The send (submit_count) the app could not ask about in fixed words: a person does.';

insert into public.telegram_bot_settings (key, value) values ('links_ask_missing', 'off') on conflict (key) do nothing;

-- ── 2 ── link_mark: says which kind of missing ("code"), counts a link that came back, waits for a read of new answers ─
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
  -- Waiting for us = sent and not decided. A link that was asked for again and came back still carries "ask_again".
  if not found or p.status <> 'submitted' or p.submitted_at is null or not (p.review is null or (p.review = 'ask_again' and p.submitted_at > coalesce(p.reviewed_at, '-infinity'::timestamptz))) then
    return null;
  end if;
  v_items := case when jsonb_typeof(p.items) = 'array' then p.items else '[]'::jsonb end;
  v_answers := case when jsonb_typeof(p.answers) = 'object' then p.answers else '{}'::jsonb end;
  v_files := case when jsonb_typeof(p.files) = 'array' then p.files else '[]'::jsonb end;
  ai := case when jsonb_typeof(p.ai_read) = 'object' then p.ai_read end;
  v_at := app_private.stage_ts(ai ->> 'at');
  -- Their answers to our questions about this send are newer than the read: it is being read again.
  if ai is null or v_at is null or v_at < p.submitted_at
     or v_at < coalesce(app_private.stage_ts(p.ai_ask ->> 'done_at'), '-infinity'::timestamptz) then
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
    return case when v_mark = 'missing' then jsonb_build_object('mark', 'missing', 'code', 'read', 'why', 'something missing: ' || coalesce(v_label, '?'))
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
  if v_label is not null then return jsonb_build_object('mark', 'missing', 'code', 'nothing', 'why', 'nothing sent: ' || v_label); end if;
  -- A file of a pay or history paper that every read of ours found unreadable.
  if exists (select 1 from jsonb_array_elements(v_files) f
               join jsonb_array_elements(v_items) i on i ->> 'id' = f ->> 'item'
              where app_private.paper_of_item(i) in ('papers_history', 'papers_payslips', 'papers_pay_lands') and coalesce(f ->> 'path', '') <> ''
                and exists (select 1 from public.document_scans s
                             where s.user_id = p.user_id and s.origin = 'proof_request' and s.slot = p.id::text and f ->> 'path' = any (s.paths))
                and not exists (select 1 from public.document_scans s
                                 where s.user_id = p.user_id and s.origin = 'proof_request' and s.slot = p.id::text and f ->> 'path' = any (s.paths)
                                   and coalesce(s.readable, true) and coalesce(s.extracted ->> 'readable', 'true') <> 'false')) then
    return jsonb_build_object('mark', 'missing', 'code', 'unreadable', 'why', 'a file we could not read');
  end if;
  -- The month of history: our own count of the days decides, as on the loan form.
  if exists (select 1 from jsonb_array_elements(v_items) i where app_private.paper_of_item(i) = 'papers_history')
     and not app_private.papers_history_ok(p.user_id) then
    v_state := app_private.paper_link_state(p.user_id, 'papers_history');
    return case when v_state ->> 'state' = 'not_enough'
                then jsonb_build_object('mark', 'missing', 'code', 'history', 'why', 'the history is not the whole last month')
                else jsonb_build_object('mark', 'person', 'why', 'the history: our count of its days is not sure') end;
  end if;
  -- The payslips for the whole month: the same.
  if exists (select 1 from jsonb_array_elements(v_items) i where app_private.paper_of_item(i) = 'papers_payslips')
     and not app_private.paper_slips_full(p.user_id) then
    v_state := app_private.paper_link_state(p.user_id, 'papers_payslips');
    return case when v_state ->> 'state' = 'not_enough'
                then jsonb_build_object('mark', 'missing', 'code', 'payslips', 'why', 'the payslips do not cover the whole month')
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

-- The 30-minute close: a link that came back after "Ask again" counts too.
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
     where q.status = 'submitted' and (q.review is null or (q.review = 'ask_again' and q.submitted_at > coalesce(q.reviewed_at, '-infinity'::timestamptz)))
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
     where id = r.id and status = 'submitted' and (review is null or review = 'ask_again');
    if found then v_closed := v_closed + 1; end if;
  end loop;
  return jsonb_build_object('seen', v_seen, 'closed', v_closed) || case when p_dry then jsonb_build_object('marks', v_marks) else '{}'::jsonb end;
end;
$$;

-- ── 3 ── for kyc-cross-check only (the service role) ────────────────────────────────────────────────────────────────
-- What link_mark says, how often the app asked, and whether this send is left to a person.
create or replace function public.link_missing(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(app_private.link_mark(q.id), '{}'::jsonb)
         || jsonb_build_object('app_asks', q.app_asks, 'skip', q.app_asks >= 2 or q.app_ask_skip is not distinct from q.submit_count)
    from public.proof_requests q where q.id = p_id;
$$;

-- The app could not put it in fixed words: this send stays with a person, and the job does not come back to it.
create or replace function public.link_ask_skip(p_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.proof_requests set app_ask_skip = submit_count where id = p_id and status = 'submitted';
$$;

-- "Ask again", done by the app. It looks once more that the link still waits and something is still missing, so two runs
-- never ask twice. 'Papers ask again' starts with 'Papers ': no person looked (see paper_not_checked below).
create or replace function public.link_ask_again_by_app(p_id uuid, p_note text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  m jsonb;
begin
  if length(btrim(coalesce(p_note, ''))) < 10 then return false; end if;
  m := app_private.link_mark(p_id);
  if m ->> 'mark' is distinct from 'missing' then return false; end if;
  update public.proof_requests q
     set review = 'ask_again', review_note = left(btrim(p_note), 500), reviewed_at = now(), reviewed_by = 'Papers ask again',
         status = 'open', expires_at = greatest(q.expires_at, now() + interval '7 days'), app_asks = q.app_asks + 1
   where q.id = p_id and q.status = 'submitted' and q.app_asks < 2
     and exists (select 1 from public.users u
                  where u.id = q.user_id and u.loan_access_status is distinct from 'rejected' and u.blocked_for_good_at is null);
  return found;
end;
$$;

revoke all on function public.link_missing(uuid) from public, anon, authenticated;
revoke all on function public.link_ask_skip(uuid) from public, anon, authenticated;
revoke all on function public.link_ask_again_by_app(uuid, text) from public, anon, authenticated;
grant execute on function public.link_missing(uuid) to service_role;
grant execute on function public.link_ask_skip(uuid) to service_role;
grant execute on function public.link_ask_again_by_app(uuid, text) to service_role;

-- ── 4 ── the job: which links, a few a run ──────────────────────────────────────────────────────────────────────────
-- select app_private.links_ask_missing(true) = which links it would hand over now, switch on or off, day or night.
create or replace function app_private.links_ask_missing(p_dry boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  m jsonb;
  v_seen int := 0;
  v_asked int := 0;
  v_would jsonb := '[]'::jsonb;
begin
  if not p_dry then
    if coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'links_ask_missing'), 'off') <> 'on' then
      return jsonb_build_object('off', true);
    end if;
    if extract(hour from now() at time zone 'Asia/Manila') not between 8 and 20 then return jsonb_build_object('night', true); end if;
  end if;
  for r in
    select q.id from public.proof_requests q
      join public.users u on u.id = q.user_id
     where q.status = 'submitted' and (q.review is null or (q.review = 'ask_again' and q.submitted_at > coalesce(q.reviewed_at, '-infinity'::timestamptz)))
       -- twenty minutes: the read, our own look at the files and the AI's questions come just after the send
       and q.submitted_at between now() - interval '14 days' and now() - interval '20 minutes'
       and q.app_asks < 2 and q.app_ask_skip is distinct from q.submit_count
       and u.loan_access_status is distinct from 'rejected' and u.blocked_for_good_at is null
       -- Our questions about this send are on their screen and not a day old: their answer may bring what is missing.
       and not (case when jsonb_typeof(q.ai_ask -> 'list') = 'array' then jsonb_array_length(q.ai_ask -> 'list') > 0 else false end
                and q.ai_ask ->> 'done_at' is null
                and coalesce(app_private.stage_ts(q.ai_ask ->> 'at'), '-infinity'::timestamptz) > now() - interval '24 hours')
     order by q.submitted_at desc
  loop
    v_seen := v_seen + 1;
    m := app_private.link_mark(r.id);
    continue when m ->> 'mark' is distinct from 'missing';
    v_asked := v_asked + 1;
    if p_dry then
      v_would := v_would || jsonb_build_array(jsonb_build_object('id', r.id, 'code', m ->> 'code', 'why', m ->> 'why'));
    else
      perform app_private.proof_request_call('proof_ask_missing', r.id);
      exit when v_asked >= 5;
    end if;
  end loop;
  return jsonb_build_object('seen', v_seen, 'asked', v_asked) || case when p_dry then jsonb_build_object('would', v_would) else '{}'::jsonb end;
end;
$$;

revoke all on function app_private.links_ask_missing(boolean) from public, anon, authenticated;

-- ── 5 ── an ask by the app is not a person looking at the file for betting ──────────────────────────────────────────
-- paper_not_checked takes "Ask again" as a person's tap. Ours is not one: its name joins the automatic closers.
do $$
declare
  v_def text;
  c_old constant text := $q$'Papers read clean', 'Signed by them')$q$;
  c_new constant text := $q$'Papers read clean', 'Papers ask again', 'Signed by them')$q$;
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

-- ── 6 ── every 30 minutes, on the shared connection (docs/SCHEDULED_JOBS.md) ───────────────────────────────────────
select cron.schedule('links-ask-missing-30min', '24,54 * * * *', 'select app_private.links_ask_missing()');
insert into private.cron_tasks (jobname, every_min, offset_min, utc_hours, expected_schedule, priority)
values ('links-ask-missing-30min', 30, 24, null, '24,54 * * * *', 60)
on conflict (jobname) do nothing;
select private.cron_fold('links-ask-missing-30min');
