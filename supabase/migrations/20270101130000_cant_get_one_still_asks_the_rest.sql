-- "I can't get this" about one paper no longer stops the ask for another one (2027-01-01).
--
-- A new applicant got a link with three papers. The history they sent showed a few hours of one day, the bill was fine, and for "Where your
-- pay arrives" they tapped "I don't have this". Nobody asked for the rest of the history: one "can't get this" made the whole link wait for a
-- person. And the page said "Thanks, we got it!" with a green tick on all three: it ticked what was sent, not what was enough.
--
-- 1) link_mark: a link with a "can't get this", no sign of a problem, and ANOTHER paper the read marked missing is now "missing", so the app asks
--    for that one. The new key "also" says what they can't get: a person still decides that. Every other link gets the mark it had.
-- 2) paper_link_state: while the app has sent the link back for the other paper, what they said they can't get still waits for a person. It is
--    not called missing, so nobody asks for it by another door.
-- 3) get_proof_request gives "rows" on a sent link: for each paper one word, ok | more | reading | told, and nothing else. No days, no
--    amounts: the page needs no sign-in. A problem looks like "ok" there: a person looks, and we never say what we found.
-- 3b) proof_takes_more: a sent link of the papers rule takes more files while one of its papers is "not complete yet".
-- 3c) admin_link_marks passes "also" on, so Admin never says "Nothing to do" about a link where a person still decides one paper.
-- 4) A rule for the team's posts: an AI read that waits for a person ("your decision") is one to act on.
--
-- Nothing is sent by this file. Safe to run again. Can go before or after the page and the functions.
-- Dry run: supabase/queries/dryrun_20270101130000_cant_get_one_still_asks_the_rest.sql. Test: supabase/tests/cant_get_one_still_asks_the_rest.sh
-- ROLLBACK: take the pieces marked 20270101130000 out again. The three functions here are the live ones of 2027-01-01 with only those pieces
-- added. What they were built from: link_mark = 20261230020000 with the pieces of 20261230150000, 20261231110000, 20261231200000 and
-- 20261231210000; paper_link_state = 20261215250000 with the pieces of 20261223200000, 20261227230000, 20261230150000 and
-- 20261231110000; get_proof_request = 20261223150000 with the "terms" piece of 20261223180000. Then drop function
-- app_private.link_rows_seen(public.proof_requests), and delete from public.team_post_rules where label = 'link reads that wait for a person'.
-- proof_takes_more = 20261226190000 as it is; admin_link_marks is in no earlier file here: its text before is the one below without the line 'also'.

