-- The AI's questions about a paper, asked wherever they sent it (George, 2026-12-17: "check all forms so that the AI
-- checks, and then gives questions later"). Every form that writes an income document gets questions from the same read,
-- but only /documents (and, since 20261217160000, the loan form) showed them.
--   1. my_paper_questions: the next send with open questions, whatever form it came from. The home screen asks them.
--      Not while a loan is out: then the home screen is for repaying (/documents still shows them).
--   2. get_send_link: how many questions wait about what came through this link. A number only: the page has no sign-in,
--      so the question itself (it can carry an amount or a name) is asked inside Moodeng.
--   3. answer_my_paper_question (20261217160000): clearer words for a question the form never showed, so neither the AI
--      read nor the team takes them for the borrower's.
-- Safe to run twice.
create or replace function public.my_paper_questions()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    -- Somebody we turned down is asked nothing.
    select u.id, u.preferred_locale, u.market from public.users u
    where u.id = auth.uid() and coalesce(u.loan_access_status::text, '') <> 'rejected'
      and not exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.loan_status = 'Lent' and l.repayment_status = 'Unpaid')
  ), newest as (
    -- The newest send for each paper of the loan form, and the newest one from anywhere else.
    select distinct on (coalesce(s.paper, '')) d.*, s.paper
    from public.income_documents d
    join me on me.id = d.user_id
    left join lateral (select p.paper from public.paper_sends p where p.doc_id = d.id order by p.created_at desc limit 1) s on true
    where d.created_at > now() - interval '14 days'
    order by coalesce(s.paper, ''), d.created_at desc
  ), asks as (
    select n.id, n.created_at, n.paper, jsonb_array_length(n.questions) as total,
           (select jsonb_agg(jsonb_build_object('id', q->>'id', 'q', public.income_doc_question_text(q, me.preferred_locale, me.market),
                                                'kind', coalesce(q->>'kind', 'text')) order by o)
            from jsonb_array_elements(n.questions) with ordinality t(q, o)
            where not exists (select 1 from jsonb_array_elements(coalesce(n.answers, '[]'::jsonb)) a where a->>'id' = q->>'id')
              -- the ones the loan form asks with a row of their own (paper_form_questions)
              and (n.paper is null or q->>'id' not in ('p0', 'p3', 'p4'))) as open
    from newest n cross join me
    where n.status = 'done' and n.verdict is distinct from 'resend' and jsonb_typeof(n.questions) = 'array'
      and (n.decision is null or (n.decision = 'approved' and coalesce(n.decided_by, '') like 'auto%'))
  )
  select jsonb_build_object('doc', a.id, 'sent_at', a.created_at, 'paper', a.paper, 'open', a.open,
                            'total', case when a.paper is not null then (select count(*) from public.income_documents d cross join lateral app_private.paper_form_questions(d.questions, d.answers) where d.id = a.id)
                                          else a.total end)
  from asks a where a.open is not null
  order by a.created_at desc limit 1
$$;
revoke all on function public.my_paper_questions() from public, anon;
grant execute on function public.my_paper_questions() to authenticated;

do $do$
declare
  v_def text;
  v_old text := '(not asked here: the loan form asks for this paper by itself)';
begin
  select pg_get_functiondef('public.answer_my_paper_question(uuid, text, text)'::regprocedure) into v_def;
  if position(v_old in v_def) > 0 then
    execute replace(v_def, v_old, '[Not the borrower''''s words: we did not show them this question. The loan form asks for this paper separately.]');
  end if;
end;
$do$;

do $do$
declare
  v_def text;
  v_old text := E'        else ''got'' end\n    ) end\n';
  v_new text := E'        else ''got'' end,\n'
    || E'      -- a number only: this page has no sign-in (my_paper_questions asks them inside Moodeng)\n'
    || E'      ''questions'', case when v_open and d.status = ''done'' and d.verdict is distinct from ''resend''\n'
    || E'                             and (d.decision is null or (d.decision = ''approved'' and coalesce(d.decided_by, '''') like ''auto%''))\n'
    || E'                             and jsonb_typeof(d.questions) = ''array''\n'
    || E'        then (select count(*) from jsonb_array_elements(d.questions) q\n'
    || E'              where not exists (select 1 from jsonb_array_elements(coalesce(d.answers, ''[]''::jsonb)) a where a->>''id'' = q->>''id'')\n'
    || E'                and (l.paper is null or q->>''id'' not in (''p0'', ''p3'', ''p4''))) else 0 end\n'
    || E'    ) end\n';
begin
  select pg_get_functiondef('public.get_send_link(text)'::regprocedure) into v_def;
  if position(v_new in v_def) > 0 then return; end if;
  if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then
    raise exception 'paper_questions_everywhere: get_send_link piece not found once';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$do$;
