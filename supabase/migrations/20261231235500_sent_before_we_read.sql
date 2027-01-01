-- "Send now, held until the papers are read" (George, 2026-12-31).
--
-- A paper sent as a photo is read by Claude every 2 hours. Until then the loan form's proof-of-income check said "we have
-- your paper" and stopped, so the request only existed as an unsent draft. Now the form sends it, and the SERVER keeps it
-- off the board until the paper is read AND the same check passes that the form does (income_doc_useful, for the step of
-- that amount), and until no question of ours about their papers is open.
--
--   app_private.request_read_waits   one row for a request that was sent before we had read everything. No row = this file
--                                    changes nothing for that request (older requests, requests the team puts in by hand,
--                                    tests, Indonesia). The row ends (up_at) when the request goes on the board.
--   app_private.income_gate          incomeDocGate of src/lib/incomeDocSteps.ts, word for word. One table of cases tests both:
--                                    supabase/tests/income_gate_cases.json.
--   app_private.request_read_state   what still keeps it off the board: unread | question | needs | team, null = nothing.
--   proof_hold_needed                also true while that is not null. So the hold is the old 'awaiting_proof': every rule
--                                    that knows it (the sweep, the call holds, Fund anyway) goes on as before.
--   zz_hold_request_p0_read          writes the row on a new request; when the hold lifts it runs the turn-down rules
--                                    once more, because the paper was not read when the request came in.
--   zz_request_read_up               on the board: lenders are told as for a new request, and so is the borrower (once).
--
-- Betting, caps, calls, the two-month rule: their own rules, as they are. When the paper shows betting, the hold is
-- handed to them (read_wait_lifts).
-- "Our turn" is said as our turn: my_request_status "reading", person_stage, last_check, the proof guard's posts, Admin.
--
-- Switch: telegram_bot_settings.request_read_wait ('on'). Off = no new row and the form stops as before; a request that is
-- already held stays held until its paper is read. ON only after kyc-cross-check knows request_up / request_needs.
-- Nothing is sent by this file. Safe to run again. Tests: supabase/tests/sent_before_we_read.sh.
-- Dry run: supabase/queries/dryrun_20261231235500_sent_before_we_read.sql.

insert into public.telegram_bot_settings (key, value) values ('request_read_wait', 'off') on conflict (key) do nothing;

create table if not exists app_private.request_read_waits (
  loan_id uuid primary key references public.loans (id) on delete cascade deferrable initially deferred,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  let_at timestamptz,                          -- "Approve: put it on the board", with a reason
  let_by uuid,
  asked_docs uuid[] not null default '{}',     -- the papers we told them are not enough
  asked_at timestamptz,
  up_at timestamptz,
  told_at timestamptz
);
create index if not exists request_read_waits_user on app_private.request_read_waits (user_id) where up_at is null;
alter table app_private.request_read_waits enable row level security;
revoke all on app_private.request_read_waits from public, anon, authenticated;

create or replace function app_private.request_read_wait_on() returns boolean
language sql stable security definer set search_path to '' as $$
  select coalesce((select lower(btrim(replace(s.value, '"', ''))) = 'on' from public.telegram_bot_settings s where s.key = 'request_read_wait'), false)
     and coalesce((select g.is_on from app_private.proof_guard_settings() g), false);
$$;

