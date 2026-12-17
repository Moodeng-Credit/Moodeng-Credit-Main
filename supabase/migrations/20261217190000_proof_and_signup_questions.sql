-- The AI's questions about a paper, on the last two forms (George, 2026-12-17: "Yes, add both").
-- A. Proof links (/proof/<token>): after the AI read what came in it writes at most 2 questions (_shared/proofQuestions.ts).
--    The link's own page and the home screen ask them; the last answer starts one fresh read for the team
--    (kyc-cross-check {"proof_answers": id}). An answer never changes the link's status, its send date or a hold on a
--    loan request: only the team's "Looks good" does.
--    proof_requests.ai_ask = {"for": submit_count it was written for, "at", "list": [{id, team, en, local, kind, item}],
--                             "answers": [{id, a, at, files}], "done_at", "past": [earlier rounds]}
-- B. Sign-up: the tap questions about lines on their own papers (20261207150000) get a switch of their own,
--    signup_paper_questions (off | test | on), without the other evidence_signup cards.
-- Safe to run twice.
alter table public.proof_requests add column if not exists ai_ask jsonb;

-- The open questions of one link, in their language. Null = nothing to ask (or nobody to ask).
create or replace function app_private.proof_ask(p_request uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with q as (
    select p.id, p.submitted_at, p.ai_ask, t.q, t.o, u.preferred_locale, u.market,
           exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p.ai_ask->'answers') = 'array' then p.ai_ask->'answers' else '[]'::jsonb end) a
                   where a->>'id' = t.q->>'id') as answered
    from public.proof_requests p
    join public.users u on u.id = p.user_id and coalesce(u.loan_access_status::text, '') <> 'rejected'
    cross join lateral jsonb_array_elements(case when jsonb_typeof(p.ai_ask->'list') = 'array' then p.ai_ask->'list' else '[]'::jsonb end) with ordinality t(q, o)
    where p.id = p_request and p.status = 'submitted' and p.submitted_at > now() - interval '14 days'
      and (p.ai_ask->>'for')::int = greatest(coalesce(p.submit_count, 1), 1)  -- sent again since: those questions are old
  )
  select jsonb_build_object('doc', q.id, 'sent_at', q.submitted_at, 'paper', null, 'total', count(*),
           'open', jsonb_agg(jsonb_build_object('id', q.q->>'id', 'q', public.income_doc_question_text(q.q, q.preferred_locale, q.market),
                                                'kind', coalesce(q.q->>'kind', 'text')) order by q.o) filter (where not q.answered))
  from q group by q.id, q.submitted_at
  having count(*) filter (where not q.answered) > 0
$$;
revoke all on function app_private.proof_ask(uuid) from public, anon, authenticated;

-- The link's page, signed in or not (the token is the key). reading = the AI is still at it, so the page keeps looking.
create or replace function public.proof_link_questions(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'ask', app_private.proof_ask(p.id),
    'reading', p.status = 'submitted' and p.submitted_at > now() - interval '6 minutes'
               and coalesce((p.ai_ask->>'for')::int, 0) < p.submit_count
               and coalesce(u.loan_access_status::text, '') <> 'rejected'
               and app_private.link_pdf_waits(p.id) is null)
  from public.proof_requests p join public.users u on u.id = p.user_id
  where length(p_token) >= 20 and p.token = p_token
$$;
revoke all on function public.proof_link_questions(text) from public;
grant execute on function public.proof_link_questions(text) to anon, authenticated;

