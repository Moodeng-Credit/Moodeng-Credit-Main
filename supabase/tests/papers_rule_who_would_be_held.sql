-- READ-ONLY: who the papers rule (20261215220000) would hold, before switching papers_rule on. Writes nothing and sends
-- nothing: app_private.missing_papers only reads. Run it in the SQL editor after the migration is applied, while the
-- switch is still off. (Run payLanding's backfill first, {"pay_landing_backfill": true, "dry": false}, or "where the
-- pay arrives" is never counted: pay_landings starts empty.)
--
--   1. who is waiting right now: Philippine requests on the board or parked, not funded, last 7 days
--   2. who would be asked at their NEXT request: approved Philippine borrowers active in the last 90 days
--   3. which paper is missing how often, in both groups
-- A person already holding an open or unreviewed proof link is shown, but would not get a second one.

with waiting as (
  select l.borrower_user_id as user_id, l.id as loan_id, l.reason, l.created_at, l.on_hold_reason
  from public.loans l
  join public.users u on u.id = l.borrower_user_id
  where l.loan_status = 'Requested' and l.lender_user_id is null and l.funded_at is null
    and l.created_at > now() - interval '7 days'
    and not coalesce(l.is_test, false) and l.market is distinct from 'ID'
    and not coalesce(u.is_test, false) and u.market is distinct from 'ID'
),
active as (
  select u.id as user_id, null::uuid as loan_id, null::text as reason, null::timestamptz as created_at, null::text as on_hold_reason
  from public.users u
  where coalesce(u.loan_access_status::text, '') = 'approved' and not coalesce(u.is_test, false) and u.market is distinct from 'ID'
    and exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.created_at > now() - interval '90 days')
    and not exists (select 1 from waiting w where w.user_id = u.id)
),
people as (
  select 'waiting now' as grp, w.*, app_private.missing_papers(w.user_id, w.reason) as missing from waiting w
  union all
  select 'next request', a.*, app_private.missing_papers(a.user_id, a.reason) from active a
),
marked as (
  select p.*,
         exists (select 1 from public.proof_requests r where r.user_id = p.user_id
                 and (r.status = 'submitted' or (r.status = 'open' and r.expires_at > now()))) as has_open_link,
         app_private.papers_pass(p.user_id) as has_pass
  from people p
)
-- 1 + 2: one line per person (comment this out and use the summary below for counts only)
select m.grp, u.username, m.created_at as requested_at, m.on_hold_reason,
       (select string_agg(x->>'label', ' · ') from jsonb_array_elements(m.missing) x) as missing,
       m.has_open_link, m.has_pass
from marked m join public.users u on u.id = m.user_id
where jsonb_array_length(m.missing) > 0
order by m.grp, m.created_at desc nulls last;

-- 3: counts (run on its own, same CTEs):
-- select grp,
--        count(*) as people,
--        count(*) filter (where jsonb_array_length(missing) > 0 and not has_open_link and not has_pass) as would_be_asked,
--        count(*) filter (where missing @> '[{"id": "papers_history"}]') as history,
--        count(*) filter (where missing @> '[{"id": "papers_payslips"}]') as payslips,
--        count(*) filter (where missing @> '[{"id": "papers_bill"}]') as bill,
--        count(*) filter (where missing @> '[{"id": "papers_gscore"}]') as gscore,
--        count(*) filter (where missing @> '[{"id": "papers_pay_lands"}]') as pay_lands
-- from marked group by grp;