-- What the loan form's proof-of-income check reads, for one person. The body of public.get_income_doc_requirement as it was.
create or replace function app_private.income_doc_facts(p_user uuid) returns jsonb
language sql stable security definer set search_path to '' as $$
  with recent as (
    select d.*
    from public.income_documents d
    where d.user_id = p_user
      and d.created_at > now() - interval '90 days'
      and d.decision is distinct from 'declined'
      and (d.decision = 'approved' or d.verdict is distinct from 'resend')
  )
  select jsonb_build_object(
    'tiers', app_private.income_doc_tiers_for(p_user),
    'doc', (
      select jsonb_build_object(
        'created_at', r.created_at,
        'months', (r.metrics->>'months_covered')::numeric,
        'read', r.status in ('done', 'failed', 'skipped'),
        'approved', r.decision = 'approved'
      )
      from recent r
      where app_private.income_doc_useful(r)
      order by r.created_at desc
      limit 1
    ),
    'latest', (
      select jsonb_build_object(
        'id', d.id,
        'created_at', d.created_at,
        'read', d.status in ('done', 'skipped'),
        -- Waiting to be read again by itself: not a failure to them, so nothing asks them to send it again.
        'failed', d.status = 'failed' and d.read_retry_at is null,
        -- Not while the first read is still running (it sets read_retry_at too, in case it gets killed).
        'waiting', d.read_retry_at is not null and (d.status = 'failed' or d.read_tries > 0 or d.created_at < now() - interval '10 minutes'),
        'useful', app_private.income_doc_useful(d)
      )
      from public.income_documents d
      where d.user_id = p_user
      order by d.created_at desc
      limit 1
    ),
    'last_funded_at', (
      select max(l.funded_at) from public.loans l
      where l.borrower_user_id = p_user and l.funded_at is not null and coalesce(l.is_test, false) = false
    ),
    'min_score', app_private.income_doc_min_score(),
    'min_usd', null,
    'ok', true
  );
$$;
revoke all on function app_private.income_doc_facts(uuid) from public, anon, authenticated;

create or replace function public.get_income_doc_requirement() returns jsonb
language sql stable security definer set search_path to '' as $$
  -- hold_unread: the server keeps a request off the board until its paper is read, so the form may send it. Not for the
  -- people whose requests are never held (tests, Indonesia).
  select app_private.income_doc_facts(auth.uid()) || jsonb_build_object('hold_unread',
    app_private.request_read_wait_on()
    and exists (select 1 from public.users u where u.id = auth.uid() and not coalesce(u.is_test, false) and u.market is distinct from 'ID'));
$$;

-- incomeDocGate + explainLatest (src/lib/incomeDocSteps.ts): the step of this amount, and what is missing for it.
create or replace function app_private.income_gate(p_amount numeric, p_facts jsonb) returns jsonb
language plpgsql stable set search_path to '' as $$
declare
  d jsonb := case when jsonb_typeof(p_facts -> 'doc') = 'object' then p_facts -> 'doc' end;
  n jsonb := case when jsonb_typeof(p_facts -> 'latest') = 'object' then p_facts -> 'latest' end;
  s jsonb;
  v_months numeric;
  v_missing text;
begin
  select t into s from jsonb_array_elements(case when jsonb_typeof(p_facts -> 'tiers') = 'array' then p_facts -> 'tiers' else '[]'::jsonb end) t
   where jsonb_typeof(t -> 'min') = 'number' and (t ->> 'min')::numeric > 0 and p_amount >= (t ->> 'min')::numeric
   order by (t ->> 'min')::numeric desc limit 1;
  if s is null then return '{"ok": true}'::jsonb; end if;
  v_months := case when jsonb_typeof(s -> 'months') = 'number' then (s ->> 'months')::numeric else 0 end;
  if d is null then
    v_missing := 'doc';
  elsif s -> 'fresh' = 'true'::jsonb
        and ((d ->> 'created_at')::timestamptz <= (p_facts ->> 'last_funded_at')::timestamptz
             or now() - (d ->> 'created_at')::timestamptz > interval '14 days') then
    v_missing := 'fresh';
  elsif v_months > 0 and d -> 'read' = 'true'::jsonb and (d ->> 'months')::numeric < v_months - 0.25 then
    v_missing := 'months';
  end if;
  if v_missing is null then return jsonb_build_object('ok', true, 'min', s -> 'min'); end if;
  -- Their newest send is newer than the one judged: why that one does not count.
  if n is not null and n -> 'useful' is distinct from 'true'::jsonb
     and not coalesce((n ->> 'created_at')::timestamptz <= (d ->> 'created_at')::timestamptz, false) then
    v_missing := case
      when n -> 'waiting' = 'true'::jsonb then 'waiting'
      when n -> 'failed' = 'true'::jsonb then 'unread'
      when n -> 'read' is distinct from 'true'::jsonb then
        case when now() - (n ->> 'created_at')::timestamptz < interval '10 minutes' then 'reading' else v_missing end
      else 'weak' end;
  end if;
  return jsonb_build_object('ok', false, 'min', s -> 'min', 'months', v_months, 'missing', v_missing);
