-- A locked PDF keeps its password box until the days we asked for are really there (George, 2026-12-27: "Fix the page").
--
-- Somebody was asked for "Your GCash history, Nov 27 to today", sent a locked PDF, and two minutes later one screenshot
-- of two days. The box went away and nobody asked for the number again. 20261227130000 looked at the dates of histories
-- sent some other way, and only for our own fixed asks. Two gaps were left:
--   1. a later file under the SAME question replaced the PDF whatever it showed;
--   2. an ask the team wrote by hand ("..., Nov 27 to today") was not seen as an ask for a number of days.
--
-- Now both kinds of later files are counted together. They replace the PDF only when they span the days asked for:
-- from the date the ask names (3 days of slack, never more than 27), else 27 days for the fixed one-month asks.
-- As before: a file with no readable dates, or not read yet, is for a person to look at (no box), and an ask that names
-- no days is replaced by any later file.

-- How many days of history an ask wants. Null = it names none.
create or replace function app_private.ask_history_days(p_item text, p_label text, p_sent timestamptz)
returns int language sql stable set search_path to '' as $$
  select coalesce(
    -- A day that does not exist (Feb 31) gives null: least() alone would turn it into 27.
    (select case when d.first_day is not null then greatest(0, least(27, t.today - d.first_day - 3)) end
     from (select regexp_match(p_label, '\m(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? ([0-9]{1,2}) to today', 'i') as m,
                  (p_sent at time zone 'Asia/Manila')::date as today) t
     cross join lateral (select t.m[2] || ' ' || t.m[1] || ' ' || extract(year from t.today)::int as a,
                                t.m[2] || ' ' || t.m[1] || ' ' || (extract(year from t.today)::int - 1) as b) s
     cross join lateral (select case when pg_input_is_valid(s.a, 'date') and s.a::date <= t.today then s.a::date
                                     when pg_input_is_valid(s.b, 'date') then s.b::date end as first_day) d
     where t.m is not null and p_label ~* 'histor|gcash|maya|bank|statement|account'),
    case when p_item in ('papers_history', 'wallet', 'bank', 'cf_bank') then 27 end);
$$;
revoke all on function app_private.ask_history_days(text, text, timestamptz) from public, anon, authenticated;

create or replace function app_private.link_pdf_waits(p_request uuid)
returns jsonb language sql stable security definer set search_path to '' as $$
  select case when count(*) > 0 then jsonb_build_object(
      'files', coalesce(jsonb_agg(distinct w.label) filter (where w.label is not null), '[]'::jsonb),
      'tries_left', greatest(0, 10 - min(w.tries))) end
  from (
    select l.*, app_private.ask_history_days(l.item, l.label, l.found_at) as days
    from (
      select k.tries, k.found_at, p.user_id, p.files, f.item, k.path,
             (select i->>'label' from jsonb_array_elements(p.items) i where i->>'id' = f.item limit 1) as label
      from public.proof_requests p
      join public.users u on u.id = p.user_id and coalesce(u.loan_access_status::text, '') <> 'rejected'
      join public.locked_pdfs k on k.bucket = 'proof-requests' and k.source_id = p.id and k.opened_at is null and k.found_at > now() - interval '14 days'
      left join lateral (select x->>'item' as item from jsonb_array_elements(p.files) x where x->>'path' = k.path limit 1) f on true
      where p.id = p_request and (p.status = 'submitted' or (p.status = 'open' and p.expires_at > now()))
    ) l
  ) w
  where not exists (
    select 1 from (
      select case when pg_input_is_valid(r.extracted->>'period_start', 'date') then (r.extracted->>'period_start')::date end as from_day,
             case when pg_input_is_valid(r.extracted->>'period_end', 'date') then (r.extracted->>'period_end')::date end as to_day
      from (
        -- Later files under the same question, with what our reader saw in each (null = not read).
        select (select s.extracted from public.document_scans s
                where s.user_id = w.user_id and x->>'path' = any(s.paths) order by s.created_at desc limit 1) as extracted
        from jsonb_array_elements(w.files) x
        join storage.objects o on o.bucket_id = 'proof-requests' and o.name = x->>'path'
        where x->>'item' = w.item and x->>'path' <> w.path and o.created_at > w.found_at
          and not exists (select 1 from public.locked_pdfs z where z.bucket = 'proof-requests' and z.path = x->>'path' and z.opened_at is null)
        union all
        -- The same kind of paper, sent some other way.
        select d.extracted from public.income_documents d
        where d.user_id = w.user_id and d.created_at > w.found_at and d.status = 'done' and coalesce(d.verdict, 'resend') <> 'resend'
          and case when w.label ~* 'histor|gcash|maya|bank|remittance|abroad|arrives' then d.doc_type in ('gcash_history', 'maya_history', 'bank_statement', 'remittance')
                   when w.label ~* 'payslip|your company|you earn' then d.doc_type not in ('gcash_history', 'maya_history', 'bank_statement', 'remittance')
                   else false end
      ) r
    ) d
    having count(*) > 0
       and (w.days is null
            or bool_or(d.from_day is null or d.to_day is null)
            or max(d.to_day) - min(d.from_day) >= w.days));
$$;
revoke all on function app_private.link_pdf_waits(uuid) from public, anon, authenticated;
