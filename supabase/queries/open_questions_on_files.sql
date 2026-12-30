-- Open questions on the newest send of each person (what my_paper_questions and /documents show), by kind. Reads only.
--   open            open questions of that kind        people        how many people
--   waiting         of those people: a loan request waits      unsent   or one they never sent
--   row_*           is the paper it asks for a row on their list, by its state; "no_row" = none, "words" = it asks for no paper
--   stops_form      it is on a file sent from the loan form and has no row of its own there: the request waits for the answer
with newest as (
  select distinct on (d.user_id) d.id, d.user_id, d.doc_type, d.questions, d.answers, s.paper
    from public.income_documents d join public.users u on u.id = d.user_id
    left join lateral (select p.paper from public.paper_sends p where p.doc_id = d.id order by p.created_at desc limit 1) s on true
   where d.status = 'done' and d.verdict is distinct from 'resend' and d.created_at > now() - interval '14 days' and not coalesce(u.is_test, false)
     and (d.decision is null or (d.decision = 'approved' and coalesce(d.decided_by, '') like 'auto%'))
   order by d.user_id, d.created_at desc
), q as (
  select n.*, x.q ->> 'id' as qid, regexp_replace(x.q ->> 'id', '^d_.*$', 'd_*') as kind,
         case when x.q ->> 'id' in ('p0', 'p4') then 'papers_payslips' when x.q ->> 'id' in ('p3', 'p5') then 'papers_history'
              when x.q ->> 'id' ~ '^(l_|r[0-9]+_)?q[0-9]+$' and x.q ->> 'kind' = 'file'
                then case when x.q ->> 'en' ~* 'pay ?slip|certificate of employment|\mcoe\M|contract' then 'papers_payslips'
                          when x.q ->> 'en' ~* 'statement|history|gcash|maya|bank|salary' then 'papers_history' else 'other' end end as asks_for
    from newest n cross join lateral jsonb_array_elements(case when jsonb_typeof(n.questions) = 'array' then n.questions else '[]'::jsonb end) x(q)
   where not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(n.answers) = 'array' then n.answers else '[]'::jsonb end) a where a ->> 'id' = x.q ->> 'id')
), list as materialized (
  select u.user_id, public.still_needed_for(u.user_id) as l from (select distinct user_id from q) u
), one as (
  select q.*, case when q.asks_for is null then 'words' else coalesce(
           (select coalesce(p ->> 'state', case when p ->> 'done' = 'true' then 'done' else 'missing' end) from jsonb_array_elements(case when jsonb_typeof(l.l -> 'papers') = 'array' then l.l -> 'papers' else '[]'::jsonb end) p where p ->> 'id' = q.asks_for limit 1), 'no_row') end as row_state,
         exists (select 1 from public.loans k where k.borrower_user_id = q.user_id and k.loan_status::text = 'Requested' and k.funded_at is null and k.created_at > now() - interval '7 days') as waiting,
         exists (select 1 from public.loan_request_drafts k where k.user_id = q.user_id and k.sent_at is null and k.updated_at > now() - interval '14 days') as unsent
    from q join list l using (user_id)
)
select kind, count(*) as open, count(distinct user_id) as people, count(distinct user_id) filter (where waiting) as waiting, count(distinct user_id) filter (where unsent) as unsent,
       count(*) filter (where row_state in ('missing', 'not_enough')) as row_asks, count(*) filter (where row_state in ('done', 'waiting_team', 'reading')) as row_held,
       count(*) filter (where row_state = 'no_row') as no_row, count(*) filter (where row_state = 'words') as words,
       count(*) filter (where paper is not null and qid not in ('p0', 'p3', 'p4')) as stops_form
  from one group by kind order by open desc;
