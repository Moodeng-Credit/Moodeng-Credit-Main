-- The papers rule: no link for a paper we hold, for a paper still waiting to be read, or a fourth time.
--
-- app_private.papers_ask sends its own proof link by itself. Until now it had no count of asks, no quiet hours, no look
-- at whether a person of the team is writing with the borrower, and no look at files that are not read yet. Measured on
-- the records of the last 30 days: it asked for four papers while the files the person had sent in the chat the hour
-- before were still unread; it wrote at night, seconds after a read; and its row for the payslips said "Payslips for the
-- whole month" to somebody whose payslips we held in part, who then sent the same ones again.
--
-- Now, before the rule tells anybody anything:
--   1. a file of theirs is not read yet (sent in the last 12 hours), or they sent a file in the chat in the last
--      15 minutes                                              → nothing goes out now ('unread')
--   2. a person of the team wrote to them in the last 2 hours  → nothing goes out now ('team')
--   3. it is before 8:00 or after 20:59 in Manila              → nothing goes out now ('night')
--   4. a paper was asked for 3 times already (app_private.link_stop, the same stop as "Ask again" on a link)
--                                                              → that paper is not asked for again: a person decides
--   5. the payslips are held in part                           → the row says which we have and which one is missing,
--      in the words they were already told on the payslip itself (the question "p0" of incomeDocs.ts otherHalfQuestion)
--
-- "Nothing goes out now" never lets a request on the board: where no link holds it, the rule files its own link the way
-- it does for papers that wait for a person (status "submitted", every row "waiting"), marked "later", with no message
-- to them and no post to the team. The next look (every 15 minutes, and after every read) opens that link and sends it.
-- A sign-up has no request to hold: public.papers_for_prescreen keeps it for the next sweep of the pre-screenings
-- (the mark preScreeningAsk.ts already has for "ask in the morning").
-- "Looks good" on a link never counts a row marked "later" as a paper we have (paper_link_ok).
--
-- Nothing here sends a message by itself or changes a row when it is applied.

-- ── 1 ── not now ────────────────────────────────────────────────────────────────────────────────────────────────────
-- Why the rule tells them nothing right now, or null when it may. The hours are the proof guard's own
-- (proof_guard_daytime: 8:00 to 20:59 in Manila); the two hours after a message of the team are those of the other
-- automatic asks (askMissing.ts, quiet_check).
create or replace function app_private.papers_ask_wait(p_user uuid, p_now timestamptz default now())
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (select 1 from public.income_documents d
                  where d.user_id = p_user and d.created_at > p_now - interval '12 hours' and d.decision is null
                    and (d.status in ('pending', 'processing') or (d.status = 'failed' and d.read_retry_at is not null)))
      then 'unread'
    when exists (select 1 from public.messenger_attachments m
                  where m.user_id = p_user and m.skipped is null
                    and coalesce(m.sent_at, m.created_at) > p_now - interval '15 minutes')
      then 'unread'
    when exists (select 1 from public.users u
                   join public.messenger_contacts c on c.contact_id = u.messenger_psid
                  where u.id = p_user and c.team_typed_at > p_now - interval '2 hours')
      then 'team'
    when app_private.proof_guard_daytime(p_now) is distinct from p_now then 'night'
  end;
$$;
revoke all on function app_private.papers_ask_wait(uuid, timestamptz) from public, anon, authenticated;

