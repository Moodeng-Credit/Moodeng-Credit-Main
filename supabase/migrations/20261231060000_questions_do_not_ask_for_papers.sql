-- A question on a file no longer asks for a paper the list asks for (George: "ONE list", 2026-12-29), and the two payslip questions
-- no longer hold a request up ("dont block them just give us a flag", "i dont want users getting stuck", 2026-11-20).
--
-- 1) payslip_half_words: the sentence "We have your payslip for …, we still need the one for …" is not a question (p0) any more when the
--    list has the payslips' row. The check keeps it in metrics.pay_month.ask; a link still says it. Put this in BEFORE the upload of kyc-cross-check.
-- 2) p1 (was the photo edited) and p2 (where is the payslip from) carry "optional": true on the row of the loan form. They show; the
--    request goes out without them. Since 2026-12-17 every question on a paper stopped it, these two with the AI's own. The others still do.
--    paper_asks_open counts the ones that stop it: paper_tone and stage_papers take that count, so the team sees the same.
-- 3) "as": photos or pdf, how the file was sent, on `saw` of a history that is too short or old, and on `window` of a month we hold in part.
-- 4) The AI's open questions of kind "file" of the last 14 days leave `questions` and go to `checks` (key paper_wanted), as the check does
--    from now on. Not on earnings screens: there an answer in words is the way on. Each keeps its whole old self in "was".
--
-- Nothing is sent. Live functions keep their text, with only the pieces below; it stops when one is not there. Safe to run again.
-- ROLLBACK: the pieces back the other way, then drop paper_asks_open, sent_as, history_sent_as; questions from checks[key = paper_wanted].was.

create or replace function app_private.paper_asks_open(p jsonb)
returns integer
language sql
immutable
set search_path = ''
as $$
  select count(*)::int from jsonb_array_elements(case when jsonb_typeof(p -> 'ask' -> 'open') = 'array' then p -> 'ask' -> 'open' else '[]'::jsonb end) q
   where q ->> 'optional' is distinct from 'true'
$$;

-- One PDF among the files = pdf; all of them photos = photos; anything else, or no files = null.
create or replace function app_private.sent_as(p_files jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when bool_or(k.pdf) then 'pdf' when bool_and(k.photo) then 'photos' end
    from jsonb_array_elements(case when jsonb_typeof(p_files) = 'array' then p_files else '[]'::jsonb end) f
   cross join lateral (select coalesce(f ->> 'mime' = 'application/pdf' or f ->> 'path' ~* '\.pdf$', false) as pdf,
                              coalesce(f ->> 'mime' like 'image/%' or f ->> 'path' ~* '\.(jpe?g|png|webp|hei[cf])$', false) as photo) k
$$;

-- How the newest file of this account was sent (the app, Documents, Messenger, a link). A newer one we can't look at = null.
create or replace function app_private.history_sent_as(p_user uuid, p_account text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  with sends as (
    select i.created_at as at, i.files from app_private.history_files(p_user) f join public.income_documents i on i.id = f.src where f.account = p_account
    union all
    select c.s_created, (select jsonb_agg(x) from public.proof_requests r
                          cross join lateral jsonb_array_elements(case when jsonb_typeof(r.files) = 'array' then r.files else '[]'::jsonb end) x
                         where r.user_id = p_user and r.id::text = c.s_slot and jsonb_typeof(x) = 'object' and x ->> 'path' = any(c.s_paths))
      from app_private.paper_link_scans(p_user) c cross join lateral app_private.paper_accounts(c.s_extracted, c.s_type) s
     where s.account = p_account and c.s_type in ('gcash_history', 'maya_history', 'bank_statement')
  ), newest as (select at, files from sends order by at desc limit 1)
  select app_private.sent_as(n.files) from newest n
   where not exists (select 1 from app_private.history_files(p_user) f where f.account = p_account and f.sent > (n.at at time zone 'Asia/Manila')::date)
$$;
revoke all on function app_private.paper_asks_open(jsonb), app_private.sent_as(jsonb), app_private.history_sent_as(uuid, text) from public, anon, authenticated;

do $piece$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      ('app_private.payslip_half_words(uuid)', $o$   cross join lateral (select q ->> 'en' as en
                         from jsonb_array_elements(case when jsonb_typeof(n.questions) = 'array' then n.questions else '[]'::jsonb end) q
                        where q ->> 'id' = 'p0' limit 1) w$o$,
       $n$   cross join lateral (select coalesce((select q ->> 'en'
                         from jsonb_array_elements(case when jsonb_typeof(n.questions) = 'array' then n.questions else '[]'::jsonb end) q
                        where q ->> 'id' = 'p0' limit 1), n.metrics -> 'pay_month' ->> 'ask') as en) w$n$),
      ('app_private.papers_with_questions(uuid,jsonb)', $o$'kind', coalesce(f.q->>'kind', 'text')) order by f.ord) filter$o$,
       $n$'kind', coalesce(f.q->>'kind', 'text'))
                           || case when f.q->>'id' in ('p1', 'p2') then '{"optional": true}'::jsonb else '{}'::jsonb end
                           order by f.q->>'id' in ('p1', 'p2'), f.ord) filter$n$),
      ('app_private.paper_tone(jsonb)', $o$jsonb_array_length(case when jsonb_typeof(p -> 'ask' -> 'open') = 'array' then p -> 'ask' -> 'open' else '[]'::jsonb end) > 0$o$,
       $n$app_private.paper_asks_open(p) > 0$n$),
      ('app_private.stage_papers(uuid,text,text)', $o$jsonb_array_length(case when jsonb_typeof(p -> 'ask' -> 'open') = 'array' then p -> 'ask' -> 'open' else '[]'::jsonb end) > 0$o$,
       $n$app_private.paper_asks_open(p) > 0$n$),
      ('app_private.paper_saw(uuid,text,text,uuid,timestamptz)', $o$    v_two := app_private.history_two_months(p_user);
$o$, $n$    v_two := app_private.history_two_months(p_user);
    -- photos or pdf, from whatever door
    if v_history then
      out := out || jsonb_strip_nulls(jsonb_build_object('as', case when p_doc is not null then app_private.sent_as(d.files)
        else (select app_private.sent_as(jsonb_agg(f)) from public.proof_requests p
                cross join lateral jsonb_array_elements(case when jsonb_typeof(p.files) = 'array' then p.files else '[]'::jsonb end) f
               where p.user_id = p_user and coalesce(p.submitted_at, p.created_at) = p_link_sent
                 and jsonb_typeof(f) = 'object' and f ->> 'item' = any(app_private.paper_link_items(p_paper))) end));
    end if;
$n$),
      ('public.my_papers_for(text,numeric)', $o$jsonb_build_object('app', app_private.history_app(v_uid, m.s ->> 'account'))$o$,
       $n$jsonb_build_object('app', app_private.history_app(v_uid, m.s ->> 'account'), 'as', app_private.history_sent_as(v_uid, m.s ->> 'account'))$n$)
    ) t(fn, old, new)
  loop
    select pg_get_functiondef(r.fn::regprocedure) into v_def;
    if position(r.new in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, r.old, ''))) <> length(r.old) then raise exception '% does not have the expected text once', r.fn; end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end $piece$;