end;
$$;

-- What still keeps a request that was sent before we read everything off the board. null = nothing of this file.
--   unread    our turn: a paper is not read yet ("claude" = it is in Claude's waiting line)
--   question  their turn: we asked something about a paper they sent
--   needs     their turn: read, and not enough for this amount ("missing" as in incomeDocGate)
--   team      a person decides: another paper came another way since, or we told them three times already
create or replace function app_private.request_read_state(p_loan public.loans) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  w app_private.request_read_waits;
  d public.income_documents;
  g jsonb;
  v_unread boolean;
begin
  select * into w from app_private.request_read_waits x where x.loan_id = p_loan.id and x.up_at is null;
  if not found or w.let_at is not null then return null; end if;
  if app_private.loan_funded_anyway(p_loan.borrower_user_id, p_loan.id)
     or exists (select 1 from public.loan_cap_overrides o where o.loan_id = p_loan.id) then
    return null;
  end if;
  g := app_private.income_gate(p_loan.loan_amount, app_private.income_doc_facts(p_loan.borrower_user_id));
  select * into d from public.income_documents x where x.user_id = p_loan.borrower_user_id order by x.created_at desc limit 1;

  if g ->> 'missing' in ('waiting', 'reading') then
    return jsonb_build_object('state', 'unread',
      -- the same words and the same day as paper_states "wait"
      'claude', d.status = 'failed' and d.read_retry_at is not null and position('waits for Claude' in coalesce(d.error, '')) > 0
                and d.created_at > now() - interval '24 hours');
  end if;
  -- Just read: what is worked out from it (where their pay lands, betting) comes a moment later.
  if d.status = 'done' and d.decision is null and d.analyzed_at > now() - interval '2 minutes' then
    return jsonb_build_object('state', 'unread', 'claude', false);
  end if;
  -- A person looked at what they sent after that read, and said it is good.
  if exists (select 1 from public.proof_requests q
              where q.user_id = p_loan.borrower_user_id and q.review = 'ok'
                and coalesce(q.reviewed_by, '') <> '' and q.reviewed_by not like 'Papers %' and q.reviewed_by <> 'Signed by them'
                and q.reviewed_at > greatest(coalesce(d.analyzed_at, d.created_at), w.created_at)) then
    return null;
  end if;
  -- The loan form lets nobody go on with a question of ours open (papersCanSend). Sent before the read, it is asked now.
  if app_private.read_wait_asks(p_loan, d) then return jsonb_build_object('state', 'question'); end if;
  if (g ->> 'ok')::boolean then return null; end if;
  if cardinality(w.asked_docs) >= 3
     or exists (select 1 from public.proof_requests q
                 where q.user_id = p_loan.borrower_user_id and q.status in ('submitted', 'reviewed')
                   and coalesce(q.submitted_at, q.created_at) > greatest(d.created_at, w.created_at)
                   and jsonb_typeof(q.files) = 'array' and jsonb_array_length(q.files) > 0) then
    return jsonb_build_object('state', 'team', 'missing', g -> 'missing');
  end if;
  return jsonb_strip_nulls(jsonb_build_object('state', 'needs', 'missing', g -> 'missing', 'months', g -> 'months', 'min', g -> 'min', 'told_at', w.asked_at));
end;
$$;

-- A question of ours is open about a paper of theirs: on a row of the loan form, or on their newest proof of income when
-- that one is not enough yet (an answer can make it good). Pure reading.
create or replace function app_private.read_wait_asks(p_loan public.loans, p_doc public.income_documents) returns boolean
language plpgsql stable security definer set search_path to '' as $$
begin
  if p_doc.status = 'done' and p_doc.decision is null and p_doc.verdict is distinct from 'resend' and not app_private.income_doc_useful(p_doc)
     and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_doc.questions) = 'array' then p_doc.questions else '[]'::jsonb end) q
                  where not app_private.paper_question_optional(q ->> 'id')
                    and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_doc.answers) = 'array' then p_doc.answers else '[]'::jsonb end) a
                                     where a ->> 'id' = q ->> 'id')
                    and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_doc.questions_settled) = 'array' then p_doc.questions_settled else '[]'::jsonb end) s
                                     where s ->> 'id' = q ->> 'id' and s ->> 'en' is not distinct from q ->> 'en')) then
    return true;
  end if;
  if not app_private.papers_rule_on() or app_private.papers_pass(p_loan.borrower_user_id) then return false; end if;
  return exists (
    select 1 from jsonb_array_elements(app_private.papers_with_names(p_loan.borrower_user_id, app_private.papers_with_questions(p_loan.borrower_user_id,
             app_private.paper_states(p_loan.borrower_user_id, app_private.papers_loan_reason(p_loan.id, p_loan.reason))))) x
     where app_private.paper_asks_open(x) > 0
        or (jsonb_typeof(x -> 'whose') = 'object' and coalesce(x -> 'whose' ->> 'who', '') = ''));