-- ── 2 ── when they last sent us anything ────────────────────────────────────────────────────────────────────────────
-- The time link_stop counts the asks from (one day before it). Never older than 7 days, the life of a loan request:
-- asks of an earlier request do not stop this one. A link the rule only filed (no file, no answer) is no send of theirs.
create or replace function app_private.papers_last_send(p_user uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(
    now() - interval '7 days',
    (select max(d.created_at) from public.income_documents d where d.user_id = p_user and d.created_at > now() - interval '7 days'),
    (select max(q.submitted_at) from public.proof_requests q
      where q.user_id = p_user and q.submitted_at > now() - interval '7 days'
        and ((jsonb_typeof(q.files) = 'array' and jsonb_array_length(q.files) > 0)
             or (jsonb_typeof(q.answers) = 'object' and q.answers <> '{}'::jsonb))),
    (select max(e.created_at) from public.evidence_card_attempts e where e.user_id = p_user and e.created_at > now() - interval '7 days'),
    (select max(b.submitted_at) from public.borrower_statements b where b.user_id = p_user and b.submitted_at > now() - interval '7 days'),
    (select max(coalesce(m.sent_at, m.created_at)) from public.messenger_attachments m
      where m.user_id = p_user and m.skipped is null and coalesce(m.sent_at, m.created_at) > now() - interval '7 days'));
$$;
revoke all on function app_private.papers_last_send(uuid) from public, anon, authenticated;

-- ── 3 ── the payslips we hold, in the words they were already told ─────────────────────────────────────────────────
-- Their newest payslip in the app that is not a whole month carries the question "p0" (incomeDocs.ts otherHalfQuestion):
-- "We have your payslips for … We still need the one for …". The same sentence goes on the rule's row, so the link
-- and the payslip say one thing. No second way of working out the days: null when that sentence is not there, was
-- answered, or a payslip came on a link since (then the row keeps the rule's own words).
create or replace function app_private.payslip_half_words(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select w.en
    from (select d.created_at, d.metrics, d.questions, d.answers
            from public.income_documents d
           where d.user_id = p_user and d.doc_type = 'payslip' and d.status = 'done' and d.created_at > now() - interval '14 days'
             and coalesce(d.decision, '') <> 'declined' and d.verdict is distinct from 'resend'
           order by d.created_at desc limit 1) n
   cross join lateral (select q ->> 'en' as en
                         from jsonb_array_elements(case when jsonb_typeof(n.questions) = 'array' then n.questions else '[]'::jsonb end) q
                        where q ->> 'id' = 'p0' limit 1) w
   where n.metrics -> 'pay_month' ->> 'status' = 'part'
     and length(w.en) < 400
     and w.en ~ '^We (already )?have your payslips? for .+\. (We still need the one for .+\. No payslip for those days\? Just tell us why\.|If you are paid twice a month, please send the other payslip too, so we can count your full month\.)$'
     -- they typed an answer to it: the team has it
     and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(n.answers) = 'array' then n.answers else '[]'::jsonb end) a
                      where a ->> 'id' = 'p0' and btrim(coalesce(a ->> 'a', '')) <> '')
     -- a payslip came on a link since: the sentence may be out of date
     and not exists (select 1 from public.document_scans s
                      where s.user_id = p_user and s.origin = 'proof_request'
                        and coalesce(s.doc_type, s.extracted ->> 'doc_type') = 'payslip' and s.created_at > n.created_at);
$$;
revoke all on function app_private.payslip_half_words(uuid) from public, anon, authenticated;

-- ── 4 ── "Looks good" never counts a row the rule only kept for later ──────────────────────────────────────────────
-- As 20261215250000, one line changed: a "waiting" row marked "later" is a paper we do NOT have.
create or replace function app_private.paper_link_ok(p_user uuid)
returns text[]
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce(array_agg(distinct m.paper) filter (where m.paper is not null), '{}')
  from (
    select app_private.paper_of_item(i) as paper
    from public.proof_requests p
    cross join lateral jsonb_array_elements(case when jsonb_typeof(p.items) = 'array' then p.items else '[]'::jsonb end) i
    cross join lateral (select case when jsonb_typeof(p.answers) = 'object' and jsonb_typeof(p.answers->(i->>'id')) = 'object'
                                    then p.answers->(i->>'id') end as a) ans
    where p.user_id = p_user and p.status = 'reviewed' and p.review = 'ok' and coalesce(p.reviewed_at, p.created_at) >= now() - interval '90 days'
      and coalesce(p.reviewed_by, '') not in ('Papers rule', 'Papers pass') and jsonb_typeof(i) = 'object'
      and not i ? 'later'
      and (exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p.files) = 'array' then p.files else '[]'::jsonb end) f
                   where jsonb_typeof(f) = 'object' and f->>'item' = i->>'id' and coalesce(f->>'path', '') <> '')
           or ans.a->>'missing' = 'true'
           or i->>'waiting' = 'true'
           or coalesce(p.submitted_at, '-infinity'::timestamptz) < coalesce(p.sent_at, p.created_at))
  ) m;