-- 4) Only open ones, only on a send whose questions still show, only the AI's (q1, q2 of the first read, l_q… of a loan request). A later round
-- (r2_…) can be our own question about a debt, so it stays.
with moved as (
  select d.id, jsonb_agg(q order by o) as qs, jsonb_agg(q -> 'en' order by o) as words
    from public.income_documents d cross join lateral jsonb_array_elements(d.questions) with ordinality t(q, o)
   where jsonb_typeof(d.questions) = 'array' and d.status = 'done' and greatest(d.created_at, d.questions_asked_at) > now() - interval '14 days'
     and (d.decision is null or (d.decision = 'approved' and coalesce(d.decided_by, '') like 'auto%'))
     and not app_private.is_earnings_paper(d.doc_type)
     and q ->> 'id' ~ '^(l_)?q[0-9]+$' and q ->> 'kind' = 'file'
     and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(d.answers) = 'array' then d.answers else '[]'::jsonb end) a where a ->> 'id' = q ->> 'id')
   group by d.id
)
update public.income_documents d
   set questions = nullif((select coalesce(jsonb_agg(q order by o), '[]'::jsonb) from jsonb_array_elements(d.questions) with ordinality t(q, o) where not m.qs @> jsonb_build_array(q)), '[]'::jsonb),
       checks = (select coalesce(jsonb_agg(c order by o), '[]'::jsonb) from jsonb_array_elements(case when jsonb_typeof(d.checks) = 'array' then d.checks else '[]'::jsonb end) with ordinality t(c, o)
                  where c ->> 'key' is distinct from 'paper_wanted')
                || jsonb_build_array(jsonb_build_object('key', 'paper_wanted', 'label', 'A paper the AI would like', 'status', 'skip', 'was', m.qs, 'notes',
                     coalesce((select c -> 'notes' from jsonb_array_elements(case when jsonb_typeof(d.checks) = 'array' then d.checks else '[]'::jsonb end) c where c ->> 'key' = 'paper_wanted' limit 1), '[]'::jsonb) || m.words))
  from moved m where m.id = d.id;
