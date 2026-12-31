-- Two things the question card could not know (George's 2026-12-31 list, found by the card builder):
--
-- 1) "items": a question about several loans or deductions (or about one) carries them: [{"label", "amount", "want": "left" | "what"}], fixed values
--    (askMore.ts AskItem). The page then shows one box for each. question_items lets only that shape out; anything else = no items, and the
--    question is answered in words as before.
-- 2) "again": they sent this paper again instead of answering. True when the newest send has an open question that stops the request, and an
--    earlier send of the same paper in the last 14 days has one they never answered. The page says once that nothing has to be sent again.
--    A send from Documents belongs to no row, so there "the same paper" is the same kind.
--    On "ask" of a row and in my_paper_questions. get_my_income_document returns fixed columns, so there it is on each question.
--
-- Nothing is sent, no question changes. Live functions keep their text, with only the pieces below; it stops when one is not there. Safe to run again.
-- ROLLBACK: the pieces back, then drop question_items and paper_sent_again.

create or replace function app_private.question_items(q jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when count(*) between 1 and 6 and bool_and(coalesce(jsonb_typeof(i -> 'label') = 'string' and btrim(i ->> 'label') <> '' and char_length(i ->> 'label') <= 60
                                                                  and jsonb_typeof(i -> 'amount') = 'number' and i ->> 'want' in ('left', 'what'), false))
              then jsonb_build_object('items', jsonb_agg(jsonb_build_object('label', i -> 'label', 'amount', i -> 'amount', 'want', i -> 'want') order by o)) else '{}'::jsonb end
    from jsonb_array_elements(case when jsonb_typeof(q -> 'items') = 'array' then q -> 'items' else '[]'::jsonb end) with ordinality t(i, o)
$$;

-- An open question of this send that stops the request. Not the ones a row of the form asks for itself, nor one we settled in the chat.
create or replace function app_private.paper_question_waits(d public.income_documents, p_row boolean)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from jsonb_array_elements(case when jsonb_typeof(d.questions) = 'array' then d.questions else '[]'::jsonb end) q
                  where not app_private.paper_question_optional(q ->> 'id') and not (p_row and q ->> 'id' in ('p0', 'p3', 'p4'))
                    and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(d.answers) = 'array' then d.answers else '[]'::jsonb end) a where a ->> 'id' = q ->> 'id')
                    and not exists (select 1 from jsonb_array_elements(d.questions_settled) s where s ->> 'id' = q ->> 'id' and s ->> 'en' is not distinct from q ->> 'en'))
$$;

create or replace function app_private.paper_sent_again(p_doc uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select app_private.paper_question_waits(d, n.paper is not null)
           and exists (select 1 from public.income_documents e
                        left join lateral (select s.paper from public.paper_sends s where s.doc_id = e.id order by s.created_at desc limit 1) o on true
                       where e.user_id = d.user_id and e.id <> d.id and e.created_at < d.created_at and e.created_at > now() - interval '14 days'
                         and e.status = 'done' and e.verdict is distinct from 'resend'
                         and (e.decision is null or (e.decision = 'approved' and coalesce(e.decided_by, '') like 'auto%'))
                         and o.paper is not distinct from n.paper and (n.paper is not null or e.doc_type is not distinct from d.doc_type)
                         and app_private.paper_question_waits(e, n.paper is not null))
      from public.income_documents d
      left join lateral (select s.paper from public.paper_sends s where s.doc_id = d.id order by s.created_at desc limit 1) n on true
     where d.id = p_doc), false)
$$;
revoke all on function app_private.question_items(jsonb), app_private.paper_question_waits(public.income_documents, boolean), app_private.paper_sent_again(uuid) from public, anon, authenticated;

do $piece$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      ('app_private.papers_with_questions(uuid,jsonb)', $o$'kind', coalesce(f.q->>'kind', 'text'))
$o$, $n$'kind', coalesce(f.q->>'kind', 'text')) || app_private.question_items(f.q)
$n$),
      ('app_private.papers_with_questions(uuid,jsonb)', $o$jsonb_build_object('doc', d.id, 'total', v_total, 'open', v_open)$o$,
       $n$jsonb_build_object('doc', d.id, 'total', v_total, 'open', v_open)
                   || case when app_private.paper_sent_again(d.id) then '{"again": true}'::jsonb else '{}'::jsonb end$n$),
      ('app_private.my_income_doc_questions()', $o$'kind', coalesce(q->>'kind', 'text')) order by o)$o$, $n$'kind', coalesce(q->>'kind', 'text')) || app_private.question_items(q) order by o)$n$),
      ('app_private.my_income_doc_questions()', $o$                                          else a.total end)$o$,
       $n$                                          else a.total end)
         || case when app_private.paper_sent_again(a.id) then '{"again": true}'::jsonb else '{}'::jsonb end$n$),
      ('public.get_my_income_document()', $o$                    'kind', coalesce(q->>'kind', 'text')
                  ) order by ord)$o$, $n$                    'kind', coalesce(q->>'kind', 'text')
                  ) || app_private.question_items(q) || case when app_private.paper_sent_again(d.id) then '{"again": true}'::jsonb else '{}'::jsonb end order by ord)$n$)
    ) t(fn, old, new)
  loop
    select pg_get_functiondef(r.fn::regprocedure) into v_def;
    if position(r.new in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, r.old, ''))) <> length(r.old) then raise exception '% does not have the expected text once', r.fn; end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end $piece$;