-- ── 1 ── ───────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION app_private.link_mark(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  v_paper text;
  -- 20270101130000: "I can't get this" stands for its own paper only
  v_cant boolean := false;
  v_cant_person jsonb := jsonb_build_object('mark', 'person', 'why', 'they say they cannot get one of them: a person decides');
  v_cant_labels text;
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
  -- 20270101130000: still a person for that one, but ANOTHER paper the read found missing is asked for (below). Nothing else changes.
  v_cant := exists (select 1 from jsonb_each(v_answers) a where jsonb_typeof(a.value) = 'object' and a.value ->> 'missing' = 'true');
  if v_cant then
    select left(string_agg(coalesce(i ->> 'label', i ->> 'id'), ', ' order by o), 200) into v_cant_labels
      from jsonb_array_elements(v_items) with ordinality t(i, o)
     where v_answers -> (i ->> 'id') ->> 'missing' = 'true';
  end if;

  -- Problem found. (20270101130000: next to a "can't get this" it is said as before: a person decides.)
  select coalesce(i ->> 'label', m ->> 'item') into v_label
    from jsonb_array_elements(v_marks) m
    left join jsonb_array_elements(v_items) i on i ->> 'id' = m ->> 'item'
   where m ->> 'mark' = 'problem' limit 1;
  if v_label is not null then return case when v_cant then v_cant_person else jsonb_build_object('mark', 'problem', 'why', 'problem found: ' || v_label) end; end if;
  if ai ->> 'worry' = 'serious' then return case when v_cant then v_cant_person else jsonb_build_object('mark', 'problem', 'why', 'the read found something serious') end; end if;
  if ai ->> 'unchecked' = 'true' then return case when v_cant then v_cant_person else jsonb_build_object('mark', 'problem', 'why', 'the numbers could not be copied') end; end if;
  if exists (select 1 from jsonb_array_elements(case when jsonb_typeof(ai -> 'checks') = 'array' then ai -> 'checks' else '[]'::jsonb end) c
              where c ->> 'tone' = 'warn') then
    return case when v_cant then v_cant_person else jsonb_build_object('mark', 'problem', 'why', 'a check of the numbers did not add up') end;
  end if;
  if exists (select 1 from jsonb_array_elements_text(case when jsonb_typeof(ai -> 'reasons') = 'array' then ai -> 'reasons' else '[]'::jsonb end) r
              where r in ('gambling', 'edited', 'numbers', 'other_name')) then
    return case when v_cant then v_cant_person else jsonb_build_object('mark', 'problem', 'why', 'the read names betting, editing, numbers or another name') end;
  end if;

  -- Something missing: the read says so, or it has no mark for one of them.
  select i ->> 'label', m ->> 'mark', app_private.paper_of_item(i) into v_label, v_mark, v_paper
    from jsonb_array_elements(v_items) with ordinality t(i, o)
    left join jsonb_array_elements(v_marks) m on m ->> 'item' = i ->> 'id'
   where m ->> 'mark' is distinct from 'ok'
     -- 20270101130000: not the one they say they can't get
     and not (v_cant and coalesce(v_answers -> (i ->> 'id') ->> 'missing', '') = 'true')
   order by o limit 1;
  if found then
    return case when v_mark = 'missing' then app_private.link_stop(p.user_id, v_paper, p.submitted_at, jsonb_build_object('mark', 'missing', 'code', 'read', 'why', 'something missing: ' || coalesce(v_label, '?'))
                       || case when v_cant then jsonb_build_object('also', 'they say they cannot get: ' || coalesce(v_cant_labels, 'one of them')) else '{}'::jsonb end)
                when v_cant then v_cant_person
                else jsonb_build_object('mark', 'person', 'why', 'the read could not see: ' || coalesce(v_label, '?')) end;
  end if;

  -- 20270101130000: only the read's own "missing" opens an ask next to a "can't get this", never our own look below.
  if v_cant then return v_cant_person; end if;

  -- Our own look, never the read's word alone.
  -- Nothing was sent for one of them.
  select i ->> 'label', app_private.paper_of_item(i) into v_label, v_paper
    from jsonb_array_elements(v_items) i
   where not exists (select 1 from jsonb_array_elements(v_files) f
                      where jsonb_typeof(f) = 'object' and f ->> 'item' = i ->> 'id' and coalesce(f ->> 'path', '') <> '')
     and btrim(coalesce(v_answers -> (i ->> 'id') ->> 'text', '')) = ''
   limit 1;
  if v_label is not null then return app_private.link_stop(p.user_id, v_paper, p.submitted_at, jsonb_build_object('mark', 'missing', 'code', 'nothing', 'why', 'nothing sent: ' || v_label)); end if;
  -- 20261231210000: a file we have no copy of. Before our own count of days and payslips: that would ask them for what they have sent.
  if exists (select 1 from app_private.link_files_left(p.id)) then
    return jsonb_build_object('mark', 'person', 'why', 'nobody looked at ' || left((select string_agg(l.name, ', ') from app_private.link_files_left(p.id) l), 300) || ' yet: we could not make our copy of it');
  end if;
  -- A file of a pay or history paper that every read of ours found unreadable.
  select app_private.paper_of_item(i) into v_paper
    from jsonb_array_elements(v_files) f
               join jsonb_array_elements(v_items) i on i ->> 'id' = f ->> 'item'
              where app_private.paper_of_item(i) in ('papers_history', 'papers_payslips', 'papers_pay_lands') and coalesce(f ->> 'path', '') <> ''
                -- 20261231110000: not the old file next to a newer answer
                and not exists (select 1 from app_private.link_files_now(p.id, app_private.paper_of_item(i)) n where n.path = f ->> 'path' and n.turn = 'old')
                and exists (select 1 from public.document_scans s
                             where s.user_id = p.user_id and s.origin = 'proof_request' and s.slot = p.id::text and f ->> 'path' = any (s.paths))
                and not exists (select 1 from public.document_scans s
                                 where s.user_id = p.user_id and s.origin = 'proof_request' and s.slot = p.id::text and f ->> 'path' = any (s.paths)
                                   and coalesce(s.readable, true) and coalesce(s.extracted ->> 'readable', 'true') <> 'false')
   limit 1;
  if found then
    return app_private.link_stop(p.user_id, v_paper, p.submitted_at, jsonb_build_object('mark', 'missing', 'code', 'unreadable', 'why', 'a file we could not read'));
  end if;
  -- 20261230150000: the PDF that names who got the "Web Pay" payments.
  if not app_private.web_pay_link_done(p.user_id, v_items) then
    return jsonb_build_object('mark', 'person', 'why', 'the GCash PDF with the days we asked about is not here yet');
  end if;
  -- The month of history: our own count of the days decides, as on the loan form.
  if exists (select 1 from jsonb_array_elements(v_items) i where i ->> 'id' is distinct from 'web_pay_pdf' and app_private.paper_of_item(i) = 'papers_history')
     and not app_private.papers_history_ok(p.user_id) then
    v_state := app_private.paper_link_state(p.user_id, 'papers_history');
    if v_state ->> 'state' = 'reading' then return jsonb_build_object('mark', 'wait', 'why', 'not read yet'); end if;
    return case when v_state ->> 'state' = 'not_enough'
                then app_private.link_stop(p.user_id, 'papers_history', p.submitted_at, jsonb_build_object('mark', 'missing', 'code', 'history', 'why', 'the history is not the whole last month'))
                else jsonb_build_object('mark', 'person', 'why', 'the history: our count of its days is not sure') end;
  end if;
  -- The payslips for the whole month: the same.
  if exists (select 1 from jsonb_array_elements(v_items) i where app_private.paper_of_item(i) = 'papers_payslips')
     and not app_private.paper_slips_full(p.user_id) then
    v_state := app_private.paper_link_state(p.user_id, 'papers_payslips');
    if v_state ->> 'state' = 'reading' then return jsonb_build_object('mark', 'wait', 'why', 'not read yet'); end if;
    return case when v_state ->> 'state' = 'not_enough'
                then app_private.link_stop(p.user_id, 'papers_payslips', p.submitted_at, jsonb_build_object('mark', 'missing', 'code', 'payslips', 'why', 'the payslips do not cover the whole month'))
                else jsonb_build_object('mark', 'person', 'why', 'the payslips: the month could not be worked out') end;
  end if;
  -- Where the pay arrives: only our own look for the pay in it settles that (pay_landings, papers_after_landing).
  if exists (select 1 from jsonb_array_elements(v_items) i where app_private.paper_of_item(i) = 'papers_pay_lands')
     and (select l.status from public.pay_landings l where l.user_id = p.user_id) is distinct from 'landed' then
    return jsonb_build_object('mark', 'person', 'why', 'where the pay arrives: the pay is not seen in it yet');
  end if;

  -- 20261231200000: a look at one of its files gave no answer. The later look takes this away, and then it closes.
  v_label := app_private.papers_not_looked(p.user_id, p.id);
  if v_label is not null then return jsonb_build_object('mark', 'person', 'why', v_label); end if;
  -- 20261231210000: a sign on one of its files.
  v_label := app_private.link_signs(p.id);
  if v_label is not null then return jsonb_build_object('mark', 'person', 'why', v_label); end if;

  return jsonb_build_object('mark', 'clean');
exception when others then
  raise warning 'link_mark(%): %', p_id, sqlerrm;
  return jsonb_build_object('mark', 'wait', 'why', 'could not be worked out just now');
end;
$function$;

-- ── 2 ── ───────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION app_private.paper_link_state(p_user uuid, p_paper text, p_medical boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_own text[] := app_private.paper_link_items(p_paper);
  v_types text[] := case p_paper when 'papers_history' then array['gcash_history', 'maya_history', 'bank_statement']
                                 when 'papers_payslips' then array['payslip', 'coe', 'salary_notice', 'contract'] end;
  v_today date := (now() at time zone 'Asia/Manila')::date;
  f record;
  q record;
  v_reads int;
  v_match int;
  v_span int;
  v_another timestamptz;
begin
  if v_own is null then return null; end if;
  for f in
    select p.id, p.status, p.review, p.reviewed_at, coalesce(p.submitted_at, p.created_at) as sent, x->>'item' as item, x->>'path' as path,
           (select i from jsonb_array_elements(case when jsonb_typeof(p.items) = 'array' then p.items else '[]'::jsonb end) i
            where jsonb_typeof(i) = 'object' and i->>'id' = x->>'item' limit 1) as spec
    from public.proof_requests p
    cross join lateral jsonb_array_elements(case when jsonb_typeof(p.files) = 'array' then p.files else '[]'::jsonb end) x
    where p.user_id = p_user and coalesce(p.submitted_at, p.created_at) >= now() - interval '90 days'
      and (p.status = 'submitted' or (p.status = 'reviewed' and p.review = 'ok' and x->>'item' is distinct from 'web_pay_pdf'))
      and jsonb_typeof(x) = 'object' and coalesce(x->>'path', '') <> ''
      and (x->>'item' = any(v_own)
           or (v_types is not null and (x->>'item' = 'remittance' or x->>'item' like 'p\_%')))
    order by coalesce(p.submitted_at, p.created_at) desc
  loop
    -- The bill: the medical row counts only the medical paper, the bill row never it.
    if p_paper = 'papers_bill' and ((f.item = 'cf_bills' and p_medical)
        or (f.item = 'papers_bill' and (coalesce(f.spec->>'paper_kind', '') = 'medical' or f.spec->>'label' = 'The prescription or hospital bill') <> p_medical)) then
      continue;
    end if;
    -- 20261231110000: it came back after "ask again". A new file that waits for its read comes first; an old one next to a newer answer never.
    if f.status = 'submitted' and f.review = 'ask_again' then
      if f.item = any(v_own) and exists (select 1 from app_private.link_files_now(f.id, p_paper) n where n.own and n.turn = 'unread') then
        return jsonb_build_object('state', app_private.unread_state(f.sent), 'sent', f.sent);
      end if;
      continue when exists (select 1 from app_private.link_files_now(f.id, p_paper) n where n.path = f.path and n.turn = 'old');
    end if;
    -- This file's reads (after a send-back, only those of the new send).
    select count(*), count(*) filter (where v_types is null or t.typ = any(v_types)) into v_reads, v_match
    from (select coalesce(d.doc_type, d.extracted->>'doc_type') as typ from public.document_scans d
          where d.user_id = p_user and d.origin = 'proof_request' and d.slot = f.id::text and f.path = any(d.paths)
            and (f.review is distinct from 'ask_again' or d.created_at > coalesce(f.reviewed_at, '-infinity'::timestamptz))) t;
    continue when f.item = 'work' and v_match = 0;
    continue when (f.item = 'remittance' or f.item like 'p\_%') and v_reads > 0 and v_match = 0;
    -- A sent file of this paper whose read itself shows the one thing to fix.
    if f.status = 'submitted' and f.item = any(v_own) and v_match > 0 then
      if p_paper = 'papers_history' then
        select max(app_private.paper_span_days(d.extracted, d.created_at)) into v_span
        from public.document_scans d
        where d.user_id = p_user and d.origin = 'proof_request' and d.slot = f.id::text and f.path = any(d.paths)
          and (f.review is distinct from 'ask_again' or d.created_at > coalesce(f.reviewed_at, '-infinity'::timestamptz))
          and coalesce(d.doc_type, d.extracted->>'doc_type') = any(v_types)
          and coalesce(d.readable, true) and coalesce(d.extracted->>'readable', 'true') <> 'false'
          and app_private.evidence_try_date(d.extracted->>'period_start') is not null;
        if v_span is not null and app_private.history_two_months(p_user) then
          return jsonb_build_object('state', 'not_enough', 'code', 'short_history', 'days', app_private.history_days_together(p_user), 'sent', f.sent);
        end if;
        if v_span is not null then
          return jsonb_build_object('state', 'not_enough', 'code', case when v_span >= 28 then 'old_history' else 'short_history' end,
                                    'days', case when v_span < 28 then v_span end, 'sent', f.sent);
        end if;
      elsif p_paper = 'papers_payslips' then
        select count(*) as n,
               count(*) filter (where upper(coalesce(d.extracted->>'currency', 'PHP')) <> 'PHP') as foreign_pay,
               count(*) filter (where app_private.evidence_try_date(sl->>'period_start') is null
                                   or app_private.evidence_try_date(sl->>'period_end') is null) as undated,
               max(app_private.evidence_try_date(sl->>'period_end')) as newest,
               sum(app_private.evidence_try_date(sl->>'period_end') - app_private.evidence_try_date(sl->>'period_start') + 1) as days
          into q
        from public.document_scans d
        cross join lateral jsonb_array_elements(case when jsonb_typeof(d.extracted->'slips') = 'array' and jsonb_array_length(d.extracted->'slips') > 0
                                                     then d.extracted->'slips'
                                                     else jsonb_build_array(jsonb_build_object('period_start', d.extracted->>'period_start', 'period_end', d.extracted->>'period_end')) end) sl
        where d.user_id = p_user and d.origin = 'proof_request' and d.slot = f.id::text and f.path = any(d.paths)
          and (f.review is distinct from 'ask_again' or d.created_at > coalesce(f.reviewed_at, '-infinity'::timestamptz))
          and coalesce(d.doc_type, d.extracted->>'doc_type') = 'payslip';
        if q.n > 0 and q.foreign_pay = 0 and q.undated = 0 and q.newest >= v_today - 75 and q.days < 27 then
          return jsonb_build_object('state', 'not_enough', 'code', 'half_month', 'sent', f.sent);
        end if;
      end if;
    end if;
    -- All of it was read and is clearly another paper: still missing, unless an earlier link of theirs has it.
    if f.status = 'submitted' and f.item = any(v_own) and v_reads > 0 and v_match = 0 and app_private.link_paper_is_another(f.id, p_paper) then
      v_another := coalesce(v_another, f.sent);
      continue;
    end if;
    return jsonb_build_object('state', 'waiting_team', 'sent', f.sent);
  end loop;
  -- "I can't get this" on a link nobody has looked at yet: a person decides, so not asked again either.
  select coalesce(p.submitted_at, p.created_at) as sent into f
  from public.proof_requests p
  cross join lateral jsonb_array_elements(case when jsonb_typeof(p.items) = 'array' then p.items else '[]'::jsonb end) i
  -- 20270101130000: also while the app has sent the link back for ANOTHER paper: what they said about this one stands
  where p.user_id = p_user and (p.status = 'submitted' or (p.status = 'open' and p.review = 'ask_again' and p.reviewed_by = 'Papers ask again')) and coalesce(p.submitted_at, p.created_at) >= now() - interval '90 days'
    and i->>'id' is distinct from 'web_pay_pdf' and app_private.paper_of_item(i) = case when p_paper = 'papers_bill' and p_medical then 'papers_bill_medical' else p_paper end
    and jsonb_typeof(p.answers) = 'object' and p.answers->(i->>'id')->>'missing' = 'true'
  order by coalesce(p.submitted_at, p.created_at) desc limit 1;
  if found then return jsonb_build_object('state', 'waiting_team', 'sent', f.sent); end if;
  if v_another is not null then return jsonb_build_object('state', 'not_enough', 'code', 'wrong_paper', 'sent', v_another); end if;
  return null;
exception when others then
  raise warning 'paper_link_state(%, %): %', p_user, p_paper, sqlerrm;
  return null;
end;
$function$;

-- ── 3 ── ───────────────────────────────────────────────────────────────────────
-- For each paper they sent something for: ok | more | reading | told. Read by anyone who has the link, on every load: words only, and cheap.
create or replace function app_private.link_rows_seen(r public.proof_requests)
returns jsonb
language plpgsql
stable security definer
set search_path to ''
as $function$
declare
  ai jsonb := case when jsonb_typeof(r.ai_read) = 'object' then r.ai_read end;
  v_answers jsonb := case when jsonb_typeof(r.answers) = 'object' then r.answers else '{}'::jsonb end;
  v_at timestamptz := app_private.stage_ts(ai ->> 'at');
  -- Their last word: the send, or their answers to our questions about it (link_mark waits for the read after both).
  v_sent timestamptz := greatest(r.submitted_at, app_private.stage_ts(r.ai_ask ->> 'done_at'));
  v_unread boolean := v_at is null or v_at < v_sent;
  i jsonb;
  v_id text;
  v_file boolean;
  v_paper text;
  v_word text;
  v_out jsonb := '{}'::jsonb;
begin
  for i in
    select x from jsonb_array_elements(case when jsonb_typeof(r.items) = 'array' then r.items else '[]'::jsonb end) x
     where jsonb_typeof(x) = 'object' and x ->> 'kind' = 'proof' and x ->> 'id' is not null
  loop
    v_id := i ->> 'id';
    v_word := null;
    v_file := exists (select 1 from jsonb_array_elements(case when jsonb_typeof(r.files) = 'array' then r.files else '[]'::jsonb end) f
                       where jsonb_typeof(f) = 'object' and f ->> 'item' = v_id and coalesce(f ->> 'path', '') <> '');
    -- "I can't get this" is their word about this paper, also next to an older file of it: a person decides, so never "not complete yet".
    if v_answers -> v_id ->> 'missing' = 'true' then
      v_out := v_out || jsonb_build_object(v_id, 'told');
      continue;
    end if;
    continue when not v_file and btrim(coalesce(v_answers -> v_id ->> 'text', '')) = '';
    if v_unread then
      -- A read that has not come after a quarter of an hour is not coming by itself: no word then, and the page looks as it always did.
      if v_sent > now() - interval '15 minutes' then v_out := v_out || jsonb_build_object(v_id, 'reading'); end if;
      continue;
    end if;
    -- Betting and agent items: a person decides those, whatever the read says. They never read "not complete yet" here.
    if v_id like 'bet\_%' or v_id like 'agent\_%' then
      v_out := v_out || jsonb_build_object(v_id, 'ok');
      continue;
    end if;
    -- The history and the payslips: our own count, as in link_mark. It also knows what came in another way.
    v_paper := case when v_id <> 'web_pay_pdf' then app_private.paper_of_item(i) end;
    if v_paper in ('papers_history', 'papers_payslips') then
      if (v_paper = 'papers_history' and app_private.papers_history_ok(r.user_id)) or (v_paper = 'papers_payslips' and app_private.paper_slips_full(r.user_id)) then
        v_word := 'ok';
      else
        v_word := case app_private.paper_link_state(r.user_id, v_paper) ->> 'state' when 'reading' then 'reading' when 'not_enough' then 'more' end;
      end if;
    end if;
    -- Any other paper: the read's own mark. A problem is never told here: it looks like "ok".
    v_word := coalesce(v_word, case when exists (
      select 1 from jsonb_array_elements(case when jsonb_typeof(ai -> 'marks') = 'array' then ai -> 'marks' else '[]'::jsonb end) m
       where m ->> 'item' = v_id and m ->> 'mark' = 'missing') then 'more' else 'ok' end);
    v_out := v_out || jsonb_build_object(v_id, v_word);
  end loop;
  return v_out;
exception when others then
  raise warning 'link_rows_seen(%): %', r.id, sqlerrm;
  return '{}'::jsonb;
end;
$function$;
revoke all on function app_private.link_rows_seen(public.proof_requests) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_proof_request(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.proof_requests;
  first_name text;
begin
  if p_token is null or length(p_token) < 20 then return null; end if;
  select * into r from public.proof_requests where token = p_token;
  if not found then return null; end if;
  if r.opened_at is null then
    update public.proof_requests set opened_at = now() where id = r.id;
  end if;
  select split_part(trim(coalesce(u.display_name, '')), ' ', 1) into first_name
  from public.users u where u.id = r.user_id;
  -- An initial ("G.") reads oddly in "Hi G.!" — leave the name out then.
  if length(regexp_replace(coalesce(first_name, ''), '[^[:alpha:]]', '', 'g')) < 2 then first_name := null; end if;

  return jsonb_build_object(
    'first_name', nullif(first_name, ''),
    'message', r.message,
    'items', r.items,
    'stage', case
      when r.status = 'open' and r.expires_at <= now() then 'expired'
      when r.status = 'open' then 'open'
      when r.status = 'submitted' then 'submitted'
      else 'done' end,
    'ask_again', case when r.status = 'open' and r.review = 'ask_again' then r.review_note end,
    'answers', r.answers,
    'file_counts', (
      select coalesce(jsonb_object_agg(item, n), '{}'::jsonb)
      from (select f->>'item' as item, count(*) as n from jsonb_array_elements(r.files) f group by 1) c
    ),
    'submitted_at', r.submitted_at
  ) || case when r.created_by = 'Papers rule' then jsonb_build_object(
    'papers_rule', true,
    'on_file', (select coalesce(jsonb_agg(x->'label' order by o), '[]'::jsonb)
                from jsonb_array_elements(case when jsonb_typeof(r.papers) = 'array' then r.papers else '[]'::jsonb end) with ordinality t(x, o)
                where x->>'done' = 'true'))
  else '{}'::jsonb end || case when r.created_by = 'Betting rule' then '{"request_waits": true}'::jsonb else '{}'::jsonb end
  || case when r.status = 'open' and app_private.link_asks(r.items, 'bet_promise') then jsonb_build_object(
    'promise', (select case when i->>'terms' = 'limit'
        then jsonb_build_object('terms', 'limit', 'en', app_private.bet_contract_text('en', i), 'fil', app_private.bet_contract_text('fil', i))
        else jsonb_build_object('en', app_private.bet_promise_text('en'), 'fil', app_private.bet_promise_text('fil')) end
      from jsonb_array_elements(r.items) i where i->>'id' = 'bet_promise' limit 1))
  else '{}'::jsonb end
  -- 20270101130000: how each paper they sent looks to us, in one word
  || case when r.status = 'submitted' then jsonb_build_object('rows', app_private.link_rows_seen(r)) else '{}'::jsonb end;
end;
$function$;

-- ── 3b ── ──────────────────────────────────────────────────────────────────────
-- A sent link of the papers rule takes more files while one of its papers is "not complete yet": the page says so and they add the rest
-- right there. Before, only links a person made took more (20261226190000), so the page could only say what was missing. The betting rule's
-- links and a link with nothing to add stay closed. Live definition of 2027-01-01 with only the marked piece changed.
CREATE OR REPLACE FUNCTION app_private.proof_takes_more(p_request uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.proof_requests r
    join public.users u on u.id = r.user_id and coalesce(u.loan_access_status::text, '') <> 'rejected'
    where r.id = p_request and r.status = 'submitted' and r.expires_at > now()
      -- 20270101130000: the papers rule's link too, while a paper of it needs more
      and (coalesce(r.created_by, '') not in ('Papers rule', 'Betting rule')
           or (r.created_by = 'Papers rule'
               and exists (select 1 from jsonb_each_text(app_private.link_rows_seen(r)) w where w.value = 'more')))
      and not app_private.link_asks(r.items, 'bet_promise')
      and jsonb_array_length(r.files) < 30
      and exists (select 1 from jsonb_array_elements(r.items) i where i->>'kind' = 'proof'));
$function$;

-- ── 3c ── ──────────────────────────────────────────────────────────────────────
-- Admin's list of sent links also gets "also": the app asks for one paper AND a person decides about what they can't get. Without it the
-- page would say "Nothing to do" about such a link. Live definition of 2027-01-01 with only the marked line added.
CREATE OR REPLACE FUNCTION public.admin_link_marks()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  -- The same defaults as the two jobs: closing is on unless it says off, asking is off unless it says on.
  v_close boolean := coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'links_mark_themselves'), 'on') <> 'off';
  v_ask boolean := coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'links_ask_missing'), 'off') = 'on';
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(
             jsonb_build_object(
               'id', x.id,
               'mark', x.m ->> 'mark',
               'why', x.m ->> 'why',
               'code', x.m ->> 'code',
               -- 20270101130000: what they say they can't get, next to a paper the app asks for
               'also', x.m ->> 'also',
               'app_asks', x.app_asks,
               'asks', v_ask and x.may_ask and x.m ->> 'mark' is not distinct from 'missing',
               'closes', v_close and x.m ->> 'mark' is not distinct from 'clean')
             order by x.submitted_at desc)
      from (
        select q.id, q.submitted_at, q.app_asks, app_private.link_mark(q.id) as m,
               q.submitted_at > now() - interval '14 days'
               and q.app_asks < 2 and q.app_ask_skip is distinct from q.submit_count
               and u.id is not null and u.loan_access_status is distinct from 'rejected' and u.blocked_for_good_at is null as may_ask
          from (select * from public.proof_requests p
                 where p.status = 'submitted' and p.submitted_at > now() - interval '60 days'
                 order by p.submitted_at desc
                 limit 300) q
          left join public.users u on u.id = q.user_id
      ) x
  ), '[]'::jsonb);
end;
$function$;

-- ── 4 ── ───────────────────────────────────────────────────────────────────────
-- Before "🟢 AI read of" (68): a read with nothing odd that still waits for a person is not only for information.
insert into public.team_post_rules (position, pattern, level, label, chat_key, urgent, active, note)
select 29, '^\S+ AI read (of|—) .+ · your decision', 'act', 'link reads that wait for a person', null, false, true, 'proofRequests.ts'
 where not exists (select 1 from public.team_post_rules t where t.label = 'link reads that wait for a person');
