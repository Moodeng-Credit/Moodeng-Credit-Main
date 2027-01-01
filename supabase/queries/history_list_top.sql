-- READ ONLY. What the photos of money histories say about the newest end of the list (supabase/functions/_shared/listTop.ts), read since the
-- day in "since": put there the moment the new reader went live. Counts only, no names, no days.
-- One row per door: form = the app's own forms and Messenger, statement = the sign-up's statement step, link = a proof link, other = the rest
-- of the sign-up. A door whose function still has the older reader has everything in "absent".
--   histories          read well, and sent as photos only
--   shown / not_shown  what the reader wrote down; absent = it could not tell (a month or a filter picked, only a title bar), or the older reader
--   as_of              the screen printed the date of the list
--   stops_2_to_14      the newest row is 2 to 14 days before the day it was sent: the ones the 14 quiet days are about
--   quiet_shown        of those, the top is shown: nothing happened since
--   quiet_not_shown    of those, the list goes on above the photos: days may have been left out
--   quiet_absent       of those, not told
with since as (select timestamptz '2026-12-31 00:00+08' as at),
reads as (
  select 'form' as door, i.extracted as e, i.created_at as sent
    from public.income_documents i, since
   where i.created_at >= since.at and i.status = 'done' and i.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
     and jsonb_typeof(i.files) = 'array' and jsonb_array_length(i.files) > 0
     and not exists (select 1 from jsonb_array_elements(i.files) f where f ->> 'mime' = 'application/pdf' or f ->> 'path' ~* '\.pdf$')
  union all
  select case s.origin when 'statement' then 'statement' when 'proof_request' then 'link' else 'other' end, s.extracted, s.created_at
    from public.document_scans s, since
   where s.created_at >= since.at and s.origin <> 'income_doc' and coalesce(s.doc_type, s.extracted ->> 'doc_type') in ('gcash_history', 'maya_history', 'bank_statement')
     and coalesce(s.readable, true) and cardinality(s.paths) > 0 and not exists (select 1 from unnest(s.paths) p where p ~* '\.pdf$')
), days as (
  select r.door, r.e ->> 'list_top' as top, r.e ? 'as_of' as as_of, (r.sent at time zone 'Asia/Manila')::date - n.newest as stops
    from reads r
    left join lateral (select max(app_private.evidence_try_date(t ->> 'date')) as newest
                         from jsonb_array_elements(case when jsonb_typeof(r.e -> 'transactions') = 'array' then r.e -> 'transactions' else '[]'::jsonb end) t) n on true
   where coalesce(r.e ->> 'readable', 'true') <> 'false'
)
select coalesce(d.door, 'ALL') as door, count(*) as histories,
       count(*) filter (where d.top = 'shown') as shown, count(*) filter (where d.top = 'not_shown') as not_shown, count(*) filter (where d.top is null) as absent,
       count(*) filter (where d.as_of) as as_of,
       count(*) filter (where d.stops between 2 and 14) as stops_2_to_14,
       count(*) filter (where d.stops between 2 and 14 and d.top = 'shown') as quiet_shown,
       count(*) filter (where d.stops between 2 and 14 and d.top = 'not_shown') as quiet_not_shown,
       count(*) filter (where d.stops between 2 and 14 and d.top is null) as quiet_absent
  from days d group by rollup (d.door) order by d.door nulls last;
