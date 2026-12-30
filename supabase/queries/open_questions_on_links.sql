-- The questions on proof links by kind, last 30 days, the newest round of each link. Reads only.
--   who         "our check" = the words of proofChecks.ts, shortened by the AI · "AI" = its own question · "last look" = the round of lastCheck.ts
--   wants       file = it asks to send something · text = to answer in words
--   paper       the row on the list it is about, if any
--   asked / answered    open_now: on a link nobody has looked at yet, sent once since and not older than 14 days, so it shows
--   holds       of those: links on which a loan request waits ("our questions about what they sent" in the last look)
with q as (
  select p.id, p.user_id, p.status, p.submitted_at, x ->> 'id' as qid,
         case when p.ai_ask ->> 'last' = 'true' then 'last look, ' else '' end || case when x ->> 'ready' = 'true' then 'our check' else 'AI' end as who, coalesce(x ->> 'kind', 'text') as wants,
         coalesce(x ->> 'paper', '-') as paper,
         exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p.ai_ask -> 'answers') = 'array' then p.ai_ask -> 'answers' else '[]'::jsonb end) a where a ->> 'id' = x ->> 'id') as answered,
         p.status = 'submitted' and p.submitted_at > now() - interval '14 days' and p.ai_ask ->> 'for' = greatest(coalesce(p.submit_count, 1), 1)::text as shows
    from public.proof_requests p join public.users u on u.id = p.user_id
   cross join lateral jsonb_array_elements(case when jsonb_typeof(p.ai_ask -> 'list') = 'array' then p.ai_ask -> 'list' else '[]'::jsonb end) x
   where p.submitted_at > now() - interval '30 days' and not coalesce(u.is_test, false)
)
select who, wants, paper, count(*) as asked, count(*) filter (where answered) as answered, count(*) filter (where shows and not answered) as open_now,
       count(distinct id) filter (where shows and not answered and exists (select 1 from public.loans l where l.borrower_user_id = q.user_id and l.loan_status::text = 'Requested' and l.funded_at is null and l.on_hold_reason = 'awaiting_proof')) as holds
  from q group by who, wants, paper order by asked desc;