end;
$$;

-- Read, not enough, and what was read is betting (or another reason we turn a request down for): that has its own steps.
-- The sweep lets the request go for a moment, and those rules take it in the same update; if none does, it stays held.
create or replace function app_private.read_wait_lifts(p_loan public.loans) returns boolean
language plpgsql stable security definer set search_path to '' as $$
declare
  st jsonb := app_private.request_read_state(p_loan);
  r jsonb;
begin
  if st is null or st ->> 'state' = 'unread' or app_private.papers_link_parks(p_loan.borrower_user_id) then return false; end if;
  r := app_private.request_decline_reasons(p_loan.borrower_user_id);
  return coalesce((r ->> 'hold')::boolean, false)
      or jsonb_array_length(coalesce(r -> 'reasons', '[]'::jsonb)) > 0
      or coalesce(app_private.bet_gate_state(p_loan.borrower_user_id) ->> 'stage' in ('explain', 'contract', 'proof', 'promise', 'over'), false);
exception when others then
  raise warning 'read_wait_lifts(%): %', p_loan.id, sqlerrm;
  return false;
end;
$$;

-- Still held after a look: they are told once for each paper that is not enough. Not in the night, not next to an open
-- link of ours (that link says what we need), and not when the read itself or a person told them already.
create or replace function app_private.read_wait_tell(p_loan public.loans) returns void
language plpgsql security definer set search_path to '' as $$
declare
  d public.income_documents;
  v_id uuid;
begin
  if app_private.request_read_state(p_loan) ->> 'state' is distinct from 'needs' then return; end if;
  if app_private.proof_guard_daytime(now()) is distinct from now() or app_private.papers_link_parks(p_loan.borrower_user_id) then return; end if;
  select * into d from public.income_documents x where x.user_id = p_loan.borrower_user_id order by x.created_at desc limit 1;
  v_id := coalesce(d.id, '00000000-0000-0000-0000-000000000000'::uuid);
  update app_private.request_read_waits w set asked_docs = w.asked_docs || v_id, asked_at = now()
   where w.loan_id = p_loan.id and w.up_at is null and not v_id = any (w.asked_docs);
  if not found then return; end if;
  if d.verdict is not distinct from 'resend' or d.decision is not null then return; end if;
  perform app_private.proof_request_call('request_needs', p_loan.id);
end;
$$;

create or replace function app_private.hold_request_read() returns trigger
language plpgsql security definer set search_path to '' as $$
declare
  cfg record;
  r jsonb;
