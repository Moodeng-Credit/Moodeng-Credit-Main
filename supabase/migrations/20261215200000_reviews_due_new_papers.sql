-- The saved Fund review (borrower_ai_reviews) was only written again after 7 days, so it kept repeating what it said
-- before a new paper or proof came in. Now a person is also due when a paper was read, or a proof link was read, after
-- their last review. Those go first. Same function, same callers (private.ai_review_batch_tick, loan-weekly-digest).
CREATE OR REPLACE FUNCTION public.borrower_reviews_due(p_limit integer DEFAULT 10, p_days integer DEFAULT 7)
 RETURNS TABLE(user_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select d.id
  from (
    select u.id, u.created_at, r.last_at,
      (r.last_at is not null and (
        exists (select 1 from public.income_documents i
                where i.user_id = u.id and i.status = 'done' and i.analyzed_at > r.last_at)
        or exists (select 1 from public.proof_requests p
                   where p.user_id = u.id
                     and case when p.ai_read->>'at' ~ '^\d{4}-\d{2}-\d{2}T' then (p.ai_read->>'at')::timestamptz > r.last_at end)
      )) as new_papers
    from public.users u
    left join lateral (
      select max(b.created_at) as last_at from public.borrower_ai_reviews b where b.user_id = u.id
    ) r on true
    where u.loan_access_status = 'approved'
      and coalesce(u.is_test, false) = false
      and coalesce(u.user_role, '') <> 'lender'
  ) d
  where d.new_papers
     or d.last_at is null
     or d.last_at < now() - make_interval(days => greatest(coalesce(p_days, 7), 1))
  order by d.new_papers desc, d.last_at nulls first, d.created_at
  limit least(greatest(coalesce(p_limit, 10), 1), 40);
$function$;