-- One answer: words, or more files (a "can you add more?" question). Returns how many questions are left.
create or replace function public.answer_proof_question(p_token text, p_question text, p_answer text default null, p_files jsonb default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.proof_requests;
  v_q jsonb;
  v_item text;
  v_text text := nullif(left(btrim(coalesce(p_answer, '')), 500), '');
  f jsonb;
  clean jsonb := '[]'::jsonb;
  v_ask jsonb;
  v_left integer;
begin
  if p_token is null or length(p_token) < 20 then raise exception 'link not found'; end if;
  select * into r from public.proof_requests where token = p_token for update;
  if not found then raise exception 'link not found'; end if;
  if app_private.proof_ask(r.id) is null then raise exception 'nothing asked'; end if;
  select q into v_q from jsonb_array_elements(r.ai_ask->'list') q where q->>'id' = p_question limit 1;
  if v_q is null then raise exception 'unknown question'; end if;
  if exists (select 1 from jsonb_array_elements(coalesce(r.ai_ask->'answers', '[]'::jsonb)) a where a->>'id' = p_question) then
    return (select jsonb_array_length(app_private.proof_ask(r.id)->'open'));  -- tapped twice
  end if;

  if p_files is not null and jsonb_typeof(p_files) = 'array' and jsonb_array_length(p_files) > 0 then
    if coalesce(v_q->>'kind', 'text') = 'text' then raise exception 'words only'; end if;
    if jsonb_array_length(p_files) > 6 or jsonb_array_length(r.files) + jsonb_array_length(p_files) > 30 then raise exception 'too many files'; end if;
    select i->>'id' into v_item from jsonb_array_elements(r.items) with ordinality t(i, o)
    where i->>'kind' = 'proof' order by (i->>'id' = v_q->>'item') desc nulls last, o limit 1;
    for f in select * from jsonb_array_elements(p_files) loop
      if (f->>'path') is null or left(f->>'path', length(p_token) + 1) <> p_token || '/'
         or exists (select 1 from jsonb_array_elements(r.files) x where x->>'path' = f->>'path')
         or not exists (select 1 from storage.objects o where o.bucket_id = 'proof-requests' and o.name = f->>'path') then
        raise exception 'file not found';
      end if;
      clean := clean || jsonb_build_array(jsonb_build_object(
        'item', v_item, 'path', f->>'path', 'name', left(coalesce(f->>'name', 'file'), 200), 'mime', f->>'mime', 'size', (f->>'size')::bigint, 'ask', p_question));
    end loop;
  elsif v_text is null then
    raise exception 'no answer';
  end if;

  v_ask := jsonb_set(r.ai_ask, '{answers}', coalesce(r.ai_ask->'answers', '[]'::jsonb) || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
    'id', p_question, 'a', v_text, 'files', nullif(jsonb_array_length(clean), 0), 'at', now()))));
  v_left := (select count(*) from jsonb_array_elements(v_ask->'list') q
             where not exists (select 1 from jsonb_array_elements(v_ask->'answers') a where a->>'id' = q->>'id'));
  if v_left = 0 then v_ask := v_ask || jsonb_build_object('done_at', now()); end if;
  update public.proof_requests set ai_ask = v_ask, files = r.files || clean where id = r.id;
  if v_left = 0 then perform app_private.proof_request_call('proof_answers', r.id); end if;
  return v_left;
end;
$$;
revoke all on function public.answer_proof_question(text, text, text, jsonb) from public;
grant execute on function public.answer_proof_question(text, text, text, jsonb) to anon, authenticated;

-- A sent link takes files again while a question that asks for more is open.
create or replace function app_private.proof_request_open(p_token text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.proof_requests r
    where r.token = p_token
      and ((r.status = 'open' and r.expires_at > now())
        or (r.status = 'submitted' and app_private.link_pdf_waits(r.id) is not null)
        or (r.status = 'submitted' and exists (select 1 from jsonb_array_elements(app_private.proof_ask(r.id)->'open') q where q->>'kind' <> 'text')))
  );
$$;

-- The home screen: a paper's questions first (20261217170000), then a proof link's. Same people as there.
do $do$
begin
  if to_regprocedure('app_private.my_income_doc_questions()') is null then
    alter function public.my_paper_questions() rename to my_income_doc_questions;
    alter function public.my_income_doc_questions() set schema app_private;
    revoke all on function app_private.my_income_doc_questions() from public, anon, authenticated;
  end if;
end;
$do$;
create or replace function public.my_paper_questions()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(app_private.my_income_doc_questions(), (
    select a.ask || jsonb_build_object('link', a.token) from (
      select p.token, p.submitted_at, app_private.proof_ask(p.id) as ask
      from public.proof_requests p
      where p.user_id = auth.uid() and p.status = 'submitted' and p.ai_ask is not null
        and not exists (select 1 from public.loans l where l.borrower_user_id = p.user_id and l.loan_status = 'Lent' and l.repayment_status = 'Unpaid')
    ) a where a.ask is not null order by a.submitted_at desc limit 1))
$$;
revoke all on function public.my_paper_questions() from public, anon;
grant execute on function public.my_paper_questions() to authenticated;

-- B. The sign-up questions' own switch.
insert into public.telegram_bot_settings (key, value) values ('signup_paper_questions', 'off'), ('signup_paper_questions_test_user_ids', '')
on conflict (key) do nothing;

do $do$
declare
  v_def text;
  v_p record;
begin
  for v_p in select * from (values
    ('app_private.evidence_switch_on(text,uuid)',
     $a$'evidence_apps_recording', 'evidence_dashboard')$a$,
     $a$'evidence_apps_recording', 'evidence_dashboard', 'signup_paper_questions')$a$),
    ('public.evidence_signup_answer(text,text,text,integer)',
     $a$if not app_private.evidence_switch_on('evidence_signup', v_me) then$a$,
     $a$if not (app_private.evidence_switch_on('evidence_signup', v_me) or app_private.evidence_switch_on('signup_paper_questions', v_me)) then$a$)
  ) x(fn, old, new) loop
    v_def := pg_get_functiondef(v_p.fn::regprocedure);
    if position(v_p.new in v_def) > 0 then continue; end if;
    if length(v_def) - length(replace(v_def, v_p.old, '')) <> length(v_p.old) then
      raise exception 'proof_and_signup_questions: piece of % not found once', v_p.fn;
    end if;
    execute replace(v_def, v_p.old, v_p.new);
  end loop;
end;
$do$;
