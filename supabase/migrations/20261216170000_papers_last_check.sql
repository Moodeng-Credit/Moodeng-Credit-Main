-- Papers before a loan request: the last check (2026-12-16). Eleven gaps a review found, all in functions that are live.
--
--  1. The proof guard: once ANYTHING came in since the ask, on any way in, it does nothing towards the borrower (no reminder,
--     no removal). It did that before for most ways in; now also for a video, the statement step, a bill, GScore or rent
--     photo, another link, and a person's Approve. The team hears once a day what our system cannot find, as its view.
--     Only a first ask, or a person's decline or "Ask again", starts the 4 / 20 / 24 hours; the system changing its own
--     mind asks once and never removes. Only a request the guard itself holds is reminded or removed.
--     "More than 5 at once, none removed" is said once a day.
--  2. A bill, GScore or rent read that failed on OUR side waits for the team and is not one of the person's tries, until
--     "Ask again"; the link's papers (the team's page) always show the state and the file of now.
--  3. Someone who sells: a readable sales record (doc type "other", verdict "needs_review") waits for the team.
--  4. 7-day rule (switch stays off): a last warning on WhatsApp or email, alone or with others, is never an automatic no.
--  5. A request on our own "waiting" link whose paper turned out not to be enough: the link opens again, asked once.
--  6. "Emergency" + "A bill that can't wait" is a loan for a bill.
--  7. "Fund anyway" is for that one loan, for good, and for no other loan (it was every request for 90 days).
--  8. "Where your pay arrives" is looked at again when the payday changes, not only the status.
--  9. On the link, that item says what to do when paid in cash (the link has the button; the loan form has its own).
-- (10 and 11 are app code only.)
--
-- Every live function is changed in place: its body as it is now, with one exact piece of text replaced, so whatever
-- 20261216125000_two_accounts_papers.sql, 20261216130000_pay_route_card.sql or another file changed in it stays. A piece
-- that is not there exactly once stops this file with an error, and nothing is changed.
--
-- ORDER: after 20261216125000 and 20261216130000; before or after 20261216190000_send_links.sql. The app and the edge
-- functions may go before or after it: an old copy of either works with this file, and a new copy works without it.
-- Safe to run twice. Run it in one transaction (psql -1, or the Supabase migration tool).
-- ROLLBACK: the replaced functions are listed in section 2 with the old piece of text next to the new one: swap them back;
--   drop the triggers papers_after_what_happened (loan_sick_answers) and proof_after_decline (income_documents); drop the
--   functions of sections 1 and 3; the new columns and the setting proof_guard_many_at may stay.
-- Tests: supabase/tests/papers_last_check.sh; what goes to the borrower before and after it, side by side: the same with "compare".

set lock_timeout = '5s';

-- 1) New columns and small functions ----------------------------------------------------------------------------------
-- (2) The read of this send failed on our side (no answer from the AI, a download or a save that failed).
alter table public.evidence_card_attempts add column if not exists failed boolean not null default false;
-- (7) Loans funded anyway on this link before the one in funded_anyway_loan (a second tap must not undo the first).
alter table public.proof_requests add column if not exists funded_anyway_before uuid[] not null default '{}';
-- (1) A person declined a paper they sent: the hours of this ask start again here (proof_after_decline).
alter table public.proof_requests add column if not exists declined_at timestamptz;

-- (7) The team tapped "Fund anyway" for this loan: its papers are never asked again.
create or replace function app_private.loan_funded_anyway(p_user uuid, p_loan uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.proof_requests p
                 where p.user_id = p_user and (p.funded_anyway_loan = p_loan or p_loan = any(p.funded_anyway_before)));
$$;
revoke all on function app_private.loan_funded_anyway(uuid, uuid) from public, anon, authenticated;