begin
  begin
    if new.loan_status is distinct from 'Requested' or new.borrower_user_id is null or new.lender_user_id is not null or new.funded_at is not null
       or coalesce(new.is_test, false) or new.market is not distinct from 'ID' then
      return new;
    end if;
    if tg_op = 'INSERT' then
      -- Only what they send themselves. A request the team puts in by hand is the team's own word.
      if app_private.request_read_wait_on() and auth.uid() is not distinct from new.borrower_user_id
         and exists (select 1 from public.users u where u.id = new.borrower_user_id and not coalesce(u.is_test, false)
                      and u.market is distinct from 'ID' and coalesce(u.loan_access_status::text, '') <> 'rejected')
         and (not (app_private.income_gate(new.loan_amount, app_private.income_doc_facts(new.borrower_user_id)) ->> 'ok')::boolean
              or exists (select 1 from public.income_documents d
                          where d.user_id = new.borrower_user_id and d.decision is null and d.created_at > now() - interval '24 hours'
                            and (d.status in ('pending', 'processing') or (d.status = 'failed' and d.read_retry_at is not null)))) then
        insert into app_private.request_read_waits (loan_id, user_id) values (new.id, new.borrower_user_id) on conflict (loan_id) do nothing;
      end if;
      return new;
    end if;
    -- The hold lifts. hold_request_decline looks at new requests only, and when this one came its paper was not read.
    if new.on_hold_since is null and old.on_hold_since is not null and old.on_hold_reason is not distinct from 'awaiting_proof'
       and exists (select 1 from app_private.request_read_waits w where w.loan_id = new.id and w.up_at is null and w.let_at is null)
       and not app_private.loan_funded_anyway(new.borrower_user_id, new.id)
       and not exists (select 1 from public.loan_cap_overrides o where o.loan_id = new.id) then
      select * into cfg from app_private.request_decline_settings();
      if cfg.mode = 'on' then
        r := app_private.request_decline_reasons(new.borrower_user_id);
        if jsonb_array_length(coalesce(r -> 'reasons', '[]'::jsonb)) > 0 then
          insert into public.request_declines (user_id, loan_id, tracking_id, amount, reasons, facts, mode)
          values (new.borrower_user_id, new.id, new.tracking_id, new.loan_amount, array(select jsonb_array_elements_text(r -> 'reasons')),
                  coalesce(r -> 'facts', '{}'::jsonb), 'on');
          new.on_hold_since := now();
          new.on_hold_reason := 'not_sent';
          perform private.announce_loan_request(new.id, false);
        end if;
      end if;
    end if;
  exception when others then
    -- Never stop someone from asking for a loan because of this.
    raise warning 'hold_request_read(%): %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
-- After the turn-down of a new request (p0_decline), before betting (p1, p2), the papers and the proof hold.
drop trigger if exists zz_hold_request_p0_read on public.loans;
create trigger zz_hold_request_p0_read before insert or update of on_hold_since on public.loans
  for each row execute function app_private.hold_request_read();

create or replace function app_private.request_read_up() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  if tg_op = 'INSERT' then
    -- Nothing held it: it is a request like any other.
    if new.on_hold_since is null then delete from app_private.request_read_waits w where w.loan_id = new.id; end if;
    return null;
  end if;
  if old.on_hold_since is null or new.on_hold_since is not null then return null; end if;
  update app_private.request_read_waits w set up_at = now() where w.loan_id = new.id and w.up_at is null;
  if found and old.on_hold_reason is not distinct from 'awaiting_proof' and new.loan_status = 'Requested' and new.lender_user_id is null and new.funded_at is null
     and not app_private.loan_funded_anyway(new.borrower_user_id, new.id)
     and not exists (select 1 from public.loan_cap_overrides o where o.loan_id = new.id) then
    perform private.announce_loan_request(new.id, true);
    perform app_private.proof_request_call('request_up', new.id);
  end if;
  return null;
exception when others then
  raise warning 'request_read_up(%): %', new.id, sqlerrm;
  return null;
end;
$$;
drop trigger if exists zz_request_read_up on public.loans;
create trigger zz_request_read_up after insert or update of on_hold_since on public.loans
  for each row execute function app_private.request_read_up();

-- For kyc-cross-check (_shared/requestRead.ts) and the request's Telegram card. 'up' can be taken once.
create or replace function public.request_read_message(p_loan uuid, p_kind text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  l public.loans;
  st jsonb;
begin
  select * into l from public.loans x where x.id = p_loan and x.loan_status = 'Requested' and x.lender_user_id is null and x.funded_at is null;
  if not found then return null; end if;
  if p_kind = 'up' then
    if l.on_hold_since is not null then return null; end if;
    update app_private.request_read_waits w set told_at = now() where w.loan_id = l.id and w.up_at is not null and w.told_at is null;
    if not found then return null; end if;
    return jsonb_build_object('user_id', l.borrower_user_id, 'amount', l.loan_amount);
  end if;
  st := app_private.request_read_state(l);
  if st is null or (p_kind = 'needs' and st ->> 'state' <> 'needs') then return null; end if;
  return st || jsonb_build_object('user_id', l.borrower_user_id, 'amount', l.loan_amount);
end;
$$;
-- "Proof of income approved" is not sent while their request waits for exactly that: they hear "it is on the board" next.
create or replace function public.request_read_waits_for(p_user uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (select 1 from app_private.request_read_waits w join public.loans l on l.id = w.loan_id
                  where w.user_id = p_user and w.up_at is null and l.loan_status = 'Requested' and l.on_hold_reason = 'awaiting_proof'
                    and l.created_at > now() - interval '7 days');
$$;
revoke all on function public.request_read_message(uuid, text), public.request_read_waits_for(uuid) from public, anon, authenticated;
grant execute on function public.request_read_message(uuid, text), public.request_read_waits_for(uuid) to service_role;

-- The papers a person has to look at: not one in Claude's line or being read, and not one kept for later.
create or replace function app_private.papers_for_person(p_items jsonb) returns boolean
language sql immutable set search_path to '' as $$
  select exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end) i
                  where i ->> 'claude' is distinct from 'true' and not i ? 'later');