$$;
revoke all on function app_private.paper_link_ok(uuid) from public, anon, authenticated;

-- The rows of a link whose paper is among these. Pure.
create or replace function app_private.papers_rows_wanted(p_items jsonb, p_wanted jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(i order by o), '[]'::jsonb) from jsonb_array_elements(p_items) with ordinality a(i, o)
   where exists (select 1 from jsonb_array_elements(p_wanted) x where app_private.paper_of_item(x) = app_private.paper_of_item(i));
$$;
revoke all on function app_private.papers_rows_wanted(jsonb, jsonb) from public, anon, authenticated;

-- ── 5 ── the rule itself ────────────────────────────────────────────────────────────────────────────────────────────
-- As 20261219000000 (papers_forgotten), with the stops above. What is new is marked "20261230064000".
create or replace function app_private.papers_ask(p_user uuid, p_reason text, p_pre_screening uuid default null)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_papers jsonb;
  v_items jsonb;
  v_waiting jsonb;
  v_keep jsonb;
  v_new jsonb;
  v_told text[];
  v_parks boolean;
  v_own boolean;
  v_id uuid;
  v_labels text;
  n public.proof_requests;   -- their newest link
  t public.proof_requests;   -- the open link to use again
  v_forgot boolean := false; -- a person's link is the newest, and it never named a paper that is still missing
  -- 20261230064000
  v_all jsonb;                    -- every paper still wanted, before the stops
  v_enough jsonb := '[]'::jsonb;  -- asked for 3 times already: not asked again, a person decides
  v_half text;                    -- the payslips we hold, in the words they were already told
  v_sent timestamptz;             -- when they last sent us anything
  v_later text;                   -- why nothing new is told right now ('unread' | 'team' | 'night'); null = it may go out