-- (6) What a loan is for, as the papers rule reads it: their words, plus "a bill that can't wait" when they tapped that
-- on "What happened?" (loan_sick_answers). Same words as src/lib/sickReason.ts papersReason.
create or replace function app_private.papers_loan_reason(p_loan uuid, p_reason text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select concat_ws(' / ', p_reason,
    (select 'a bill that can''t wait' from public.loan_sick_answers s where s.loan_id = p_loan and s.what_happened = 'bill' limit 1));
$$;
revoke all on function app_private.papers_loan_reason(uuid, text) from public, anon, authenticated;

-- (1) The reasons of everything they ask for now (as papers_recheck puts them together); with no request, the newest loan's.
create or replace function app_private.papers_reasons(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select string_agg(app_private.papers_loan_reason(x.id, x.reason), ' / ' order by x.created_at, x.id) from public.loans x
     where x.borrower_user_id = p_user and x.loan_status = 'Requested' and x.lender_user_id is null and x.funded_at is null
       and not coalesce(x.is_test, false) and x.created_at > now() - interval '7 days'
       and not app_private.loan_funded_anyway(p_user, x.id)),
    (select app_private.papers_loan_reason(x.id, x.reason) from public.loans x
     where x.borrower_user_id = p_user and not coalesce(x.is_test, false) order by x.created_at desc limit 1));
$$;
revoke all on function app_private.papers_reasons(uuid) from public, anon, authenticated;

-- (1) Did anything come in from them since the ask? Then the sweep does nothing towards them: no reminder, no removal. We do
-- not ask what it was: one photo can hold three papers, so "it is not what we asked" is for a person to say.
-- With two requests waiting, what came in for one counts for both. The ask = when this link first asked for the request. It
-- starts again only when a person says "Ask again" or declines a paper; the link going out again by itself (a paper added, a
-- link that ran out) does not hide what came before.
--   anything on /documents, in Messenger, a history, a PDF password, a bill / GScore / rent photo, a send on any link
--   a person's Approve, or "Looks good" on another link
--   after a person's no: what we had not read or decided yet when they said it
--   our own change of mind: a paper we had counted as in, or the payday read later, is asked once and never removes anybody.
--     (Not that: a paper asked because they made one more request, or a bill they never sent any photo of, asked because they
--     changed what the loan is for or tapped "A bill that can't wait".)
-- "I'm paid in cash" is an answer, not a paper: it has its own way to the team.
-- p_sent: only what came from them or from a person, for the words the team reads.
create or replace function app_private.proof_came_in(p_link uuid, p_loan uuid, p_sent boolean default false)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from (select p.*, l.created_at as loan_at, l.on_hold_since as held_at, greatest(case when p.review = 'ask_again' then p.reviewed_at end, p.declined_at) as no_at
          from public.proof_requests p
          join public.loans l on l.id = p_loan or (l.borrower_user_id = p.user_id and l.loan_status = 'Requested'
                                                   and l.on_hold_reason = 'awaiting_proof' and l.created_at > now() - interval '7 days')
          where p.id = p_link) k
    cross join lateral (select greatest(least(coalesce(k.sent_at, k.created_at), greatest(k.created_at, k.loan_at)), k.no_at) as at) since
    where app_private.proof_sent_elsewhere(k.user_id, since.at)
       or exists (select 1 from public.messenger_attachments m where m.user_id = k.user_id and coalesce(m.sent_at, m.created_at) > since.at)
       or exists (select 1 from public.borrower_statements b where b.user_id = k.user_id and b.submitted_at > since.at)
       or exists (select 1 from public.evidence_card_attempts e where e.user_id = k.user_id and e.created_at > since.at)
       or exists (select 1 from public.proof_requests q where q.user_id = k.user_id
                  and (q.submitted_at > since.at
                       or (q.id <> k.id and q.review = 'ok' and q.reviewed_at > since.at and coalesce(q.reviewed_by, '') not like 'Papers %')))
       or exists (select 1 from public.income_documents d where d.user_id = k.user_id
                  and (d.password_at > since.at
                       or (d.decision = 'approved' and d.decided_at > since.at and coalesce(d.decided_by, 'auto') not like 'auto%')
                       or (d.created_at > k.no_at - interval '14 days'
                           and (d.analyzed_at > k.no_at or (d.decision is null and (d.status <> 'done' or d.verdict = 'needs_review'))))))
       or not p_sent and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(k.items) = 'array' then k.items else '[]'::jsonb end) i
                  where (i->>'added_at')::timestamptz > greatest(k.held_at, k.no_at)
                    and not exists (select 1 from public.loans x where x.borrower_user_id = k.user_id and x.on_hold_since = (i->>'added_at')::timestamptz)
                    and not (i->>'id' = 'papers_bill' and k.papers @> '[{"id": "papers_bill", "state": "missing"}]'
                             and not exists (select 1 from public.evidence_card_attempts e where e.user_id = k.user_id and e.card = 'bill' and e.created_at > now() - interval '30 days')))
       or (not p_sent and k.no_at is null and k.held_at > k.loan_at and k.items @> '[{"id": "papers_pay_lands"}]' and k.items->1 is null));
