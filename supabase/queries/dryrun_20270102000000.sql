-- DRY RUN for 20270102000000_my_sent_papers.sql: what 30 people will see. Only counts and codes come back, never a name or a date.
-- Before the migration: run it as ONE statement inside a block that ends in an error, so that nothing stays:
--   do $do$ declare v jsonb; begin execute $mig$ <the migration> $mig$; <the select below> into v; raise exception 'DRYRUN %', v; end $do$;
-- After it: as it is.
-- "not_their_own" and "somebody_elses" MUST be 0: every line has the time of something of their own, and of nobody else's.
-- "marks" MUST be 0. "fields" is at most: at, days, door, files, reason, state, to, what, why.
-- On 2027-01-02, the same text as a plain select, 27 people who sent something lately: 0 to 15 lines each, not_their_own 0, somebody_elses 0, about
-- 7 ms a person at most (188 ms for all of them together with these checks, all from memory).
with people as (
  select id from (select d.user_id as id, max(d.created_at) as t from public.income_documents d group by 1 order by 2 desc limit 22) a
  union select id from (select b.user_id as id, max(b.submitted_at) as t from public.borrower_statements b where b.submitted_at is not null group by 1 order by 2 desc limit 15) b
  limit 30),
r as materialized (select p.id, app_private.sent_papers(p.id) as v from people p),
e as (select r.id, x from r, jsonb_array_elements(r.v) x),
own as (
  select user_id, created_at as at from public.income_documents union all select user_id, submitted_at from public.borrower_statements
  union all select user_id, sent_at from public.pre_screenings union all select user_id, coalesce(submitted_at, created_at) from public.proof_requests
  union all select user_id, created_at from public.evidence_card_attempts)
select jsonb_build_object(
  'people', (select count(*) from r),
  'lines_each', (select string_agg(jsonb_array_length(v)::text, ' ' order by jsonb_array_length(v)) from r),
  'not_their_own', (select count(*) from e where not exists (select 1 from own o where o.user_id = e.id and o.at = (e.x ->> 'at')::timestamptz)),
  'somebody_elses', (select count(*) from e where exists (select 1 from own o where o.user_id <> e.id and o.at = (e.x ->> 'at')::timestamptz)),
  'marks', (select count(*) from e where (e.x - 'to')::text ~* '\mbet|gambl|sample|edited|\mscore|risk|flag|decision|approved|declined|garbled'),
  'fields', (select string_agg(distinct k, ', ') from e, jsonb_object_keys(e.x) k),
  'kinds', (select jsonb_object_agg(k, n) from (select concat_ws(' ', x ->> 'door', x ->> 'what', x ->> 'state', x ->> 'reason', case when x ? 'to' then '+ button' end) as k, count(*) as n from e group by 1) z));
-- Two people next to each other (put in two ids): nothing of one in the other.
-- select app_private.sent_papers('<id 1>'), app_private.sent_papers('<id 2>');
