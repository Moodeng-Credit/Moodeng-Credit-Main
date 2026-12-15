-- Papers before a loan request: the last check (2026-12-16). Eleven gaps a review found, all in functions that are live.
--
--  1. The proof guard stopped its clock for ANY paper sent outside the link. Now, while the papers rule says an asked
--     paper is still missing, it goes on about exactly that paper, and the 4 / 20 / 24 hours count from the last time
--     they sent something. Everything asked in, or waiting for the team: the clock is stopped, as before.
--  2. A bill, GScore or rent read that failed on OUR side waits for the team and is not one of the person's tries.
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
-- 20261216125000_two_accounts_papers.sql or another file changed in it stays. A piece that is not there exactly once
-- stops this file with an error, and nothing is changed.
--
-- ORDER: this file after 20261216125000. The app and the edge functions may go before or after it: an old copy of
-- either works with this file, and a new copy works without it.
-- Safe to run twice. Run it in one transaction (psql -1, or the Supabase migration tool).
-- ROLLBACK: the replaced functions are listed in section 2 with the old piece of text next to the new one: swap them back;
--   drop trigger papers_after_what_happened on public.loan_sick_answers; drop the functions of sections 1 and 3;
--   the two new columns may stay.
-- Tests: supabase/tests/papers_last_check.sh

set lock_timeout = '5s';

-- 1) New columns and small functions ----------------------------------------------------------------------------------
-- (2) The read of this send failed on our side (no answer from the AI, a download or a save that failed).
alter table public.evidence_card_attempts add column if not exists failed boolean not null default false;
-- (7) Loans funded anyway on this link before the one in funded_anyway_loan (a second tap must not undo the first).
alter table public.proof_requests add column if not exists funded_anyway_before uuid[] not null default '{}';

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