$$;
revoke all on function app_private.proof_came_in(uuid, uuid, boolean) from public, anon, authenticated;

-- (1) For the team only: what our system finds of the papers on a link, as labels. {missing, in (or waiting for a person),
-- unsure (the papers rule knows nothing about it)}. Null: the papers rule is off, a pass, or an error. Decides nothing.
create or replace function app_private.proof_team_view(p_user uuid, p_items jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.papers_rule_on() or app_private.papers_pass(p_user) then return null; end if;
  return (
    select jsonb_build_object(
      'missing', coalesce(jsonb_agg(i.item->'label' order by i.o) filter (where s.state in ('missing', 'not_enough')), '[]'::jsonb),
      'in', coalesce(jsonb_agg(i.item->'label' order by i.o) filter (where s.state in ('done', 'reading', 'waiting_team')), '[]'::jsonb),
      'unsure', coalesce(jsonb_agg(i.item->'label' order by i.o) filter (where s.state is null), '[]'::jsonb))
    from jsonb_array_elements(p_items) with ordinality i(item, o)
    left join (select app_private.paper_of_item(x) as paper, min(x->>'state') as state
               from jsonb_array_elements(app_private.paper_states(p_user, app_private.papers_reasons(p_user))) x group by 1) s
      on s.paper = app_private.paper_of_item(i.item));
exception when others then
  raise warning 'proof_team_view(%): %', p_user, sqlerrm;
  return null;
end;
$$;
revoke all on function app_private.proof_team_view(uuid, jsonb) from public, anon, authenticated;

-- (2) When the team last tapped "Ask again" on a link with this paper: what was sent for it before was looked at.
create or replace function app_private.paper_asked_again(p_user uuid, p_paper jsonb)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(max(p.reviewed_at), '-infinity'::timestamptz) from public.proof_requests p
  cross join lateral jsonb_array_elements(case when jsonb_typeof(p.items) = 'array' then p.items else '[]'::jsonb end) i
  where p.user_id = p_user and p.review = 'ask_again' and app_private.paper_of_item(i) = app_private.paper_of_item(p_paper);
$$;
revoke all on function app_private.paper_asked_again(uuid, jsonb) from public, anon, authenticated;

-- (9) A papers-rule item already on a link, with the words it would get today (the payday in them may have moved).
create or replace function app_private.papers_item_fresh(p_item jsonb, p_now jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select p_item || coalesce((select jsonb_build_object('hint', x->'hint') from jsonb_array_elements(p_now) x
                             where p_item->>'id' like 'papers\_%' and x->>'id' = p_item->>'id' and x->>'hint' is not null
                               and app_private.paper_of_item(x) = app_private.paper_of_item(p_item) limit 1), '{}'::jsonb);
$$;
revoke all on function app_private.papers_item_fresh(jsonb, jsonb) from public, anon, authenticated;

-- 2) The live functions, one piece of text at a time ------------------------------------------------------------------
do $do$
declare
  r record;
  v_fn text;         -- the function in hand: all its pieces first, then it is replaced once
  v_def text;
  v_was text;
begin
  for r in select * from (values
      -- (1) the sweep's rows: only a request the guard itself holds; the hours also start again when it was parked, when a
      -- person said no, and when a paper was added; (7) not one funded anyway
      (10, 'app_private.proof_guard_rows(timestamptz)',
       E'           greatest(a.asked_at, l.created_at) as anchor\n',
       E'           greatest(a.created_at, case when a.review = ''ask_again'' then a.reviewed_at end, a.declined_at) as person_asked_at,\n'
       || E'           greatest(a.asked_at, l.created_at, l.on_hold_since, case when a.review = ''ask_again'' then a.reviewed_at end, a.declined_at,\n'
       || E'                    (select max((i->>''added_at'')::timestamptz) from jsonb_array_elements(case when jsonb_typeof(a.items) = ''array'' then a.items else ''[]''::jsonb end) i)) as anchor\n'),
      (11, 'app_private.proof_guard_rows(timestamptz)',
       E'      and a.funded_anyway_loan is distinct from l.id\n',
       E'      and not app_private.loan_funded_anyway(a.user_id, l.id)     -- "Fund anyway": this one loan\n'),
      (12, 'app_private.proof_guard_rows(timestamptz)',
       E'      and l.on_hold_reason is distinct from ''team_hidden''         -- pulled quietly: they are not messaged\n',
       E'      and l.on_hold_reason = ''awaiting_proof''                     -- parked by the guard: not on the board, not held for a call\n'),
      (13, 'app_private.proof_guard_rows(timestamptz)',
       E'           app_private.proof_sent_elsewhere(w.user_id, w.asked_at) as elsewhere,\n',
       E'           app_private.proof_came_in(w.id, w.loan_id) as elsewhere,\n'),
      -- the team hears once a day, also when the link went out again by itself
      (15, 'app_private.proof_guard_rows(timestamptz)',
       E'coalesce(w.team_told_at >= w.asked_at and ', E'coalesce(w.team_told_at >= w.person_asked_at and '),
      (14, 'app_private.proof_guard_rows(timestamptz)',
       E'    and not app_private.proof_sent_elsewhere(a.user_id, a.asked_at)\n',
       E'    and not app_private.loan_funded_anyway(a.user_id, l.id)       -- "Fund anyway": never asked about that loan again\n'
       || E'    and not app_private.proof_came_in(a.id, l.id)\n'),

      -- (1) the sweep: what our system finds goes to the team with "something came in"; the removal looks at the hold once
      -- more; "more than 5 at once" is said once a day
      (20, 'public.proof_guard_sweep(boolean, timestamptz)',
       E'l.lender_user_id is null and l.funded_at is null\n          returning',
       E'l.lender_user_id is null and l.funded_at is null\n            and l.on_hold_reason = ''awaiting_proof''\n          returning'),
      (21, 'public.proof_guard_sweep(boolean, timestamptz)',
       E'      ''items'', pr.items, ''asked_by''',
       E'      ''items'', pr.items, ''team_view'', case when r.action = ''elsewhere'' then app_private.proof_team_view(r.user_id, pr.items) end,\n'
       || E'      ''ours'', r.action = ''elsewhere'' and not app_private.proof_came_in(r.proof_id, r.loan_id, true), ''asked_by'''),
      (22, 'public.proof_guard_sweep(boolean, timestamptz)',
       E'  return jsonb_build_object(''on'', true, ''items'', out, ''too_many''',
       E'  if blocked and not p_dry then\n'
       || E'    insert into public.telegram_bot_settings as t (key, value) values (''proof_guard_many_at'', p_now::text)\n'
       || E'    on conflict (key) do update set value = excluded.value where t.value::timestamptz <= p_now - interval ''24 hours'';\n'
       || E'    blocked := found;\n  end if;\n'
       || E'  return jsonb_build_object(''on'', true, ''items'', out, ''too_many'''),

      -- (1) the Fund popup says the same; (7) this loan's own "Fund anyway" counts, also on an older link
      (31, 'public.proof_ask_for_loan(uuid)',
       E'  where p.user_id = ln.borrower_user_id\n  order by coalesce(',
       E'  where p.user_id = ln.borrower_user_id\n  order by (p.funded_anyway_loan is not distinct from p_loan) desc, coalesce('),
      (32, 'public.proof_ask_for_loan(uuid)',
       E'(pr.status = ''open'' and pr.expires_at <= now()) then return null; end if;\n',
       E'(pr.status = ''open'' and pr.expires_at <= now())\n'
       || E'     or (pr.funded_anyway_loan is distinct from p_loan and app_private.loan_funded_anyway(ln.borrower_user_id, p_loan)) then return null; end if;\n'),
      (33, 'public.proof_ask_for_loan(uuid)',
       E'    ''elsewhere'', pr.status = ''open'' and app_private.proof_sent_elsewhere(pr.user_id, coalesce(pr.sent_at, pr.created_at)),\n',
       E'    ''elsewhere'', pr.status = ''open'' and app_private.proof_came_in(pr.id, p_loan),\n'
       || E'    ''team_view'', case when pr.status = ''open'' then app_private.proof_team_view(pr.user_id, pr.items) end,\n'
       || E'    ''ours'', pr.status = ''open'' and app_private.proof_came_in(pr.id, p_loan) and not app_private.proof_came_in(pr.id, p_loan, true),\n'),

      -- (7) "Fund anyway" again on the same link: the loan before it stays free
      (40, 'public.fund_without_proof(uuid, text)',
       E'  set funded_anyway_loan = p_loan,',
       E'  set funded_anyway_before = case when pr.funded_anyway_loan is null or pr.funded_anyway_loan = p_loan then pr.funded_anyway_before\n'
       || E'                                  else pr.funded_anyway_before || pr.funded_anyway_loan end,\n'
       || E'      funded_anyway_loan = p_loan,'),
      (41, 'app_private.proof_hold_needed(public.loans)',
       E'  if not found or pr.funded_anyway_loan is not distinct from p_loan.id then\n',
       E'  if not found or app_private.loan_funded_anyway(p_loan.borrower_user_id, p_loan.id) then\n'),
      (42, 'app_private.papers_recheck(public.loans)',
       E'  if exists (select 1 from public.proof_requests p where p.user_id = p_loan.borrower_user_id and p.funded_anyway_loan = p_loan.id)\n',
       E'  if app_private.loan_funded_anyway(p_loan.borrower_user_id, p_loan.id)\n'),
      (43, 'public.my_papers(text)',
       E'  -- The team funded them without the papers in the last 90 days: the backstop does not ask them (papers_ask),\n'
       || E'  -- so the form does not either.\n'
       || E'  if exists (select 1 from public.proof_requests p where p.user_id = v_uid and p.funded_anyway_loan is not null\n'
       || E'             and p.funded_anyway_at > now() - interval ''90 days'') then\n'
       || E'    return jsonb_build_object(''on'', false);\n'
       || E'  end if;\n',
       E'  -- ("Fund anyway" was for that one loan: a new request follows the rule.)\n'),
      (44, 'app_private.papers_ask(uuid, text, uuid)',
       E'  -- The team funded them without the papers ("Fund anyway") in the last 90 days: they decided, so not asked again.\n'
       || E'  if exists (select 1 from public.proof_requests p where p.user_id = p_user and p.funded_anyway_loan is not null\n'
       || E'             and p.funded_anyway_at > now() - interval ''90 days'') then\n'
       || E'    return null;\n'
       || E'  end if;\n',
       E'  -- ("Fund anyway" was for that one loan, papers_recheck: a later request is asked like anyone''s.)\n'),
      -- that loan was funded and its link is still open: for the next request it is a new ask, so they are told again
      (45, 'app_private.papers_ask(uuid, text, uuid)',
       E' into v_told\n      from jsonb_array_elements(t.items) i;\n',
       E' into v_told\n      from jsonb_array_elements(t.items) i;\n'
       || E'      if t.funded_anyway_loan is not null and not v_parks then v_told := ''{}''; end if;\n'),

      -- (6) the bill they tapped counts for each request; (7) a loan funded anyway asks for nothing
      (50, 'app_private.papers_recheck(public.loans)',
       E'  from (select p_loan.reason, p_loan.created_at, p_loan.id\n',
       E'  from (select app_private.papers_loan_reason(p_loan.id, p_loan.reason) as reason, p_loan.created_at, p_loan.id\n'),
      (51, 'app_private.papers_recheck(public.loans)',
       E'        select x.reason, x.created_at, x.id from public.loans x\n',
       E'        select app_private.papers_loan_reason(x.id, x.reason), x.created_at, x.id from public.loans x\n'),
      (52, 'app_private.papers_recheck(public.loans)',
       E'          and x.created_at > now() - interval ''7 days'') q;\n',
       E'          and x.created_at > now() - interval ''7 days'' and not app_private.loan_funded_anyway(x.borrower_user_id, x.id)) q;\n'),

      -- (5) our own waiting link is ours to open again: the hours start now, and they are told once
      (60, 'app_private.papers_ask(uuid, text, uuid)',
       E'  if v_parks and (n.status = ''submitted'' or not app_private.papers_own_link(n)) then return null; end if;\n',
       E'  if v_parks and not app_private.papers_own_link(n) then\n'
       || E'    if n.papers is not null then\n'
       || E'      v_papers := app_private.paper_states(p_user, p_reason);\n'
       || E'      update public.proof_requests p set papers = v_papers where p.id = n.id and p.papers is distinct from v_papers;\n'
       || E'    end if;\n    return null;\n  end if;\n'),
      (61, 'app_private.papers_ask(uuid, text, uuid)',
       E'      if v_items is distinct from t.items or not v_parks or t.expires_at <= now() then\n',
       E'      if v_items is distinct from t.items or t.status <> ''open'' or not v_parks or t.expires_at <= now() then\n'),
      (62, 'app_private.papers_ask(uuid, text, uuid)',
       E'            sent_at = case when v_parks then p.sent_at else now() end,\n',
       E'            sent_at = case when v_parks and t.status = ''open'' then p.sent_at else now() end,\n'),

      -- (2) the team's page reads the file and the state from the link's papers: never an old picture of them
      (63, 'app_private.papers_ask(uuid, text, uuid)',
       E'        where p.id = t.id;\n      end if;\n',
       E'        where p.id = t.id;\n      elsif t.papers is distinct from v_papers then\n        update public.proof_requests p set papers = v_papers where p.id = t.id;\n      end if;\n'),
      (64, 'app_private.papers_settle_links(uuid, text)',
       E'      elsif r.items is distinct from v_waiting then\n',
       E'      elsif r.items is distinct from v_waiting or r.papers is distinct from v_papers then\n'),

      -- (8) the payday moved: look again
      (70, 'app_private.papers_after_landing()',
       E'(tg_op = ''INSERT'' or old.status is distinct from new.status) then\n',
       E'(tg_op = ''INSERT'' or old.status is distinct from new.status or old.payday is distinct from new.payday) then\n'),

      -- (9) the link's own words on the link
      (80, 'app_private.paper_states(uuid, text)',
       E'      ''done'', v_state = ''done'',\n      ''state'', v_state,',
       E'      -- what the same paper says on a proof link, where there is an "I don''t have this" button (papers_items)\n'
       || E'      ''link_hint'', case when x->>''id'' = ''papers_pay_lands'' then x->>''hint'' end,\n'
       || E'      ''done'', v_state = ''done'',\n      ''state'', v_state,'),
      (81, 'app_private.papers_items(jsonb, text[], boolean)',
       E'''hint'', x->>''hint'',',
       E'''hint'', coalesce(x->>''link_hint'', x->>''hint''),'),
      (82, 'app_private.papers_ask(uuid, text, uuid)',
       E'      from jsonb_array_elements(t.items) with ordinality a(i, o)\n      where (not v_own\n',
       E'      from (select app_private.papers_item_fresh(z.i, v_items) as i, z.o from jsonb_array_elements(t.items) with ordinality z(i, o)) a\n      where (not v_own\n'),

      -- (2) our failure waits for the team, at once
      (90, 'app_private.paper_states(uuid, text)',
       E'      select e.readable, e.created_at into a from public.evidence_card_attempts e\n      where e.user_id = p_user and e.card = case',
       E'      select e.readable, e.created_at, e.failed, e.path into a from public.evidence_card_attempts e\n      where e.user_id = p_user and e.card = case'),
      (91, 'app_private.paper_states(uuid, text)',
       E'        if a.readable is null or a.readable then\n          v_state := case when a.created_at > now()',
       E'        if a.failed or a.readable is null or a.readable then\n          v_file := a.path;\n          v_state := case when not a.failed and a.created_at > now()'),
      -- ... with the file, so the team can open it from Proof requests (proof_requests.papers keeps these rows)
      (95, 'app_private.paper_states(uuid, text)',
       E'  v_cash text;\n', E'  v_cash text;\n  v_file text;\n  v_again timestamptz;\n'),
      -- ... until "Ask again": what was sent for that paper before it no longer waits for anyone
      (88, 'app_private.paper_states(uuid, text)',
       E'    if (x->>''done'')::boolean then\n', E'    v_again := app_private.paper_asked_again(p_user, x);\n    if (x->>''done'')::boolean then\n'),
      (89, 'app_private.paper_states(uuid, text)',
       E'      if found then\n        v_doc := d.id; v_sent := d.sent_at;\n', E'      if found and d.sent_at > v_again then\n        v_doc := d.id; v_sent := d.sent_at;\n'),
      (98, 'app_private.paper_states(uuid, text)',
       E'      if found then\n        v_sent := a.created_at;\n', E'      if found and a.created_at > v_again then\n        v_sent := a.created_at;\n'),
      (96, 'app_private.paper_states(uuid, text)',
       E'v_sent := null; v_cash := null;\n', E'v_sent := null; v_cash := null; v_file := null;\n'),
      (97, 'app_private.paper_states(uuid, text)',
       E'''days'', v_days, ''doc'', v_doc,\n',
       E'''days'', v_days, ''doc'', v_doc,\n      ''file'', case when v_state = ''waiting_team'' and v_link is null then v_file end,\n'),
      (92, 'app_private.paper_states(uuid, text)',
       E'        select e.readable, e.created_at into a from public.evidence_card_attempts e\n        where e.user_id = p_user and e.card = ''bill''',
       E'        select e.readable, e.created_at, e.failed into a from public.evidence_card_attempts e\n        where e.user_id = p_user and e.card = ''bill'''),
      (93, 'app_private.paper_states(uuid, text)',
       E'        if found then\n          v_state := case when a.readable is null and a.created_at',
       E'        if found and a.created_at > v_again then\n          v_state := case when not a.failed and a.readable is null and a.created_at'),
      -- (2) ... and is not one of their 6 tries a day. A read that never answered is ours too. 20 sends a day in all.
      (94, 'public.evidence_card_begin(uuid, text, text)',
       E'  select count(*) into v_count from public.evidence_card_attempts a\n   where a.user_id = p_user and a.card = p_card and a.created_at >= v_day;\n  if v_count >= 6 then\n',
       E'  select count(*) into v_count from public.evidence_card_attempts a\n   where a.user_id = p_user and a.card = p_card and a.created_at >= v_day\n'
       || E'     and not a.failed and not (a.readable is null and a.created_at < now() - interval ''3 minutes'');\n'
       || E'  if v_count >= 6 or (select count(*) >= 20 from public.evidence_card_attempts a\n'
       || E'                      where a.user_id = p_user and a.card = p_card and a.created_at >= v_day) then\n'),

      -- (3) a sales record from someone who sells: a person looks (the read leaves it "needs_review", never "looks good")
      (100, 'app_private.paper_states(uuid, text)',
       E'        elsif d.doc_type = ''payslip'' or d.doc_type in (''coe'', ''salary_notice'', ''contract'') then\n',
       E'        elsif x->>''label'' = ''Proof of what you earn'' and d.doc_type = ''other'' and d.verdict = ''needs_review'' then\n'
       || E'          v_state := ''waiting_team'';   -- their own sales record\n'
       || E'        elsif d.doc_type = ''payslip'' or d.doc_type in (''coe'', ''salary_notice'', ''contract'') then\n'),
      -- (3) ... and only a person's "Approve" makes it the proof of what they earn (decided_by 'auto…' never does)
      (101, 'app_private.papers_check(uuid, text)',
       E'      ''done'', coalesce((v_parts->>''income'')::boolean, false) or ''papers_payslips'' = any(v_ok)));\n',
       E'      ''done'', coalesce((v_parts->>''income'')::boolean, false) or ''papers_payslips'' = any(v_ok)\n'
       || E'        or exists (select 1 from public.income_documents d\n'
       || E'                   where d.user_id = p_user and d.doc_type = ''other'' and d.status = ''done'' and d.created_at >= v_since\n'
       || E'                     and d.decision = ''approved'' and coalesce(d.decided_by, ''auto'') not like ''auto%'')));\n'),

      -- (4) the 7-day rule
      (110, 'app_private.no_papers_state(uuid, jsonb, timestamptz)',
       E'    if not coalesce(s5.ways && array[''Messenger'', ''push''], false) then\n',
       E'    -- The same when it went out there next to other channels, or by email: they may have answered where we cannot see it.\n'
       || E'    if not coalesce(s5.ways && array[''Messenger'', ''push''], false)\n'
       || E'       or exists (select 1 from unnest(s5.ways) w where lower(w) in (''whatsapp'', ''email'')) then\n')
    ) v(n, fn, old, new) order by fn, n
  loop
    if v_fn is distinct from r.fn then
      if v_def is distinct from v_was then execute v_def; end if;
      v_fn := r.fn;
      v_was := pg_get_functiondef(to_regprocedure(r.fn));
      if v_was is null then raise exception 'papers_last_check: no function %', r.fn; end if;
      v_def := v_was;
    end if;
    if position(r.new in v_def) > 0 then continue; end if;       -- already there (a second run)
    if length(v_def) - length(replace(v_def, r.old, '')) <> length(r.old) then
      raise exception 'papers_last_check: piece % is not in % exactly once', r.n, r.fn;
    end if;
    v_def := replace(v_def, r.old, r.new);
  end loop;
  if v_def is distinct from v_was then execute v_def; end if;
end;
$do$;

-- 3) New ------------------------------------------------------------------------------------------------------------------
-- (6) "What happened?" is saved just after the request: "a bill" then asks for the bill. Never stops the save.
create or replace function app_private.papers_after_what_happened()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.loans;
begin
  begin
    if new.what_happened is distinct from 'bill' then return new; end if;
    select * into l from public.loans x
    where x.id = new.loan_id and x.loan_status = 'Requested' and (x.on_hold_since is null or x.on_hold_reason = 'awaiting_proof');
    if found then
      perform app_private.papers_recheck(l);
      perform app_private.sync_proof_holds(l.borrower_user_id);
    end if;
  exception when others then
    raise warning 'papers_after_what_happened(%): %', new.loan_id, sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function app_private.papers_after_what_happened() from public, anon, authenticated;
drop trigger if exists papers_after_what_happened on public.loan_sick_answers;
create trigger papers_after_what_happened after insert or update of what_happened on public.loan_sick_answers
  for each row execute function app_private.papers_after_what_happened();

-- (3) Does the papers rule ask this person for "Proof of what you earn" (they sell, or work for themselves)? The read of
-- their sends asks this before it turns a sales record away (_shared/incomeDocs.ts). Service role only.
create or replace function public.papers_sells(p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return app_private.papers_rule_on()
    and exists (select 1 from jsonb_array_elements(app_private.papers_check(p_user, '')) x where x->>'label' = 'Proof of what you earn');
exception when others then
  return false;
end;
$$;
revoke all on function public.papers_sells(uuid) from public, anon, authenticated;
grant execute on function public.papers_sells(uuid) to service_role;

-- (1) A person declined a paper they sent: it is asked again at once, and the 4 / 20 / 24 hours start at that moment, in full
-- (proof_requests.declined_at). Not while something else of theirs waits: a photo in Messenger nobody turned into a paper, a
-- link they sent, another paper being read or with the team. Never stops the save.
create or replace function app_private.proof_after_decline()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  n public.proof_requests;
begin
  begin
    if new.decision is distinct from 'declined' or coalesce(new.decided_by, 'auto') like 'auto%' then return new; end if;
    if tg_op = 'UPDATE' then
      if old.decision is not distinct from 'declined' then return new; end if;
    end if;
    select * into n from public.proof_requests p where p.user_id = new.user_id
    order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1;
    if n.id is null or n.status = 'reviewed'
       or exists (select 1 from public.proof_requests q where q.user_id = new.user_id and q.status = 'submitted' and coalesce(q.files, '[]'::jsonb) <> '[]'::jsonb)
       or exists (select 1 from jsonb_array_elements(app_private.paper_states(new.user_id, app_private.papers_reasons(new.user_id))) x
                  where x->>'state' in ('reading', 'waiting_team'))
       or exists (select 1 from public.messenger_attachments m
                  where m.user_id = new.user_id and coalesce(m.sent_at, m.created_at) > greatest(n.created_at, n.reviewed_at, n.declined_at)
                    and not exists (select 1 from public.income_documents d where d.user_id = new.user_id
                                    and d.created_at between coalesce(m.sent_at, m.created_at) - interval '5 minutes' and coalesce(m.sent_at, m.created_at) + interval '5 minutes')) then
      return new;
    end if;
    update public.proof_requests p set declined_at = now() where p.id = n.id;
    perform app_private.sync_proof_holds(new.user_id);
  exception when others then
    raise warning 'proof_after_decline(%): %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function app_private.proof_after_decline() from public, anon, authenticated;
drop trigger if exists proof_after_decline on public.income_documents;
create trigger proof_after_decline after insert or update of decision on public.income_documents
  for each row execute function app_private.proof_after_decline();
