-- The "Web Pay" ask is now "your GCash history as a PDF" (George, 2026-12-30): a GCash screenshot does not say who got the
-- money, GCash's PDF does. Who and what: supabase/functions/_shared/webPayAsk.ts.
--
-- 1) The new row of a link, web_pay_pdf, is a history row for the one list: it counts toward the 3 asks in 24 hours, a file sent
--    on it is seen by the loan form, and the team is told that an open link asks for the history already.
--    Two things it is NOT: "looks good" on it, or "I can't get this" on it, says nothing about the month of history the papers
--    rule asks for. That month is counted by its days, whatever link the file came on.
-- 2) web_pay_ask_stop: nobody is asked who sent that PDF already, whose PDF waits for its password, who was asked for a history
--    3 times in a day, or who the papers rule would not write to right now (papers_ask_wait).
-- 3) web_pay_settle: the PDF came by another door: the link closes, so no reminder goes out for it.
-- 4) link_mark: such a link is done when the PDF with those days is there. Anything else a person looks at: the app never asks
--    again on it because a month is not complete.
-- 5) papers_link_parks, papers_ask: the papers rule looks at their newest link. This one never holds a request (20261228170000),
--    so the rule leaned on a link that held nothing: the papers were not asked, and the request was not held. It looks past it now.
--
-- Nobody is asked by this file. The live functions keep their text, with only the pieces below; it stops when one is not there.
-- Safe to run again. ROLLBACK: take the pieces marked 20261230150000 or web_pay_pdf out again, start_web_pay_proof and web_pay_ask
-- from 20261228170000, drop web_pay_ask_stop (both), web_pay_settle, web_pay_link_done and web_pay_pdf_held.

-- Do we hold a GCash history that came as a PDF and shows these days? Every file of the send is a PDF: by its type, or by its
-- name where only the path is kept (sign-up and statement files get their ending from the type). A PDF somebody made of
-- screenshots still prints "Web Pay" on those days, so it is not one.
create or replace function app_private.web_pay_pdf_held(p_user uuid, p_from date, p_to date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from (
      select d.extracted as x from public.income_documents d
       where d.user_id = p_user and d.status = 'done' and d.doc_type = 'gcash_history' and coalesce(d.decision, '') <> 'declined'
         and d.created_at > now() - interval '120 days'
         and jsonb_typeof(d.files) = 'array' and jsonb_array_length(d.files) > 0
         and not exists (select 1 from jsonb_array_elements(d.files) f where f ->> 'mime' is distinct from 'application/pdf')
      union all
      select s.extracted from public.document_scans s
       where s.user_id = p_user and s.origin is distinct from 'income_doc' and coalesce(s.doc_type, s.extracted ->> 'doc_type') = 'gcash_history'
         and coalesce(s.readable, true) and s.created_at > now() - interval '120 days' and cardinality(s.paths) > 0
         and not exists (select 1 from unnest(s.paths) p(path)
                          where p.path !~* '\.pdf$'
                            and not exists (select 1 from public.proof_requests q
                                             cross join lateral jsonb_array_elements(case when jsonb_typeof(q.files) = 'array' then q.files else '[]'::jsonb end) f
                                            where q.user_id = p_user and q.id::text = s.slot and f ->> 'path' = p.path and f ->> 'mime' = 'application/pdf'))
    ) h
    where coalesce(h.x ->> 'readable', 'true') <> 'false'
      and app_private.evidence_try_date(h.x ->> 'period_start') <= p_from and app_private.evidence_try_date(h.x ->> 'period_end') >= p_to
      and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(h.x -> 'transactions') = 'array' then h.x -> 'transactions' else '[]'::jsonb end) t
                       where app_private.evidence_try_date(t ->> 'date') between p_from and p_to
                         and concat_ws(' ', t ->> 'description', t ->> 'source_text') ~* '\mweb\s?pay\M'));
$$;

-- Why not to ask now, or null. The words are the dry look's (webPayAskRun.ts).
create or replace function app_private.web_pay_ask_stop(p_user uuid, p_from date, p_to date)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_from is null or p_to is null or p_from > p_to then 'days'
    when app_private.web_pay_pdf_held(p_user, p_from, p_to) then 'pdf'
    when exists (select 1 from public.locked_pdfs k where k.user_id = p_user and k.opened_at is null and k.found_at > now() - interval '14 days') then 'locked'
    when app_private.link_stop(p_user, 'papers_history', app_private.papers_last_send(p_user), '{"mark": "missing"}'::jsonb) ->> 'mark' = 'person' then 'asked_3'
    else app_private.papers_ask_wait(p_user, now()) end;