-- (1) The last time they sent us anything after p_since, good or not, on any way in. Everything proof_sent_elsewhere
-- looks at is here too, plus the bill / GScore sends, a typed PDF password and "I'm paid in cash".
create or replace function app_private.proof_last_sent(p_user uuid, p_since timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select max(t.at) from (
    select greatest(d.created_at, d.password_at) as at from public.income_documents d where d.user_id = p_user
    union all
    select coalesce(m.sent_at, m.created_at) from public.messenger_attachments m
    where m.user_id = p_user and m.kind in ('image', 'file') and m.skipped is distinct from 'not_relevant'
    union all
    select b.submitted_at from public.borrower_statements b where b.user_id = p_user and b.context is distinct from 'loan_request'
    union all
    select k.opened_at from public.locked_pdfs k
    where k.user_id = p_user and k.bucket = 'proof-requests' and k.opened_how in ('typed', 'chat')
    union all
    select e.created_at from public.evidence_card_attempts e where e.user_id = p_user
    union all
    select c.said_at from public.paid_in_cash_says c where c.user_id = p_user) t
  where t.at > p_since;
$$;
revoke all on function app_private.proof_last_sent(uuid, timestamptz) from public, anon, authenticated;

-- (1) What they sent since a link was sent, and what that leaves. Null = nothing sent. Else
--   {at: the last send, stopped: the reminders and the removal stop,
--    missing: [items of the link that the papers rule still misses], in: [labels we have or that wait for the team],
--    unsure: [labels the papers rule knows nothing about: the team looks]}
-- The papers rule off, a pass, or a link with none of its papers: stopped when something came in another way, as before.
-- Any error here: the same, never a removal. Read-only.
create or replace function app_private.proof_guard_sent(p_user uuid, p_items jsonb, p_since timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_at timestamptz;
  v_else boolean;
  v_missing jsonb;
  v_in jsonb;
  v_unsure jsonb;
begin
  v_at := app_private.proof_last_sent(p_user, p_since);
  if v_at is null then return null; end if;
  v_else := app_private.proof_sent_elsewhere(p_user, p_since);
  begin
    if app_private.papers_rule_on() and jsonb_typeof(p_items) = 'array' and not app_private.papers_pass(p_user) then
      select coalesce(jsonb_agg(i.item order by i.o) filter (where s.state in ('missing', 'not_enough')), '[]'::jsonb),
             coalesce(jsonb_agg(i.item->'label' order by i.o) filter (where s.state in ('done', 'reading', 'waiting_team')), '[]'::jsonb),
             coalesce(jsonb_agg(i.item->'label' order by i.o) filter (where s.state is null), '[]'::jsonb)
        into v_missing, v_in, v_unsure
      from jsonb_array_elements(p_items) with ordinality i(item, o)
      left join lateral (
        select x->>'state' as state from jsonb_array_elements(app_private.paper_states(p_user, app_private.papers_reasons(p_user))) x
        where app_private.paper_of_item(x) = app_private.paper_of_item(i.item) limit 1) s on true;
      if jsonb_array_length(v_missing) > 0 then
        return jsonb_build_object('at', v_at, 'stopped', false, 'missing', v_missing, 'in', v_in, 'unsure', v_unsure);
      elsif jsonb_array_length(v_in) > 0 then
        return jsonb_build_object('at', v_at, 'stopped', v_else or jsonb_array_length(v_unsure) = 0, 'in', v_in, 'unsure', v_unsure);
      end if;
    end if;
  exception when others then
    raise warning 'proof_guard_sent(%): %', p_user, sqlerrm;
  end;
  return jsonb_build_object('at', v_at, 'stopped', v_else);
end;
$$;
revoke all on function app_private.proof_guard_sent(uuid, jsonb, timestamptz) from public, anon, authenticated;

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
      -- (1) the sweep's rows: what was sent since the ask, the clock from the last send, (7) and the one loan
      (10, 'app_private.proof_guard_rows(timestamptz)',
       E'a.reminded_at, a.last_call_at, a.last_call_ok,\n           greatest(a.asked_at, l.created_at) as anchor\n',
       E'a.reminded_at, a.last_call_at, a.last_call_ok, a.items,\n           greatest(a.asked_at, l.created_at) as asked_anchor\n'),
      (11, 'app_private.proof_guard_rows(timestamptz)',
       E'      and a.funded_anyway_loan is distinct from l.id\n',
       E'      and not app_private.loan_funded_anyway(a.user_id, l.id)     -- "Fund anyway": this one loan\n'),
      (12, 'app_private.proof_guard_rows(timestamptz)',
       E'  timed as (\n    select w.*,\n           app_private.proof_sent_elsewhere(w.user_id, w.asked_at) as elsewhere,\n',
       E'  -- Something came in since the ask. Everything asked is in or waits for the team: stopped (elsewhere). An asked\n'
       || E'  -- paper is still missing (partly): the hours start again at the last thing they sent.\n'
       || E'  sent as materialized (\n'
       || E'    select w.*, coalesce((g.v->>''stopped'')::boolean, false) as elsewhere, g.v ? ''missing'' as partly, (g.v->>''at'')::timestamptz as last_sent,\n'
       || E'           greatest(w.asked_anchor, case when g.v ? ''missing'' then (g.v->>''at'')::timestamptz end) as anchor\n'
       || E'    from waiting w\n'
       || E'    cross join lateral (select app_private.proof_guard_sent(w.user_id, w.items, w.asked_at) as v offset 0) g\n'
       || E'  ),\n  timed as (\n    select w.*,\n'),
      (13, 'app_private.proof_guard_rows(timestamptz)',
       E'    from waiting w cross join s\n',
       E'    from sent w cross join s\n'),
      (14, 'app_private.proof_guard_rows(timestamptz)',
       E'           when d.elsewhere then case when not d.elsewhere_told then ''elsewhere'' end\n',
       E'           when d.elsewhere then case when not d.elsewhere_told then ''elsewhere'' end\n'
       || E'           -- one note to the team about what came in and what is still missing, then the reminders go on\n'
       || E'           when d.partly and not d.elsewhere_told and (d.team_told_at is null or d.team_told_at < d.last_sent) then ''elsewhere''\n'),
      (15, 'app_private.proof_guard_rows(timestamptz)',
       E'               and p_now >= app_private.proof_guard_daytime(a.asked_at + s.remove_h * interval ''1 hour'')\n',
       E'               and p_now >= app_private.proof_guard_daytime(greatest(a.asked_at, case when g.v ? ''missing'' then (g.v->>''at'')::timestamptz end) + s.remove_h * interval ''1 hour'')\n'),
      (16, 'app_private.proof_guard_rows(timestamptz)',
       E'l.funded_at > a.asked_at and l.repayment_status::text <> ''Paid''\n  where',
       E'l.funded_at > a.asked_at and l.repayment_status::text <> ''Paid''\n'
       || E'  cross join lateral (select app_private.proof_guard_sent(a.user_id, a.items, a.asked_at) as v offset 0) g\n  where'),
      (17, 'app_private.proof_guard_rows(timestamptz)',
       E'    and not app_private.proof_sent_elsewhere(a.user_id, a.asked_at)\n',
       E'    and not coalesce((g.v->>''stopped'')::boolean, false)\n'),

      -- (1) the sweep hands on only what is still missing, and what is in
      (20, 'public.proof_guard_sweep(boolean, timestamptz)',
       E'  blocked boolean := false;\n',
       E'  blocked boolean := false;\n  v_sent jsonb;\n'),
      (21, 'public.proof_guard_sweep(boolean, timestamptz)',
       E'    if r.action = ''remove'' and blocked then continue; end if;\n',
       E'    if r.action = ''remove'' and blocked then continue; end if;\n'
       || E'    v_sent := (select app_private.proof_guard_sent(p.user_id, p.items, coalesce(p.sent_at, p.created_at)) from public.proof_requests p where p.id = r.proof_id);\n'),
      (22, 'public.proof_guard_sweep(boolean, timestamptz)',
       E'      ''items'', pr.items, ''asked_by''',
       E'      ''items'', coalesce(v_sent->''missing'', pr.items), ''sent_at'', v_sent->>''at'', ''partly'', coalesce(v_sent ? ''missing'', false),\n'
       || E'      ''in'', v_sent->''in'', ''unsure'', v_sent->''unsure'', ''asked_by'''),

      -- (1) the Fund popup names only what is missing; (7) this loan's own "Fund anyway" counts, also on an older link
      (30, 'public.proof_ask_for_loan(uuid)',
       E'  rm timestamptz;\nbegin\n',
       E'  rm timestamptz;\n  v_sent jsonb;\nbegin\n'),
      (31, 'public.proof_ask_for_loan(uuid)',
       E'  where p.user_id = ln.borrower_user_id\n  order by coalesce(',
       E'  where p.user_id = ln.borrower_user_id\n  order by (p.funded_anyway_loan is not distinct from p_loan) desc, coalesce('),
      (32, 'public.proof_ask_for_loan(uuid)',
       E'(pr.status = ''open'' and pr.expires_at <= now()) then return null; end if;\n',
       E'(pr.status = ''open'' and pr.expires_at <= now())\n'
       || E'     or (pr.funded_anyway_loan is distinct from p_loan and app_private.loan_funded_anyway(ln.borrower_user_id, p_loan)) then return null; end if;\n'
       || E'  if pr.status = ''open'' then v_sent := app_private.proof_guard_sent(pr.user_id, pr.items, coalesce(pr.sent_at, pr.created_at)); end if;\n'),
      (33, 'public.proof_ask_for_loan(uuid)',
       E'from jsonb_array_elements(pr.items) i),\n',
       E'from jsonb_array_elements(coalesce(v_sent->''missing'', pr.items)) i),\n    ''in'', coalesce(v_sent->''in'', ''[]''::jsonb),\n'),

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
       E'  if v_parks and not app_private.papers_own_link(n) then return null; end if;\n'),
      (61, 'app_private.papers_ask(uuid, text, uuid)',
       E'      if v_items is distinct from t.items or not v_parks or t.expires_at <= now() then\n',
       E'      if v_items is distinct from t.items or t.status <> ''open'' or not v_parks or t.expires_at <= now() then\n'),
      (62, 'app_private.papers_ask(uuid, text, uuid)',
       E'            sent_at = case when v_parks then p.sent_at else now() end,\n',
       E'            sent_at = case when v_parks and t.status = ''open'' then p.sent_at else now() end,\n'),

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
       E'  v_cash text;\n', E'  v_cash text;\n  v_file text;\n'),
      (96, 'app_private.paper_states(uuid, text)',
       E'v_sent := null; v_cash := null;\n', E'v_sent := null; v_cash := null; v_file := null;\n'),
      (97, 'app_private.paper_states(uuid, text)',
       E'''days'', v_days, ''doc'', v_doc,\n',
       E'''days'', v_days, ''doc'', v_doc,\n      ''file'', case when v_state = ''waiting_team'' and v_link is null then v_file end,\n'),
      (92, 'app_private.paper_states(uuid, text)',
       E'        select e.readable, e.created_at into a from public.evidence_card_attempts e\n        where e.user_id = p_user and e.card = ''bill''',
       E'        select e.readable, e.created_at, e.failed into a from public.evidence_card_attempts e\n        where e.user_id = p_user and e.card = ''bill'''),
      (93, 'app_private.paper_states(uuid, text)',
       E'          v_state := case when a.readable is null and a.created_at',
       E'          v_state := case when not a.failed and a.readable is null and a.created_at'),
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
      v_was := pg_get_functiondef(r.fn::regprocedure);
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
