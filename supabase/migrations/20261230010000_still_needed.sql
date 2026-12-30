-- One list per person of what we still need, and what they were asked today.
--
-- Before: the loan form, the papers rule's link, the AI's questions and a team member's own link each asked for the same
-- paper in their own words. None of them knew of the others, and none said which days we have and which are missing.
-- Now: app_private.still_needed says it once, from everything already received, with the asks of the last 24 hours.
-- And the app stops asking by itself once a paper was asked for 3 times in a day (link_mark, part 4).
--
-- Nothing here sends a message or changes a row.

-- ── 1 ── every ask we know of ───────────────────────────────────────────────────────────────────────────────────────
-- One row per paper or question asked: by = 'app' | 'team' | 'ai'; paper = the papers rule's own name (paper_of_item),
-- null for anything else. ONE ASK is one moment: a link sent, an "Ask again", or one round of questions. Its rows share
-- (ref, at), and that is how asks are counted everywhere below: three questions in one message are one ask, not three.
-- NOT in here, because nothing records it: what a person of the team asks for in a chat, and the papers rows on the loan form.
-- A link keeps only its newest "Ask again" (reviewed_at): an older one is no longer known.
create or replace function app_private.paper_asks(p_user uuid, p_since timestamptz default now() - interval '24 hours')
returns table (at timestamptz, by text, paper text, words text, ref uuid)
language sql
stable
security definer
set search_path = ''
as $$
  with links as (
    select q.id, q.created_by, q.sent_at, q.review, q.reviewed_at, q.reviewed_by,
           case when jsonb_typeof(q.items) = 'array' then q.items else '[]'::jsonb end as items,
           case when jsonb_typeof(q.ai_ask) = 'object' then q.ai_ask else '{}'::jsonb end as ai_ask
      from public.proof_requests q where q.user_id = p_user
  ), proofs as (
    select l.id, app_private.paper_of_item(i) as paper, i ->> 'label' as words
      from links l cross join lateral jsonb_array_elements(l.items) i where i ->> 'kind' = 'proof'
  ), rounds as (
    -- The AI's questions now, and the rounds before them.
    select l.id, l.items, l.ai_ask as r from links l
    union all
    select l.id, l.items, r from links l
      cross join lateral jsonb_array_elements(case when jsonb_typeof(l.ai_ask -> 'past') = 'array' then l.ai_ask -> 'past' else '[]'::jsonb end) r
  )
  -- a link sent to them
  select l.sent_at, case when l.created_by in ('Papers rule', 'Betting rule') then 'app' else 'team' end, p.paper, p.words, l.id
    from links l join proofs p on p.id = l.id
   where l.sent_at >= p_since
  union all
  -- "Ask again" on a link: by the app itself, or by a person of the team
  select l.reviewed_at, case when l.reviewed_by = 'Papers ask again' then 'app' else 'team' end, p.paper, p.words, l.id
    from links l join proofs p on p.id = l.id
   where l.reviewed_at >= p_since
     and (l.reviewed_by = 'Papers ask again' or (l.review = 'ask_again' and coalesce(l.reviewed_by, '') not like 'Papers %'))
  union all
  -- the AI's questions about what they sent on a link
  select app_private.stage_ts(o.r ->> 'at'), 'ai',
         (select app_private.paper_of_item(i) from jsonb_array_elements(o.items) i where i ->> 'id' = k ->> 'item' limit 1), k ->> 'en', o.id
    from rounds o
    cross join lateral jsonb_array_elements(case when jsonb_typeof(o.r -> 'list') = 'array' then o.r -> 'list' else '[]'::jsonb end) k
   where app_private.stage_ts(o.r ->> 'at') >= p_since
  union all
  -- the AI's questions about a paper they sent in the app
  select d.questions_asked_at, 'ai',
         case when d.doc_type = 'payslip' then 'papers_payslips'
              when d.doc_type in ('gcash_history', 'maya_history', 'bank_statement') then 'papers_history' end, k ->> 'en', d.id
    from public.income_documents d
    cross join lateral jsonb_array_elements(case when jsonb_typeof(d.questions) = 'array' then d.questions else '[]'::jsonb end) k
   where d.user_id = p_user and d.questions_asked_at >= p_since;
$$;