$$;

-- For the server function only.
create or replace function public.web_pay_ask_stop(p_user uuid, p_from date, p_to date)
returns text
language sql
stable
security definer
set search_path = ''
as $$ select app_private.web_pay_ask_stop(p_user, p_from, p_to) $$;

-- Is the PDF there that this link asks for? True too when the link has no such row.
create or replace function app_private.web_pay_link_done(p_user uuid, p_items jsonb)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end) i
                      where i ->> 'id' = 'web_pay_pdf'
                        and not coalesce(app_private.web_pay_pdf_held(p_user, app_private.evidence_try_date(i -> 'run' ->> 'from'), app_private.evidence_try_date(i -> 'run' ->> 'to')), false));
$$;

-- The PDF came in by another door while the link was open. Only a link with nothing else on it. Nothing is sent.
create or replace function app_private.web_pay_settle()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n int;
begin
  update public.proof_requests q
     set status = 'reviewed', review = 'ok', reviewed_at = now(), reviewed_by = 'Web Pay check'
   where q.created_by = 'Web Pay check' and q.status = 'open' and jsonb_typeof(q.items) = 'array' and jsonb_array_length(q.items) > 0
     and not exists (select 1 from jsonb_array_elements(q.items) i where i ->> 'id' is distinct from 'web_pay_pdf')
     and app_private.web_pay_link_done(q.user_id, q.items);
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function app_private.web_pay_pdf_held(uuid, date, date), app_private.web_pay_ask_stop(uuid, date, date), app_private.web_pay_link_done(uuid, jsonb),
  app_private.web_pay_settle(), public.web_pay_ask_stop(uuid, date, date) from public, anon, authenticated;
grant execute on function public.web_pay_ask_stop(uuid, date, date) to service_role;

-- The pieces, into the live text.
do $piece$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      -- which paper the row stands for
      ('app_private.paper_of_item(jsonb)', $o$in ('papers_history', 'cf_bank', 'wallet')$o$, $n$in ('papers_history', 'cf_bank', 'wallet', 'web_pay_pdf')$n$),
      ('app_private.paper_link_items(text)', $o$array['papers_history', 'cf_bank', 'wallet']$o$, $n$array['papers_history', 'cf_bank', 'wallet', 'web_pay_pdf']$n$),
      ('app_private.ask_history_days(text,text,timestamptz)', $o$in ('papers_history', 'wallet', 'bank', 'cf_bank')$o$, $n$in ('papers_history', 'wallet', 'bank', 'cf_bank', 'web_pay_pdf')$n$),
      -- "looks good" on it is not a month of history
      ('app_private.paper_link_ok(uuid)', $o$      and not i ? 'later'$o$, $n$      and not i ? 'later' and i->>'id' is distinct from 'web_pay_pdf'$n$),
      -- a file on it waits for us only until somebody looked; "I can't get the PDF" is not "I have no history"
      ('app_private.paper_link_state(uuid,text,boolean)', $o$      and (p.status = 'submitted' or (p.status = 'reviewed' and p.review = 'ok'))
      and jsonb_typeof(x) = 'object'$o$, $n$      and (p.status = 'submitted' or (p.status = 'reviewed' and p.review = 'ok' and x->>'item' is distinct from 'web_pay_pdf'))
      and jsonb_typeof(x) = 'object'$n$),
      ('app_private.paper_link_state(uuid,text,boolean)', $o$    and app_private.paper_of_item(i) = case when p_paper = 'papers_bill' and p_medical$o$,
       $n$    and i->>'id' is distinct from 'web_pay_pdf' and app_private.paper_of_item(i) = case when p_paper = 'papers_bill' and p_medical$n$),
      -- done = the PDF with those days; else a person, never "the month is not complete" from the app
      ('app_private.link_mark(uuid)', $o$  -- The month of history: our own count of the days decides, as on the loan form.
  if exists (select 1 from jsonb_array_elements(v_items) i where app_private.paper_of_item(i) = 'papers_history')$o$,
       $n$  -- 20261230150000: the PDF that names who got the "Web Pay" payments.
  if not app_private.web_pay_link_done(p.user_id, v_items) then
    return jsonb_build_object('mark', 'person', 'why', 'the GCash PDF with the days we asked about is not here yet');
  end if;
  -- The month of history: our own count of the days decides, as on the loan form.
  if exists (select 1 from jsonb_array_elements(v_items) i where i ->> 'id' is distinct from 'web_pay_pdf' and app_private.paper_of_item(i) = 'papers_history')$n$),
      -- the papers rule looks past this link
      ('app_private.papers_link_parks(uuid)', $o$  where p.user_id = p_user
  order by$o$, $n$  where p.user_id = p_user and p.created_by is distinct from 'Web Pay check'
  order by$n$),
      ('app_private.papers_ask(uuid,text,uuid)', $o$  select * into n from public.proof_requests p where p.user_id = p_user
  order by$o$, $n$  select * into n from public.proof_requests p where p.user_id = p_user and p.created_by is distinct from 'Web Pay check'
  order by$n$),
      ('app_private.papers_ask(uuid,text,uuid)', $o$    where p.user_id = p_user
      and ((p.status = 'open' and p.expires_at > now())$o$, $n$    where p.user_id = p_user and p.created_by is distinct from 'Web Pay check'
      and ((p.status = 'open' and p.expires_at > now())$n$)
    ) t(fn, old, new)
  loop
    select pg_get_functiondef(r.fn::regprocedure) into v_def;
    if position(r.new in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, r.old, ''))) <> length(r.old) then raise exception '% does not have the expected text once', r.fn; end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end $piece$;

