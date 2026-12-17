-- History days = the days the borrower's files really show (George, 2026-12-16).
--
-- A money history sent as photos was counted from its oldest date to its newest one. One photo from November last year
-- next to a few from this month read as "401 days on file": a month of history done, "no gambling found in a month",
-- when the person had shown about a week.
--
--   1. Sign-up reads: intake_reads.gcash.shown_days (new, supabase/functions/_shared/statementRead.ts) is the count when
--      it is there. It is borrower_statements.days_covered, which was right all along.
--   2. Papers: extracted.unseen (and accounts[].unseen) = the stretches of 7 or more days between two photos that no
--      photo shows (supabase/functions/_shared/photoGaps.ts). They are taken off the two counts every other function
--      uses. A quiet stretch inside one photo, or inside a PDF's printed dates, still counts.
--   3. Both are filled in for what is already saved. Nothing else on those rows changes, and no function that asks,
--      holds or messages anyone is touched here.

-- 1. ---------------------------------------------------------------------------------------------------------------
create or replace function app_private.evidence_read_days(p_read jsonb)
returns numeric
language plpgsql
immutable
set search_path to ''
as $function$
begin
  if jsonb_typeof(p_read -> 'shown_days') = 'number' then
    return (p_read ->> 'shown_days')::numeric;
  end if;
  return greatest(
    coalesce(case when jsonb_typeof(p_read -> 'history' -> 'span_days') = 'number' then (p_read -> 'history' ->> 'span_days')::numeric end, 0),
    coalesce(case when jsonb_typeof(p_read -> 'period_days') = 'number' then (p_read ->> 'period_days')::numeric end, 0));
exception when others then
  return 0;
end;
$function$;

-- 2. ---------------------------------------------------------------------------------------------------------------
-- The days of p_unseen that fall inside [p_from, p_to].
create or replace function app_private.paper_unseen_days(p_unseen jsonb, p_from date, p_to date)
returns integer
language sql
stable
set search_path to ''
as $function$
  select coalesce(sum(greatest(0, least(g.day_to, p_to) - greatest(g.day_from, p_from) + 1)), 0)::int
  from (
    select app_private.evidence_try_date(x ->> 'from') as day_from, app_private.evidence_try_date(x ->> 'to') as day_to
    from jsonb_array_elements(case when jsonb_typeof(p_unseen) = 'array' then p_unseen else '[]'::jsonb end) x
    where jsonb_typeof(x) = 'object') g
  where g.day_from is not null and g.day_to is not null;
$function$;
revoke all on function app_private.paper_unseen_days(jsonb, date, date) from public, anon, authenticated;

-- The dates of a paper and of each other account in it, with the stretches its photos leave out.
create or replace function app_private.paper_shown(p_extracted jsonb)
returns table(day_from date, day_to date, unseen jsonb)
language sql
stable
set search_path to ''
as $function$
  select app_private.evidence_try_date(x.a ->> 'period_start'), app_private.evidence_try_date(x.a ->> 'period_end'), x.a -> 'unseen'
  from (
    select p_extracted as a
    union all
    select e from jsonb_array_elements(case when jsonb_typeof(p_extracted -> 'accounts') = 'array' then p_extracted -> 'accounts' else '[]'::jsonb end) e
    where jsonb_typeof(e) = 'object') x;
$function$;
revoke all on function app_private.paper_shown(jsonb) from public, anon, authenticated;

create or replace function app_private.paper_span_days(p_extracted jsonb, p_sent timestamptz)
returns integer
language sql
stable
set search_path to ''
as $function$
  select max(p.last_day - p.day_from + 1 - app_private.paper_unseen_days(p.unseen, p.day_from, p.last_day))::int
  from (select s.day_from, coalesce(s.day_to, p_sent::date) as last_day, s.unseen from app_private.paper_shown(p_extracted) s) p;
$function$;

create or replace function app_private.paper_days_in_window(p_extracted jsonb, p_sent timestamptz)
returns integer
language sql
stable
set search_path to ''
as $function$
  select max(greatest(0, p.last_day - p.first_day + 1 - app_private.paper_unseen_days(p.unseen, p.first_day, p.last_day)))::int
  from (select greatest(s.day_from, current_date - 89) as first_day, least(coalesce(s.day_to, p_sent::date), current_date) as last_day, s.unseen
        from app_private.paper_shown(p_extracted) s
        where s.day_from is not null) p;
$function$;

-- 3. ---------------------------------------------------------------------------------------------------------------
-- Sign-up reads made by the statement step: the statement's own count (one statement per pre-screening).
update public.pre_screenings p
set intake_reads = jsonb_set(p.intake_reads, '{gcash,shown_days}', to_jsonb(b.days_covered))
from public.borrower_statements b
where b.pre_screening_id = p.id and b.context = 'registration' and b.days_covered is not null
  and p.intake_reads -> 'gcash' -> 'statement' = 'true'::jsonb
  and p.intake_reads -> 'gcash' -> 'shown_days' is null;

-- Papers sent as two or more photos and no PDF: photoGaps() on the rows as they were saved.
with doc as (
  select d.id, d.extracted
  from public.income_documents d
  where d.status = 'done' and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
    and d.extracted -> 'unseen' is null and d.extracted -> 'accounts' is null
    and jsonb_typeof(d.extracted -> 'transactions') = 'array' and jsonb_typeof(d.files) = 'array'
    and jsonb_array_length(d.files) >= 2
    and not exists (select 1 from jsonb_array_elements(d.files) f where coalesce(f ->> 'path', '.pdf') ilike '%.pdf')
), line as (
  select doc.id, app_private.evidence_try_date(x ->> 'date') as day, coalesce(x ->> 'page', '0') as page,
         case when jsonb_typeof(x -> 'amount') = 'number' then (x ->> 'amount')::numeric end as amount,
         case when jsonb_typeof(x -> 'balance') = 'number' then (x ->> 'balance')::numeric end as balance
  from doc cross join lateral jsonb_array_elements(doc.extracted -> 'transactions') x
), photo as (
  select id, page, min(day) as day_from, max(day) as day_to from line where day is not null group by id, page
), next_photo as (
  select id, day_from, max(day_to) over (partition by id order by day_from, day_to rows between unbounded preceding and 1 preceding) as seen_to from photo
), gap as (
  select n.id, n.seen_to, n.day_from
  from next_photo n
  where n.day_from - n.seen_to - 1 >= 7
    -- the running balance joins up: nothing is missing between the two photos
    and not exists (select 1 from line a join line b on b.id = a.id
                    where a.id = n.id and a.day = n.seen_to and b.day = n.day_from and abs(a.balance + b.amount - b.balance) <= 1)
), found as (
  select id, jsonb_agg(jsonb_build_object('from', (seen_to + 1)::text, 'to', (day_from - 1)::text) order by day_from) as unseen from gap group by id
)
update public.income_documents d
set extracted = d.extracted || jsonb_build_object('unseen', f.unseen)
from found f
where d.id = f.id;