-- ── 2 ── what we still need from this person ────────────────────────────────────────────────────────────────────────
-- papers: the rows of the papers rule (papers_check), for the loan person_papers would check them for. Empty when the rule
-- does not ask them for papers: rule off, another market, or a pass.
-- have / missing: only the history is counted in days. The days are the rule's own (history_days_list, the same set
-- papers_history_ok counts), as history_two_months_seen puts them in ranges. The rule counts the days of ONE account,
-- the one with the most days: "account" says which ('gcash' | 'maya' | 'bank'), so an ask can name it. Days of another
-- account do not fill the gaps.
-- missing: the days up to today that are not in "have". A last gap of only today or yesterday and today is left out:
-- nobody can show today yet, and the rule itself lets 6 of the 62 days be missing. Only for the two-month rule, which
-- adds up the days of several files. One month must be in ONE file (28 days): more days in another file would not
-- finish it, so no days are named there and nobody is asked for "the missing days".
-- asked: how many times (moments) this paper was asked for in the last 24 hours. asked_24h: all asks, the same way.
create or replace function app_private.still_needed(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_reason text;
  v_rows jsonb := '[]'::jsonb;
  x jsonb;
  v_done boolean;
  v_have jsonb;
  v_missing jsonb;
  v_account text;
  v_n int;
  v_last timestamptz;
  v_papers jsonb := '[]'::jsonb;
  v_asks jsonb;
  v_all int;
  v_open int;
begin
  if app_private.papers_rule_on() and not app_private.papers_pass(p_user)
     and exists (select 1 from public.users u where u.id = p_user and u.market is distinct from 'ID') then
    -- The same reason as person_papers: the request, else the one they are writing, else the interview.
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
    v_rows := coalesce(app_private.papers_check(p_user, v_reason), '[]'::jsonb);
  end if;

  for x in select t.p from jsonb_array_elements(v_rows) with ordinality t(p, o) order by t.o loop
    v_done := coalesce((x ->> 'done')::boolean, false);
    v_have := '[]'::jsonb;
    v_missing := '[]'::jsonb;
    v_account := null;
    if x ->> 'id' = 'papers_history' then
      v_have := coalesce(app_private.history_two_months_seen(p_user) -> 'seen', '[]'::jsonb);
      -- The same pick as history_two_months_seen: the account with the most days.
      select case b.kind when 'gcash_history' then 'gcash' when 'maya_history' then 'maya' else 'bank' end into v_account
        from (select l.kind from app_private.history_days_list(p_user) l
               group by l.kind, l.until order by count(*) desc, l.until desc, l.kind limit 1) b;
      -- Two months: the rule gives its first day ("from"). One month gives none.
      if not v_done and x ->> 'from' is not null then
        select coalesce(jsonb_agg(jsonb_build_object('from', r.a, 'to', r.z) order by r.a), '[]'::jsonb) into v_missing
          from (select min(m.day) as a, max(m.day) as z
                  from (select g.day, g.day - (row_number() over (order by g.day))::int as run
                          from (select t::date as day from generate_series((x ->> 'from')::date::timestamp, v_today::timestamp, interval '1 day') t) g
                         where not exists (select 1 from jsonb_array_elements(v_have) h
                                            where g.day between (h ->> 'from')::date and (h ->> 'to')::date)) m
                 group by m.run) r
         where not (r.z >= v_today and r.z - r.a < 2);
      end if;
    end if;
    select count(distinct (a.ref, a.at)), max(a.at) into v_n, v_last from app_private.paper_asks(p_user) a
     where a.paper = case when x ->> 'id' = 'papers_bill' and x ->> 'kind' = 'medical' then 'papers_bill_medical' else x ->> 'id' end;
    v_papers := v_papers || jsonb_build_array(jsonb_build_object(
      'id', x ->> 'id', 'label', x ->> 'label', 'done', v_done,
      'state', case when not v_done then app_private.paper_link_state(p_user, x ->> 'id', x ->> 'kind' is not distinct from 'medical') ->> 'state' end,
      'account', v_account, 'have', v_have, 'missing', v_missing, 'asked', v_n, 'last_asked_at', v_last));
  end loop;

  select count(distinct (a.ref, a.at)) into v_all from app_private.paper_asks(p_user) a;
  select coalesce(jsonb_agg(jsonb_build_object('at', a.at, 'by', a.by, 'paper', a.paper, 'words', left(coalesce(a.words, ''), 200), 'ref', a.ref) order by a.at desc), '[]'::jsonb)
    into v_asks from (select * from app_private.paper_asks(p_user) s order by s.at desc limit 20) a;
  -- A link they can still use or have sent, and only the app (or nobody) has looked at it since.
  select count(*) into v_open from public.proof_requests q
   where q.user_id = p_user and (q.reviewed_by is null or q.reviewed_by like 'Papers %')
     and (q.status = 'submitted' or (q.status = 'open' and q.declined_at is null and q.expires_at > now()));

  return jsonb_build_object('papers', v_papers, 'asks', v_asks, 'asked_24h', v_all, 'open_links', v_open);
end;
$$;

revoke all on function app_private.paper_asks(uuid, timestamptz) from public, anon, authenticated;
revoke all on function app_private.still_needed(uuid) from public, anon, authenticated;

-- ── 3 ── who may read it ────────────────────────────────────────────────────────────────────────────────────────────
-- For the edge functions (the service role).
create or replace function public.still_needed_for(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select app_private.still_needed(p_user);
$$;

-- For the admin website.
create or replace function public.admin_still_needed(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce((select auth.role()), '') <> 'service_role' and not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return app_private.still_needed(p_user);
end;
$$;

revoke all on function public.still_needed_for(uuid) from public, anon, authenticated;
grant execute on function public.still_needed_for(uuid) to service_role;
revoke all on function public.admin_still_needed(uuid) from public, anon;
grant execute on function public.admin_still_needed(uuid) to authenticated, service_role;

-- ── 4 ── the stop: asked 3 times in a day = a person decides ────────────────────────────────────────────────────────
-- link_mark as live on 2026-12-29 (the same text as 20261228100000). The one change: where the mark would be "missing"
-- and a paper of this link was already asked for 3 times in 24 hours, it is "person". links_ask_missing acts only on
-- "missing", so the app leaves the link to a person. 3 times = 3 moments (see part 1): one message with three
-- questions about a paper is one ask.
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
  v_enough jsonb;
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

  -- Asked for the same paper 3 times in a day already, by whoever: one more message does not help, a person decides.
  -- Used below only where the mark would be "missing".
  select jsonb_build_object('mark', 'person', 'why', 'asked for this 3 times in a day already: a person decides') into v_enough
   where exists (select 1 from app_private.paper_asks(p.user_id, now() - interval '24 hours') a
                  where a.paper in (select app_private.paper_of_item(i) from jsonb_array_elements(v_items) i where i ->> 'kind' = 'proof')
                  group by a.paper having count(distinct (a.ref, a.at)) >= 3);

  -- Something missing: the read says so, or it has no mark for one of them.
  select i ->> 'label', m ->> 'mark' into v_label, v_mark
    from jsonb_array_elements(v_items) with ordinality t(i, o)
    left join jsonb_array_elements(v_marks) m on m ->> 'item' = i ->> 'id'
   where m ->> 'mark' is distinct from 'ok'
   order by o limit 1;
  if found then
    return case when v_mark = 'missing' then coalesce(v_enough, jsonb_build_object('mark', 'missing', 'code', 'read', 'why', 'something missing: ' || coalesce(v_label, '?')))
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
  if v_label is not null then return coalesce(v_enough, jsonb_build_object('mark', 'missing', 'code', 'nothing', 'why', 'nothing sent: ' || v_label)); end if;
  -- A file of a pay or history paper that every read of ours found unreadable.
  if exists (select 1 from jsonb_array_elements(v_files) f
               join jsonb_array_elements(v_items) i on i ->> 'id' = f ->> 'item'
              where app_private.paper_of_item(i) in ('papers_history', 'papers_payslips', 'papers_pay_lands') and coalesce(f ->> 'path', '') <> ''
                and exists (select 1 from public.document_scans s
                             where s.user_id = p.user_id and s.origin = 'proof_request' and s.slot = p.id::text and f ->> 'path' = any (s.paths))
                and not exists (select 1 from public.document_scans s
                                 where s.user_id = p.user_id and s.origin = 'proof_request' and s.slot = p.id::text and f ->> 'path' = any (s.paths)
                                   and coalesce(s.readable, true) and coalesce(s.extracted ->> 'readable', 'true') <> 'false')) then
    return coalesce(v_enough, jsonb_build_object('mark', 'missing', 'code', 'unreadable', 'why', 'a file we could not read'));
  end if;
  -- The month of history: our own count of the days decides, as on the loan form.
  if exists (select 1 from jsonb_array_elements(v_items) i where app_private.paper_of_item(i) = 'papers_history')
     and not app_private.papers_history_ok(p.user_id) then
    v_state := app_private.paper_link_state(p.user_id, 'papers_history');
    return case when v_state ->> 'state' = 'not_enough'
                then coalesce(v_enough, jsonb_build_object('mark', 'missing', 'code', 'history', 'why', 'the history is not the whole last month'))
                else jsonb_build_object('mark', 'person', 'why', 'the history: our count of its days is not sure') end;
  end if;
  -- The payslips for the whole month: the same.
  if exists (select 1 from jsonb_array_elements(v_items) i where app_private.paper_of_item(i) = 'papers_payslips')
     and not app_private.paper_slips_full(p.user_id) then
    v_state := app_private.paper_link_state(p.user_id, 'papers_payslips');
    return case when v_state ->> 'state' = 'not_enough'
                then coalesce(v_enough, jsonb_build_object('mark', 'missing', 'code', 'payslips', 'why', 'the payslips do not cover the whole month'))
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
