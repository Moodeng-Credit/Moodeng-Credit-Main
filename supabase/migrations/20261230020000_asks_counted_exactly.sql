-- The asks are counted as they happened, the stop keeps what is missing, and the list knows what they did on the form.
--
-- 20261230010000 gave one list of what is still needed (still_needed), what was asked (paper_asks) and a stop after 3
-- asks in a day (link_mark). Two reviews on the live rows found:
--   - one "Ask again" was two asks: the review got its time, and seconds later the send got its own;
--   - a row the papers rule files only for the team (nothing goes out) was "the app sent them a link";
--   - sent_at moved with no message (proof_request_syncs_holds) was a new ask;
--   - one run of the AI's questions over four files in the app was four asks;
--   - links of the Web Pay and the agent check were listed as asked by the team;
--   - the stop said only "a person decides" and dropped WHAT is missing, so the team page showed every paper as right;
--   - it ended by the clock: a day later the app wrote to them again though nobody had decided anything;
--   - it looked at every paper of the link: a finished history asked 3 times stopped the ask for another paper;
--   - the list did not know the loan form: "I have no electric bill" stayed "not done", the same as never sent.
--
-- Now: paper_asks counts a message that went out, once. link_stop keeps the missing paper and its code next to "a person
-- decides", counts only the paper that is missing, and looks at the asks from one day before they last sent on that
-- link, up to now: it holds until they send again or a person decides. still_needed takes each paper's state from
-- paper_states (the loan form's own list).
--
-- Still not known, because nothing records it: what a person of the team asks for in a chat, the papers rows on the loan
-- form, reminders, and an older "Ask again" on a link that was asked again twice (a link keeps one time for each).
-- Nothing here sends a message or changes a row.

-- ── 1 ── every ask we know of ───────────────────────────────────────────────────────────────────────────────────────
-- One row per paper or question asked: by = 'app' | 'team' | 'ai'; paper = the papers rule's own name (paper_of_item),
-- null for anything else. ONE ASK is one moment: its rows share (ref, at), and asks are counted by that everywhere.
create or replace function app_private.paper_asks(p_user uuid, p_since timestamptz default now() - interval '24 hours')
returns table (at timestamptz, by text, paper text, words text, ref uuid)
language sql
stable
security definer
set search_path = ''
as $$
  with links as (
    select q.id, q.created_at, q.sent_at, q.review, q.reviewed_at, q.reviewed_by,
           case when q.created_by in ('Papers rule', 'Betting rule', 'Web Pay check', 'Agent check') then 'app' else 'team' end as made_by,
           -- a message went out for it (a row the papers rule files only for the team has none)
           cardinality(coalesce(q.sent_via, '{}'::text[])) > 0 as told,
           -- the send that follows an "Ask again" within minutes IS that "Ask again": one ask, counted at the "Ask again"
           coalesce(q.sent_at >= q.reviewed_at and q.sent_at < q.reviewed_at + interval '10 minutes'
                    and (q.reviewed_by = 'Papers ask again' or q.review = 'ask_again'), false) as resent,
           -- sent_at moved and nothing went out: the link is not open any more and they sent nothing after that time
           -- (proof_request_syncs_holds puts a person's link first again this way)
           coalesce(q.status is distinct from 'open' and q.sent_at >= q.submitted_at, false) as moved,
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
  select l.sent_at, l.made_by, p.paper, p.words, l.id
    from links l join proofs p on p.id = l.id
   where l.sent_at >= p_since and l.told and not l.resent and not l.moved
  union all
  -- the first send of a link whose time was written over since (by "Ask again", or moved): the link's start stands for it
  select l.created_at, l.made_by, p.paper, p.words, l.id
    from links l join proofs p on p.id = l.id
   where l.created_at >= p_since and l.told and (l.resent or l.moved)
  union all
  -- "Ask again" on a link: by the app itself, or by a person of the team
  select l.reviewed_at, case when l.reviewed_by = 'Papers ask again' then 'app' else 'team' end, p.paper, p.words, l.id
    from links l join proofs p on p.id = l.id
   where l.reviewed_at >= p_since
     and (l.reviewed_by = 'Papers ask again' or (l.review = 'ask_again' and coalesce(l.reviewed_by, '') not like 'Papers %'))
  union all
  -- the AI's questions about what they sent on a link
  -- "paper" = the paper the question writer itself put on it (proofQuestions.ts), for a question tied to no item
  select app_private.stage_ts(o.r ->> 'at'), 'ai',
         coalesce(nullif(k ->> 'paper', ''),
                  (select app_private.paper_of_item(i) from jsonb_array_elements(o.items) i where i ->> 'id' = k ->> 'item' limit 1)), k ->> 'en', o.id
    from rounds o
    cross join lateral jsonb_array_elements(case when jsonb_typeof(o.r -> 'list') = 'array' then o.r -> 'list' else '[]'::jsonb end) k
   where app_private.stage_ts(o.r ->> 'at') >= p_since
  union all
  -- the AI's questions about papers they sent in the app. One run over several files, minutes apart, is ONE ask:
  -- it carries the time and the id of the run's first file.
  select distinct r.at, 'ai', r.paper, k ->> 'en', r.ref
    from (
      select first_value(d.questions_asked_at) over w as at, first_value(d.id) over w as ref, d.questions,
             case when d.doc_type = 'payslip' or app_private.is_earnings_paper(d.doc_type) then 'papers_payslips'
                  when d.doc_type in ('gcash_history', 'maya_history', 'bank_statement') then 'papers_history' end as paper
        from (
          select x.id, x.doc_type, x.questions, x.questions_asked_at,
                 sum(case when x.questions_asked_at - x.before <= interval '10 minutes' then 0 else 1 end)
                   over (order by x.questions_asked_at, x.id) as run
            from (select s.id, s.doc_type, s.questions, s.questions_asked_at,
                         lag(s.questions_asked_at) over (order by s.questions_asked_at, s.id) as before
                    from public.income_documents s
                   where s.user_id = p_user and s.questions_asked_at >= p_since) x
        ) d
      window w as (partition by d.run order by d.questions_asked_at, d.id)
    ) r
    cross join lateral jsonb_array_elements(case when jsonb_typeof(r.questions) = 'array' then r.questions else '[]'::jsonb end) k;
$$;

-- ── 2 ── the list: what we have, what is missing, what was asked ────────────────────────────────────────────────────
-- As 20261230010000, with three changes: the papers and their state come from paper_states, each paper carries its
-- "kind" (the prescription or hospital bill is 'medical'), and open_links also counts a link a person asked again.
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
    -- The rule's own list WITH what they did on the loan form: said "I have no electric bill" or "paid in cash", sent
    -- another proof, or sent the paper there and it waits for a person ("waiting_team"). papers_check alone calls
    -- all of those not done, the same as a paper never sent.
    v_rows := coalesce(app_private.paper_states(p_user, v_reason), '[]'::jsonb);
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
      'state', case when not v_done then x ->> 'state' end, 'kind', x ->> 'kind',
      'account', v_account, 'have', v_have, 'missing', v_missing, 'asked', v_n, 'last_asked_at', v_last));
  end loop;

  select count(distinct (a.ref, a.at)) into v_all from app_private.paper_asks(p_user) a;
  select coalesce(jsonb_agg(jsonb_build_object('at', a.at, 'by', a.by, 'paper', a.paper, 'words', left(coalesce(a.words, ''), 200), 'ref', a.ref) order by a.at desc), '[]'::jsonb)
    into v_asks from (select * from app_private.paper_asks(p_user) s order by s.at desc limit 20) a;
  -- A link they can still use or have sent, and nobody has decided it: not looked at, looked at by the app only, or
  -- asked again (by the app or by a person).
  select count(*) into v_open from public.proof_requests q
   where q.user_id = p_user and (q.reviewed_by is null or q.reviewed_by like 'Papers %' or q.review = 'ask_again')
     and (q.status = 'submitted' or (q.status = 'open' and q.declined_at is null and q.expires_at > now()));

  return jsonb_build_object('papers', v_papers, 'asks', v_asks, 'asked_24h', v_all, 'open_links', v_open);
end;
$$;

-- ── 3 ── the stop: asked 3 times in a day = a person decides ────────────────────────────────────────────────────────
-- p_missing = what link_mark was about to answer ("missing", with its code and why); p_paper = the paper that is
-- missing (null = not one of the rule's papers: no stop, the app's own two asks per link are the limit there).
-- Asked for THAT paper 3 times already, by whoever, counted from one day before they last sent on this link (p_sent):
-- one more message does not help. The answer turns into "person" and keeps the code and what is missing, for the team
-- page; "enough" marks it. Counted from their send and not from now, so it does not end by the clock: a new send of
-- theirs starts a new count.
create or replace function app_private.link_stop(p_user uuid, p_paper text, p_sent timestamptz, p_missing jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_paper is not null
                   and (select count(distinct (a.ref, a.at)) from app_private.paper_asks(p_user, p_sent - interval '24 hours') a
                         where a.paper = p_paper) >= 3
              then jsonb_build_object('mark', 'person', 'code', p_missing -> 'code', 'enough', true,
                     'why', 'asked for this 3 times in a day already, and still missing: '
                            || regexp_replace(coalesce(p_missing ->> 'why', 'a paper'), '^(something missing|nothing sent): ', ''))
              else p_missing end;
$$;
revoke all on function app_private.link_stop(uuid, text, timestamptz, jsonb) from public, anon, authenticated;

-- ── 4 ── the mark of a link: as 20261230010000, with the stop asked only where the answer would be "missing" ─────────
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
  v_paper text;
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
  select i ->> 'label', m ->> 'mark', app_private.paper_of_item(i) into v_label, v_mark, v_paper
    from jsonb_array_elements(v_items) with ordinality t(i, o)
    left join jsonb_array_elements(v_marks) m on m ->> 'item' = i ->> 'id'
   where m ->> 'mark' is distinct from 'ok'
   order by o limit 1;
  if found then
    return case when v_mark = 'missing' then app_private.link_stop(p.user_id, v_paper, p.submitted_at, jsonb_build_object('mark', 'missing', 'code', 'read', 'why', 'something missing: ' || coalesce(v_label, '?')))
                else jsonb_build_object('mark', 'person', 'why', 'the read could not see: ' || coalesce(v_label, '?')) end;
  end if;

  -- Our own look, never the read's word alone.
  -- Nothing was sent for one of them.
  select i ->> 'label', app_private.paper_of_item(i) into v_label, v_paper
    from jsonb_array_elements(v_items) i
   where not exists (select 1 from jsonb_array_elements(v_files) f
                      where jsonb_typeof(f) = 'object' and f ->> 'item' = i ->> 'id' and coalesce(f ->> 'path', '') <> '')
     and btrim(coalesce(v_answers -> (i ->> 'id') ->> 'text', '')) = ''
   limit 1;
  if v_label is not null then return app_private.link_stop(p.user_id, v_paper, p.submitted_at, jsonb_build_object('mark', 'missing', 'code', 'nothing', 'why', 'nothing sent: ' || v_label)); end if;
  -- A file of a pay or history paper that every read of ours found unreadable.
  select app_private.paper_of_item(i) into v_paper
    from jsonb_array_elements(v_files) f
               join jsonb_array_elements(v_items) i on i ->> 'id' = f ->> 'item'
              where app_private.paper_of_item(i) in ('papers_history', 'papers_payslips', 'papers_pay_lands') and coalesce(f ->> 'path', '') <> ''
                and exists (select 1 from public.document_scans s
                             where s.user_id = p.user_id and s.origin = 'proof_request' and s.slot = p.id::text and f ->> 'path' = any (s.paths))
                and not exists (select 1 from public.document_scans s
                                 where s.user_id = p.user_id and s.origin = 'proof_request' and s.slot = p.id::text and f ->> 'path' = any (s.paths)
                                   and coalesce(s.readable, true) and coalesce(s.extracted ->> 'readable', 'true') <> 'false')
   limit 1;
  if found then
    return app_private.link_stop(p.user_id, v_paper, p.submitted_at, jsonb_build_object('mark', 'missing', 'code', 'unreadable', 'why', 'a file we could not read'));
  end if;
  -- The month of history: our own count of the days decides, as on the loan form.
  if exists (select 1 from jsonb_array_elements(v_items) i where app_private.paper_of_item(i) = 'papers_history')
     and not app_private.papers_history_ok(p.user_id) then
    v_state := app_private.paper_link_state(p.user_id, 'papers_history');
    return case when v_state ->> 'state' = 'not_enough'
                then app_private.link_stop(p.user_id, 'papers_history', p.submitted_at, jsonb_build_object('mark', 'missing', 'code', 'history', 'why', 'the history is not the whole last month'))
                else jsonb_build_object('mark', 'person', 'why', 'the history: our count of its days is not sure') end;
  end if;
  -- The payslips for the whole month: the same.
  if exists (select 1 from jsonb_array_elements(v_items) i where app_private.paper_of_item(i) = 'papers_payslips')
     and not app_private.paper_slips_full(p.user_id) then
    v_state := app_private.paper_link_state(p.user_id, 'papers_payslips');
    return case when v_state ->> 'state' = 'not_enough'
                then app_private.link_stop(p.user_id, 'papers_payslips', p.submitted_at, jsonb_build_object('mark', 'missing', 'code', 'payslips', 'why', 'the payslips do not cover the whole month'))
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

-- ── 5 ── the app does not ask again while their answer is still being read ────────────────────────────────────────
-- The twenty minutes of links_ask_missing (20261228100000) ran from the send only. A person who answered our
-- questions a minute ago was asked again before the read of the answer was there. The same function, one line more.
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
       -- They answered our questions less than twenty minutes ago: the read of their answers, and the copies of the
       -- files they added, come just after. Asking now would ask for what they have just sent.
       and coalesce(app_private.stage_ts(q.ai_ask ->> 'done_at'), '-infinity'::timestamptz) < now() - interval '20 minutes'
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