$$;

revoke all on function app_private.request_read_wait_on(), app_private.income_gate(numeric, jsonb), app_private.request_read_state(public.loans),
  app_private.read_wait_asks(public.loans, public.income_documents), app_private.read_wait_lifts(public.loans), app_private.read_wait_tell(public.loans),
  app_private.hold_request_read(), app_private.request_read_up(), app_private.papers_for_person(jsonb) from public, anon, authenticated;

-- The functions that are already there: only these lines, on what is live now.
create or replace function pg_temp.piece(p_fn text, p_old text, p_new text) returns void language plpgsql as $$
declare
  d text := pg_get_functiondef(p_fn::regprocedure);
begin
  if position(p_new in d) > 0 then return; end if;
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '% does not have the expected text once: %', p_fn, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end;
$$;

do $pieces$
begin
  -- The hold itself.
  perform pg_temp.piece('app_private.proof_hold_needed(public.loans)',
$o$  if not found or app_private.loan_funded_anyway(p_loan.borrower_user_id, p_loan.id) then
    return false;
  end if;
  return app_private.proof_link_holds(pr, p_loan.borrower_user_id);$o$,
$n$  if app_private.loan_funded_anyway(p_loan.borrower_user_id, p_loan.id) then
    return false;
  end if;
  -- 20261231235500: or it was sent before we had read their papers, and that is not settled yet.
  return (pr.id is not null and app_private.proof_link_holds(pr, p_loan.borrower_user_id)) or app_private.request_read_state(p_loan) is not null;$n$);

  perform pg_temp.piece('app_private.sync_proof_holds(uuid)',
$o$    needed := app_private.proof_hold_needed(l);
$o$,
$n$    needed := app_private.proof_hold_needed(l);
    -- 20261231235500: read, and it is betting: the betting rules take the hold over, in the update below.
    if needed and l.on_hold_reason = 'awaiting_proof' then
      if app_private.read_wait_lifts(l) then needed := false; else perform app_private.read_wait_tell(l); end if;
    end if;
$n$);

  -- "Approve: put it on the board" with a reason is a person's word for this request.
  perform pg_temp.piece('public.admin_request_approve(uuid, text, timestamptz)',
$o$  perform app_private.sync_proof_holds(p_user);

  select * into v_req$o$,
$n$  -- 20261231235500: also when its paper is not read yet, or was not enough.
  update app_private.request_read_waits w set let_at = now(), let_by = auth.uid() where w.loan_id = v_loan and w.up_at is null;

  perform app_private.sync_proof_holds(p_user);

  select * into v_req$n$);

  -- A paper in Claude's line is not work for the team: no "papers need a look", and told once it is.
  perform pg_temp.piece('app_private.papers_items(jsonb, text[], boolean)',
$o$'waiting', case when p_waiting then true end)$o$,
$n$'waiting', case when p_waiting then true end,
                                                                  -- 20261231235500: our software reads it, nobody has to look
                                                                  'claude', case when p_waiting and (x->>'wait' = 'claude' or x->>'state' = 'reading') then true end)$n$);
  perform pg_temp.piece('app_private.papers_settle_links(uuid, text)',
$o$        update public.proof_requests p set items = v_waiting, papers = v_papers where p.id = r.id;
$o$,
$n$        update public.proof_requests p set items = v_waiting, papers = v_papers where p.id = r.id;
        -- 20261231235500: it was with Claude, now a person has to look: the team is told now.
        if app_private.papers_for_person(v_waiting) and not app_private.papers_for_person(r.items) then
          perform app_private.proof_request_call('papers_waiting', r.id);
        end if;
$n$);
  perform pg_temp.piece('app_private.proof_guard_rows(timestamptz)',
$o$  where n.status = 'submitted'
  order by 1;$o$,
$n$  where n.status = 'submitted'
    -- 20261231235500: not while every paper on it is still with Claude
    and (coalesce(n.items, '[]'::jsonb) = '[]'::jsonb or coalesce(n.files, '[]'::jsonb) <> '[]'::jsonb or app_private.papers_for_person(n.items))
  order by 1;$n$);
  perform pg_temp.piece('app_private.last_check(uuid)',
$o$    if x ->> 'tone' = 'reading' then return o || jsonb_build_object('state', 'wait', 'why', v_text); end if;
$o$,
$n$    if x ->> 'tone' = 'reading' then return o || jsonb_build_object('state', 'wait', 'why', v_text); end if;
    -- 20261231235500: with Claude, and no other paper waits for a person
    if x ->> 'tone' = 'ours' and x ->> 'wait' = 'claude'
       and not exists (select 1 from jsonb_array_elements(p -> 'rows') r where r ->> 'tone' = 'ours' and r ->> 'wait' is distinct from 'claude') then
      return o || jsonb_build_object('state', 'wait', 'why', v_text);
    end if;
$n$);
  perform pg_temp.piece('app_private.paper_words(jsonb)',
$o$else 'sent, nobody has looked yet' end$o$,
$n$when p ->> 'wait' = 'claude' then 'sent, Claude reads it at the next batch'
                          else 'sent, nobody has looked yet' end$n$);
  perform pg_temp.piece('app_private.paper_gap(jsonb, jsonb, boolean)',
$o$    when p ->> 'tone' = 'reading' then$o$,
$n$    when p ->> 'tone' = 'reading' or (p ->> 'tone' = 'ours' and p ->> 'wait' = 'claude') then$n$);

  -- Where they are, for every list of the team and the home screen.
  perform pg_temp.piece('app_private.person_stage(uuid)', $o$  v_betting jsonb;
begin$o$, $n$  v_betting jsonb;
  v_read jsonb;
begin$n$);
  -- The papers rule's own link with nothing on it for a person (all with Claude, or kept until we may ask): nobody "sent it back".
  perform pg_temp.piece('app_private.person_stage(uuid)',
$o$        v_papers := app_private.stage_papers(u.id, l.reason, v_market);
        v_missing := coalesce(v_papers -> 'missing', '[]'::jsonb);
        v_ours := coalesce(v_papers -> 'ours', '[]'::jsonb);$o$,
$n$        if k.status = 'submitted' and app_private.papers_own_link(k) and not app_private.papers_for_person(k.items) then
          k := null; v_unread := false;
        end if;
        v_papers := app_private.stage_papers(u.id, l.reason, v_market);
        v_missing := coalesce(v_papers -> 'missing', '[]'::jsonb);
        v_ours := coalesce(v_papers -> 'ours', '[]'::jsonb);$n$);
  perform pg_temp.piece('app_private.person_stage(uuid)',
$o$          v_detail := v_detail || jsonb_build_object('reader', 'claude');
        end if;
$o$,
$n$          v_detail := v_detail || jsonb_build_object('reader', 'claude');
        end if;
        -- 20261231235500: sent before we had read their proof of income. One thing at a time: what the list above asks for
        -- or still reads comes first.
        v_read := app_private.request_read_state(l);
        if v_read ->> 'state' = 'team' then
          v_ours := v_ours || '["Proof of income"]'::jsonb;
        elsif v_read is not null and jsonb_array_length(v_missing) = 0 and jsonb_array_length(v_reading) = 0
              and not coalesce(k.status = 'open', false) then
          if v_read ->> 'state' = 'unread' then
            v_reading := '["Proof of income"]'::jsonb;
            if coalesce((v_read ->> 'claude')::boolean, false) then v_detail := v_detail || jsonb_build_object('reader', 'claude'); end if;
          elsif v_read ->> 'state' = 'question' then
            v_missing := '["Proof of income"]'::jsonb;
          else
            v_missing := '["A clearer proof of income"]'::jsonb;
            v_detail := v_detail || jsonb_strip_nulls(jsonb_build_object('told_at', v_read -> 'told_at'));
          end if;
        end if;
$n$);
  perform pg_temp.piece('app_private.person_stage(uuid)',
$o$                            when coalesce((v_papers ->> 'question')::boolean, false) then 'paper_question_open'
                            else 'paper_missing' end;
          v_since := case when k.id is not null$o$,
$n$                            when coalesce((v_papers ->> 'question')::boolean, false) or v_read ->> 'state' = 'question' then 'paper_question_open'
                            else 'paper_missing' end;
          v_since := case when k.id is not null$n$);
  perform pg_temp.piece('app_private.stage_team_line(jsonb)',
$o$  v_ask := case
    when dt ? 'asked_at' then$o$,
$n$  v_ask := case
    when dt ? 'told_at' then 'The app told them ' || app_private.stage_day(app_private.stage_ts(dt ->> 'told_at')) || ', nothing new came in.'
    when dt ? 'asked_at' then$n$);

  -- Their own request card.
  perform pg_temp.piece('public.my_request_status()',
$o$        else 'checking' end);
  end if;