-- As 20261228170000, with the new row: the days it is about, and the one list's word before anything is made.
create or replace function public.start_web_pay_proof(p_user uuid, p_items jsonb)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_item jsonb;
  v_from date;
  v_to date;
  v_id uuid;
begin
  if not app_private.web_pay_ask_on() then return null; end if;
  -- two runs at once ask once, and never at the same moment as the papers rule
  perform pg_advisory_xact_lock(hashtextextended('web_pay_ask:' || p_user::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('papers_rule:' || p_user::text, 0));
  if app_private.web_pay_asked(p_user) then return null; end if;
  if not exists (select 1 from public.users u where u.id = p_user and not coalesce(u.is_test, false) and coalesce(u.market, 'PH') <> 'ID'
                 and coalesce(u.loan_access_status::text, 'none') <> 'rejected'
                 and u.blocked_for_good_at is null and u.ghosted_at is null and u.account_status::text = 'active') then return null; end if;
  -- One thing at a time: a request or another link of theirs is waiting.
  if exists (select 1 from public.loans l where l.borrower_user_id = p_user and l.loan_status::text = 'Requested' and l.funded_at is null
             and l.created_at > now() - interval '7 days')   -- older ones are expired, as in proof_guard_rows
     or exists (select 1 from public.proof_requests r where r.user_id = p_user
                and (r.status = 'submitted' or (r.status = 'open' and r.expires_at > now()))) then return null; end if;
  select x.e into v_item
  from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end) with ordinality x(e, n)
  where x.e ->> 'id' = 'web_pay_pdf' and length(btrim(coalesce(x.e ->> 'label', ''))) > 0 order by x.n limit 1;
  v_from := app_private.evidence_try_date(v_item -> 'run' ->> 'from');
  v_to := app_private.evidence_try_date(v_item -> 'run' ->> 'to');
  if v_item is null or app_private.web_pay_ask_stop(p_user, v_from, v_to) is not null then return null; end if;
  insert into public.proof_requests (user_id, items, created_by)
  values (p_user, jsonb_build_array(jsonb_build_object('id', 'web_pay_pdf', 'kind', 'proof', 'label', left(v_item ->> 'label', 140), 'hint', left(v_item ->> 'hint', 200),
                                                       'run', jsonb_build_object('from', v_from, 'to', v_to))), 'Web Pay check')
  returning id into v_id;
  perform app_private.proof_request_call('proof_request_send', v_id);
  return v_id;
end;
$function$;

-- The job (20261228170000) also closes the links that are settled, also when the switch is off or at night: that sends nothing.
create or replace function app_private.web_pay_ask()
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
begin
  begin
    perform app_private.web_pay_settle();
  exception when others then
    raise warning 'web_pay_settle: %', sqlerrm;
  end;
  if not app_private.web_pay_ask_on() then return jsonb_build_object('off', true); end if;
  if extract(hour from now() at time zone 'Asia/Manila') not between 8 and 20 then return jsonb_build_object('night', true); end if;
  -- As app_private.proof_request_call, which only takes an id.
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1)
      || '/functions/v1/kyc-cross-check',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN' limit 1)
    ),
    body := jsonb_build_object('web_pay_ask', true),
    timeout_milliseconds := 60000
  );
  return jsonb_build_object('started', true);
end;
$function$;

revoke all on function app_private.web_pay_ask(), public.start_web_pay_proof(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.start_web_pay_proof(uuid, jsonb) to service_role;
