-- "Your papers aren't complete yet" only when something of ours really stops the request (round 3A, 2026-12-31). Since 20261231060000 the two
-- questions on every payslip (p1 was the photo edited, p2 where is it from) stop nothing, and the reminder on Messenger, the card on Home, the
-- "Your request" card and the send page still counted them.
--
-- 1) paper_question_optional: which questions those are, in ONE place. papers_with_questions marks them with it, and paper_asks_open counts the rest.
-- 2) my_income_doc_questions gives only the questions that stop the request. Everything that says "answer to finish" reads it: Home
--    (my_paper_questions), "Your request", paper_questions_to_tell, app_answers_due. p1 and p2 still show under the paper on the loan form and
--    on /documents. get_send_link counts the same.
-- 3) save_income_doc_answer: the last answer that stops the request sends them all to the team, also with p1 or p2 still open ("I do not have the
--    original" lay unread until the other two were answered). An answer to those afterwards is read as well, a skip is not.
-- 4) paper_states: an earnings screen that is too short waits for a person once they said "I can't get this" about it. Before, only an answer to a
--    question on the file did that, and those questions are for the team now.
-- 5) The AI's open questions on a link that ask for a paper go to the team, as the function does from now on. Whole in ai_ask.moved. Not where
--    everything else on that link was answered already (those answers would be left unread), and not our own checks' questions.
--    A link with nothing open any more goes on by itself: "Ask again" by the app may come up to a day sooner, and the last look at a held request
--    no longer waits for them.
--
-- Nothing is sent here. Live functions keep their text, with only the pieces below; it stops when one is not there. Safe to run again.
-- ROLLBACK: the pieces back the other way; ai_ask.list || ai_ask.moved.

create or replace function app_private.paper_question_optional(p_id text)
returns boolean
language sql
immutable
set search_path = ''
as $$ select coalesce(p_id in ('p1', 'p2'), false) $$;
revoke all on function app_private.paper_question_optional(text) from public, anon, authenticated;

do $piece$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      ('app_private.papers_with_questions(uuid,jsonb)', $o$case when f.q->>'id' in ('p1', 'p2') then '{"optional": true}'::jsonb$o$, $n$case when app_private.paper_question_optional(f.q->>'id') then '{"optional": true}'::jsonb$n$),
      ('app_private.papers_with_questions(uuid,jsonb)', $o$order by f.q->>'id' in ('p1', 'p2'), f.ord$o$, $n$order by app_private.paper_question_optional(f.q->>'id'), f.ord$n$),
      ('app_private.my_income_doc_questions()', $o$jsonb_array_length(n.questions) as total,$o$,
       $n$(select count(*) from jsonb_array_elements(n.questions) k where not app_private.paper_question_optional(k->>'id')) as total,$n$),
      ('app_private.my_income_doc_questions()', $o$and (n.paper is null or q->>'id' not in ('p0', 'p3', 'p4'))$o$,
       $n$and (n.paper is null or q->>'id' not in ('p0', 'p3', 'p4'))
              -- only what stops the request (20261231070000)
              and not app_private.paper_question_optional(q->>'id')$n$),
      ('app_private.my_income_doc_questions()', $o$app_private.paper_form_questions(d.questions, d.answers) where d.id = a.id)$o$,
       $n$app_private.paper_form_questions(d.questions, d.answers) f where d.id = a.id and not app_private.paper_question_optional(f.q->>'id'))$n$),
      ('public.get_send_link(text)', $o$and (l.paper is null or q->>'id' not in ('p0', 'p3', 'p4'))$o$,
       $n$and (l.paper is null or q->>'id' not in ('p0', 'p3', 'p4')) and not app_private.paper_question_optional(q->>'id')$n$),
      ('public.save_income_doc_answer(uuid,uuid,text,text,text)', $o$  if remaining = 0 and d.answers_reviewed_at is null then$o$,
       $n$  -- p1 / p2 answered after the rest was read: read once more. A skip says nothing new.
  if remaining = 0 and d.answers_reviewed_at is not null and app_private.paper_question_optional(p_qid) and answer not like '[%' then
    update public.income_documents set answers_reviewed_at = null where id = p_doc;
    d.answers_reviewed_at := null;
  end if;
  if (remaining = 0 or (not app_private.paper_question_optional(p_qid)
                        and not exists (select 1 from jsonb_array_elements(d.questions) q where not app_private.paper_question_optional(q->>'id')
                                          and not exists (select 1 from jsonb_array_elements(d.answers) a where a->>'id' = q->>'id'))))
     and d.answers_reviewed_at is null then$n$),
      ('app_private.paper_states(uuid,text)', $o$          if (select count(*) > 0 and bool_and(f.answered) from app_private.paper_form_questions(d.questions, d.answers) f) then$o$,
       $n$          if (select count(*) > 0 and bool_and(f.answered) from app_private.paper_form_questions(d.questions, d.answers) f)
             -- "I can't get this", said after they sent it (20261231070000)
             or exists (select 1 from public.paper_cant_says c where c.user_id = p_user and c.paper = 'papers_payslips' and c.said_at > d.sent_at) then$n$)
    ) t(fn, old, new)
  loop
    select pg_get_functiondef(r.fn::regprocedure) into v_def;
    if position(r.new in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, r.old, ''))) <> length(r.old) then raise exception '% does not have the expected text once', r.fn; end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end $piece$;

-- 5)
with open_ as (
  select p.id, q, o, q ->> 'kind' = 'file' and q ->> 'ready' is distinct from 'true' as wants,
         exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p.ai_ask -> 'answers') = 'array' then p.ai_ask -> 'answers' else '[]'::jsonb end) a where a ->> 'id' = q ->> 'id') as answered
    from public.proof_requests p cross join lateral jsonb_array_elements(case when jsonb_typeof(p.ai_ask -> 'list') = 'array' then p.ai_ask -> 'list' else '[]'::jsonb end) with ordinality t(q, o)
   where p.status = 'submitted' and p.submitted_at > now() - interval '14 days' and coalesce(p.ai_ask ->> 'done_at', '') = ''
     and p.ai_ask ->> 'for' = greatest(coalesce(p.submit_count, 1), 1)::text
), go as (
  select id, jsonb_agg(q order by o) filter (where wants and not answered) as moved, coalesce(jsonb_agg(q order by o) filter (where answered or not wants), '[]'::jsonb) as kept
    from open_ group by id
  having bool_or(wants and not answered) and (not bool_or(answered) or bool_or(not wants and not answered))
)
update public.proof_requests p
   set ai_ask = p.ai_ask || jsonb_build_object('list', g.kept, 'moved', case when jsonb_typeof(p.ai_ask -> 'moved') = 'array' then p.ai_ask -> 'moved' else '[]'::jsonb end || g.moved),
       ai_read = case when jsonb_typeof(p.ai_read) = 'object' then p.ai_read || jsonb_build_object('checks', case when jsonb_typeof(p.ai_read -> 'checks') = 'array' then p.ai_read -> 'checks' else '[]'::jsonb end
                 || (select jsonb_agg(jsonb_build_object('tone', 'note', 'text', 'A paper the AI would like (not asked, their list asks for what is missing): “' || (m ->> 'en') || '”')) from jsonb_array_elements(g.moved) m)) else p.ai_read end
  from go g where g.id = p.id;