begin
  -- Two requests at the same moment must not make two asks.
  perform pg_advisory_xact_lock(hashtextextended('papers_rule:' || p_user::text, 0));
  select * into n from public.proof_requests p where p.user_id = p_user
  order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1;
  v_parks := app_private.papers_link_parks(p_user);
  -- The request already waits on their newest link, and that one is a person's: sent and not looked at yet, or the
  -- team's own ask. The papers are looked at again when it is reviewed (no second message next to the team's).
  if v_parks and not app_private.papers_own_link(n) then
    if n.papers is not null then
      v_papers := app_private.paper_states(p_user, p_reason);
      update public.proof_requests p set papers = v_papers where p.id = n.id and p.papers is distinct from v_papers;
    end if;
    v_forgot := p_pre_screening is null and app_private.papers_forgotten(n, app_private.paper_states(p_user, p_reason), now());
    if not v_forgot then return null; end if;
  end if;
  if p_pre_screening is not null and exists (select 1 from public.proof_requests p where p.pre_screening_id = p_pre_screening) then
    return null;
  end if;
  -- ("Fund anyway" was for that one loan, papers_recheck: a later request is asked like anyone's.)
  -- Each paper with its state: one with nothing sent for it (or a send that is not enough) is asked; one that was sent
  -- and a person has to look at is NOT asked again: the request waits for a person, with no message to them.
  v_papers := app_private.paper_states(p_user, p_reason);
  v_items := app_private.papers_items(v_papers, array['missing', 'not_enough']);
  v_waiting := app_private.papers_items(v_papers, array['reading', 'waiting_team'], true);

  -- 20261230064000: the stops, before anybody is told anything.
  v_all := v_items;
  if jsonb_array_length(v_items) > 0 then
    -- The payslips are held in part: the row says which we have and which one is missing.
    v_half := app_private.payslip_half_words(p_user);
    if v_half is not null then
      select coalesce(jsonb_agg(case when x->>'id' = 'papers_payslips' and x->>'label' = 'Payslips for the whole month'
                                     then x || jsonb_build_object('hint', v_half) else x end order by o), '[]'::jsonb)
        into v_all
      from jsonb_array_elements(v_items) with ordinality a(x, o);
    end if;
    -- Asked for 3 times already, by whoever (link_stop, the stop "Ask again" on a link has): not asked a fourth time.
    -- It waits for a person, like a paper they sent.
    v_sent := app_private.papers_last_send(p_user);
    select coalesce(jsonb_agg(x order by o) filter (where not s.stop), '[]'::jsonb),
           coalesce(jsonb_agg(x || '{"waiting": true, "enough": true}'::jsonb order by o) filter (where s.stop), '[]'::jsonb)
      into v_items, v_enough
    from jsonb_array_elements(v_all) with ordinality a(x, o)
    cross join lateral (select coalesce(app_private.link_stop(p_user, app_private.paper_of_item(x), v_sent, '{"mark": "missing"}'::jsonb) ->> 'mark' = 'person', false) as stop) s;
    v_waiting := v_waiting || v_enough;
    -- A file of theirs is not read yet, the team is writing with them, or it is night in Manila: nothing new now.
    if jsonb_array_length(v_items) > 0 then v_later := app_private.papers_ask_wait(p_user, now()); end if;
  end if;

  if jsonb_array_length(v_items) > 0 then
    -- Never a second link next to an open one. The newest open link; or, while their request waits on it, the newest
    -- link that ran out with one of these papers on it: opened again, so they are not told about the same paper twice.
    select p.id into v_id from public.proof_requests p
    where p.user_id = p_user
      and ((p.status = 'open' and p.expires_at > now())
           -- the rule's own "sent" link (only waiting papers on it) whose papers turned out not to be enough: open again
           or (p.status = 'submitted' and app_private.papers_own_link(p))
           or (p.status = 'open' and p.id = n.id
               and exists (select 1 from jsonb_array_elements(p.items) i cross join jsonb_array_elements(v_items) x
                           where app_private.paper_of_item(i) = app_private.paper_of_item(x))
               and exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.loan_status = 'Requested' and l.on_hold_reason = 'awaiting_proof')))
    -- Two open ones (the team made one next to the rule's): the one that already asks for most of these papers.
    order by (select count(*) from jsonb_array_elements(v_items) x
              where exists (select 1 from jsonb_array_elements(p.items) i where app_private.paper_of_item(i) = app_private.paper_of_item(x))) desc,
             coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1;
    if v_id is not null then
      select * into t from public.proof_requests p where p.id = v_id for update skip locked;
      if not found then return null; end if;                        -- they are sending it right now: the next look settles it
      -- 20261230064000: not now, and they have a link. Nothing is said to them and no second link is made: that link holds
      -- their request (its time moves when it did not, as in the daytime) and the next look adds what is new and sends
      -- only that. On the rule's own open link a paper that came in since is taken off now: taking a row off tells nobody
      -- anything. When none of its rows is left, the link itself is kept for later, like the one filed below (it no
      -- longer counts as told: what it showed them is off it). Not a link somebody was funded anyway on: a later request
      -- is asked anew, so that one is filed below.
      if v_later is not null and (v_parks or p_pre_screening is not null or t.funded_anyway_loan is null) then
        v_own := t.status = 'open' and app_private.papers_own_link(t);
        v_keep := case when v_own then app_private.papers_rows_wanted(t.items, v_items || v_enough) else t.items end;
        if v_own and v_keep = '[]'::jsonb then
          update public.proof_requests p
          set items = (select jsonb_agg(x || jsonb_build_object('waiting', true, 'later', v_later) order by o)
                         from jsonb_array_elements(v_items) with ordinality a(x, o)) || v_waiting,
              papers = v_papers, status = 'submitted', submitted_at = now(), sent_via = '{}',
              sent_at = case when v_parks or p_pre_screening is not null then p.sent_at else now() end
          where p.id = t.id;
        elsif not v_parks and p_pre_screening is null then
          update public.proof_requests p
          set items = v_keep, papers = v_papers, sent_at = now(), expires_at = greatest(p.expires_at, now() + interval '7 days')
          where p.id = t.id;
        elsif v_keep is distinct from t.items or t.papers is distinct from v_papers then
          update public.proof_requests p set items = v_keep, papers = v_papers where p.id = t.id;
        end if;
        return null;
      end if;
    end if;
    -- 20261230064000: not now, and nothing holds their request. The rule files its own link, as for papers that wait
    -- for a person: no message to them, no post to the team. The next look opens it and sends it. A sign-up has no
    -- request to hold (public.papers_for_prescreen keeps it for the next sweep).
    if v_later is not null then
      if v_parks or p_pre_screening is not null then return null; end if;
      insert into public.proof_requests (user_id, items, created_by, papers, status, submitted_at, sent_at)
      values (p_user,
              (select coalesce(jsonb_agg(x || jsonb_build_object('waiting', true, 'later', v_later) order by o), '[]'::jsonb)
                 from jsonb_array_elements(v_items) with ordinality a(x, o)) || v_waiting,
              'Papers rule', v_papers, 'submitted', now(), now())
      returning id into v_id;
      return v_id;
    end if;
    if v_id is not null then
      v_own := app_private.papers_own_link(t);
      -- The papers it lacks, by paper (cf_bank on a team link is the history). On the rule's own link a paper that came
      -- in since is taken off, so they are not stopped by something we have.
      select t.told_papers || coalesce(array_agg(app_private.paper_of_item(i)) filter (where app_private.paper_of_item(i) is not null and i->>'waiting' is distinct from 'true'), '{}') into v_told
      from jsonb_array_elements(t.items) i;
      if t.funded_anyway_loan is not null and not v_parks then v_told := '{}'; end if;
      t.items := (select coalesce(jsonb_agg(i - '{waiting,later,enough}'::text[] order by o), '[]'::jsonb) from jsonb_array_elements(t.items) with ordinality a(i, o));
      select coalesce(jsonb_agg(case when app_private.paper_of_item(x) = any(v_told) then x else x || jsonb_build_object('added_at', now()) end
                                || case when v_forgot and t.id = n.id then '{"forgot": true}'::jsonb else '{}'::jsonb end order by o), '[]'::jsonb)
        into v_new
      from jsonb_array_elements(v_items) with ordinality a(x, o)
      where not exists (select 1 from jsonb_array_elements(t.items) i where app_private.paper_of_item(i) = app_private.paper_of_item(x));
      select coalesce(jsonb_agg(case when app_private.paper_of_item(i) is null or app_private.paper_of_item(i) = any(v_told) then i
                                     else i || jsonb_build_object('added_at', now()) end order by o), '[]'::jsonb) into v_keep
      from (select app_private.papers_item_fresh(z.i, v_all) as i, z.o from jsonb_array_elements(t.items) with ordinality z(i, o)) a
      where (not v_own
             or exists (select 1 from jsonb_array_elements(v_items) x where app_private.paper_of_item(x) = app_private.paper_of_item(i))
             -- 20261230064000: asked for 3 times already. Its row stays where they have it (they can still send it
             -- there); nothing more is said about it.
             or (app_private.paper_of_item(i) = any(v_told)
                 and exists (select 1 from jsonb_array_elements(v_enough) x where app_private.paper_of_item(x) = app_private.paper_of_item(i))))
        -- one item per id: the bill of an earlier request gives way to the prescription of this one
        and not exists (select 1 from jsonb_array_elements(v_new) x where x->>'id' = i->>'id');
      select 'Please send: ' || string_agg(x->>'label', ', ' order by o) || '.' into v_labels
      from jsonb_array_elements(v_new) with ordinality a(x, o) where x ? 'added_at';
      v_items := v_keep || v_new;
      if v_items is distinct from t.items or t.status <> 'open' or not v_parks or t.expires_at <= now() then
        update public.proof_requests p
        set items = v_items, papers = v_papers, status = 'open', submitted_at = case when t.status = 'open' then p.submitted_at end,
            told_papers = array(select distinct unnest(v_told || array(select app_private.paper_of_item(x) from jsonb_array_elements(v_items) x
                                                                       where app_private.paper_of_item(x) is not null))),
            pre_screening_id = coalesce(p.pre_screening_id, p_pre_screening),
            sent_at = case when v_parks and t.status = 'open' and t.id = n.id then p.sent_at
                           when v_parks and t.status = 'open' and not v_forgot then p.sent_at else now() end,
            next_to = case when v_forgot and n.status = 'submitted' then n.id else p.next_to end,
            -- "Asked again" shows its note in place of the list (the link, their home screen): it must name what is added.
            review_note = case when p.review = 'ask_again' and v_labels is not null
                               then concat_ws(' ', nullif(left(btrim(coalesce(p.review_note, '')), greatest(0, 499 - length(v_labels))), ''), v_labels)
                               else p.review_note end,
            expires_at = greatest(p.expires_at, now() + interval '7 days')
        where p.id = t.id;
      elsif t.papers is distinct from v_papers then
        update public.proof_requests p set papers = v_papers where p.id = t.id;
      end if;
      -- Told only about what is new (proofRequests.ts names the items added since it was last sent).
      if exists (select 1 from jsonb_array_elements(v_items) x where not app_private.paper_of_item(x) = any(v_told)) then perform app_private.proof_request_call('proof_request_send', t.id); end if;
      return t.id;
    end if;
    insert into public.proof_requests (user_id, items, created_by, papers, pre_screening_id, told_papers, next_to)
    values (p_user, v_items, 'Papers rule', v_papers, p_pre_screening, array(select app_private.paper_of_item(x) from jsonb_array_elements(v_items) x),
            case when v_forgot then n.id end)
    returning id into v_id;
    perform app_private.proof_request_call('proof_request_send', v_id);
    return v_id;
  end if;

  if jsonb_array_length(v_waiting) = 0 then return null; end if;
  -- 20261230064000: asked for 3 times already and nothing else to ask for. The rule's own open link that shows them
  -- none of these papers any more (nothing of theirs is on it) is filed for a person: its reminders stop and the team
  -- is told. A link that still shows them such a paper IS the third ask: it stays open, so they can still answer it.
  if jsonb_array_length(v_enough) > 0 then
    -- On that open link only those papers stay: one that came in since is taken off (nothing is sent, no time moves).
    update public.proof_requests p set items = app_private.papers_rows_wanted(p.items, v_enough), papers = v_papers
    where p.id in (select q.id from public.proof_requests q
                   where q.user_id = p_user and q.status = 'open' and app_private.papers_own_link(q)
                     and app_private.papers_rows_wanted(q.items, v_enough) <> '[]'::jsonb
                     and (app_private.papers_rows_wanted(q.items, v_enough) <> q.items or q.papers is distinct from v_papers)
                   for update skip locked);
    select * into t from public.proof_requests p
    where p.user_id = p_user and app_private.papers_own_link(p)
      and ((p.status = 'open'
            and not exists (select 1 from jsonb_array_elements(p.items) i cross join jsonb_array_elements(v_enough) x
                            where app_private.paper_of_item(i) = app_private.paper_of_item(x)))
           -- filed for later without a word to the team, and what it was kept for came in: told now, once (the mark goes)
           or (p.status = 'submitted' and exists (select 1 from jsonb_array_elements(p.items) i where i ? 'later')))
    order by coalesce(p.sent_at, p.created_at) desc, p.created_at desc limit 1
    for update skip locked;
    if found then
      update public.proof_requests p set items = v_waiting, papers = v_papers, status = 'submitted', submitted_at = now() where p.id = t.id;
      perform app_private.proof_request_call('papers_waiting', t.id);
      return t.id;
    end if;
  end if;
  if v_parks then return null; end if;
  -- Everything not done was sent (the loan form, a team link, "paid in cash"); a person looks. "Submitted" = the proof
  -- guard parks the request (awaiting_proof); the team is told now, nothing is sent to them.
  insert into public.proof_requests (user_id, items, created_by, papers, pre_screening_id, status, submitted_at, sent_at)
  values (p_user, v_waiting, 'Papers rule', v_papers, p_pre_screening, 'submitted', now(), now())
  returning id into v_id;
  perform app_private.proof_request_call('papers_waiting', v_id);
  return v_id;
end;
$function$;
revoke all on function app_private.papers_ask(uuid, text, uuid) from public, anon, authenticated;

-- ── 6 ── a sign-up: kept for the next sweep while nothing may go out ────────────────────────────────────────────────
-- As 20261226000000. New: while papers_ask_wait says "not now", no link is made. The papers stay "missing" in the
-- answer and the pre-screening gets the mark the sweep reads ("_papers_morning", preScreeningAsk.ts PAPERS_MORNING:
-- the sweep takes it off, asks again, and this function sets it again until the ask may go out). "asked_before" is
-- true in that answer so that papersRule.ts posts no line under the team's card each time; no automatic yes goes
-- through meanwhile, because the papers are still listed as missing.
create or replace function public.papers_for_prescreen(p_pre_screening uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v jsonb := public.papers_look(p_pre_screening);
  v_user uuid;
  v_intake jsonb;
  v_id uuid;
  v_later text;
begin
  if v ->> 'on' is distinct from 'true' or v ? 'no_account'
     or (jsonb_array_length(v -> 'missing') = 0 and jsonb_array_length(coalesce(v -> 'waiting', '[]'::jsonb)) = 0) then return v; end if;
  select p.user_id, coalesce(p.intake, p.draft_intake) into v_user, v_intake from public.pre_screenings p where p.id = p_pre_screening;
  if jsonb_array_length(v -> 'missing') > 0 and v ->> 'asked_before' is distinct from 'true' and not v ? 'skip' then
    v_later := app_private.papers_ask_wait(v_user, now());
    if v_later is not null then
      update public.pre_screenings p set asks = coalesce(p.asks, '{}'::jsonb) || jsonb_build_object('_papers_morning', v -> 'missing')
      where p.id = p_pre_screening;
      return jsonb_build_object('on', true, 'missing', v -> 'missing', 'waiting', coalesce(v -> 'waiting', '[]'::jsonb),
                                'asked', false, 'proof_id', null, 'asked_before', true, 'later', v_later);
    end if;
  end if;
  v_id := app_private.papers_ask(v_user, app_private.prescreen_reason(v_intake), p_pre_screening);
  return jsonb_build_object('on', true, 'missing', v -> 'missing', 'waiting', v -> 'waiting', 'asked', v_id is not null, 'proof_id', v_id,
    'asked_before', v_id is null and exists (select 1 from public.proof_requests p where p.pre_screening_id = p_pre_screening));
end;
$$;
revoke all on function public.papers_for_prescreen(uuid) from public, anon, authenticated;
grant execute on function public.papers_for_prescreen(uuid) to service_role;