$o$,
$n$        else 'checking' end)
      -- 20261231235500: held only because we still read what they sent. Our turn, and it goes up by itself.
      || case when l.on_hold_since is not null and l.on_hold_reason = 'awaiting_proof' and app_private.request_only_reading(v_uid)
              then '{"reading": true}'::jsonb else '{}'::jsonb end;
  end if;
$n$);
  perform pg_temp.piece('public.my_info_needed()',
$o$      where w.waits is not null order by w.at desc limit 1)
  );$o$,
$n$      where w.waits is not null order by w.at desc limit 1),
    -- 20261231235500: read, and not enough for this amount. Not next to an open link: that one says what we need.
    'income', (select x.st from (
        select app_private.request_read_state(l) as st from public.loans l join me on me.id = l.borrower_user_id
        where l.loan_status = 'Requested' and l.on_hold_reason = 'awaiting_proof' and l.funded_at is null and l.created_at > now() - interval '7 days'
        order by l.created_at desc limit 1) x
      where x.st ->> 'state' = 'needs' and not exists (select 1 from link))
  );$n$);

  -- Admin.
  perform pg_temp.piece('public.admin_request_pipeline(integer)',
$o$'hold', l.on_hold_reason, 'hold_since', l.on_hold_since,
             'check',$o$,
$n$'hold', l.on_hold_reason, 'hold_since', l.on_hold_since,
             'read', case when l.on_hold_reason = 'awaiting_proof' then app_private.request_read_state(l) end,
             'check',$n$);
  perform pg_temp.piece('public.admin_request_pipeline(integer)',
$o$'removed_at', pr.loan_removed_at,$o$,
$n$'removed_at', pr.loan_removed_at,
                 -- 20261231235500: the papers rule's own link with nothing for a person on it: nobody sent it back
                 'own', case when app_private.papers_own_link(pr) and not app_private.papers_for_person(pr.items) then true end,$n$);
  perform pg_temp.piece('public.admin_unsent_why(uuid[])',
$o$'hold_since', l.on_hold_since, 'created_at', l.created_at)$o$,
$n$'hold_since', l.on_hold_since, 'created_at', l.created_at,
                 'read', case when l.on_hold_reason = 'awaiting_proof' then app_private.request_read_state(l) end)$n$);
end $pieces$;

-- The one sentence every list goes by: our software still reads something, and nobody else has to do anything.
create or replace function app_private.request_only_reading(p_user uuid) returns boolean
language plpgsql stable security definer set search_path to '' as $$
begin
  return coalesce(app_private.person_stage(p_user) ->> 'blocker' = 'paper_reading', false);
exception when others then
  raise warning 'request_only_reading(%): %', p_user, sqlerrm;
  return false;
end;
$$;
revoke all on function app_private.request_only_reading(uuid) from public, anon, authenticated;
