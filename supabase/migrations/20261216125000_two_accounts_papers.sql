-- Two accounts in one send (docAccounts.ts, 2026-12-16): the reader keeps the account with the pay as the document itself
-- and the others in extracted.accounts. The papers rules read only the document's own dates and rows, so a long GCash
-- history sent next to a short bank statement would not count, and a lending app in it would not be seen.
-- Every rule below now looks at all the accounts. A document with one account (all the old ones) gives the same answer.

-- The dates of each account in one read: the document's own, then the others.
create or replace function app_private.paper_periods(p_extracted jsonb)
returns table (day_from date, day_to date)
language sql
stable
set search_path = ''
as $$
  select app_private.evidence_try_date(x.a ->> 'period_start'), app_private.evidence_try_date(x.a ->> 'period_end')
  from (
    select p_extracted as a
    union all
    select e from jsonb_array_elements(case when jsonb_typeof(p_extracted -> 'accounts') = 'array' then p_extracted -> 'accounts' else '[]'::jsonb end) e
    where jsonb_typeof(e) = 'object') x;
$$;
revoke all on function app_private.paper_periods(jsonb) from public, anon, authenticated;

-- Every account's rows in one list.
create or replace function app_private.paper_rows(p_extracted jsonb)
returns setof jsonb
language sql
stable
set search_path = ''
as $$
  select t
  from (
    select p_extracted as a
    union all
    select e from jsonb_array_elements(case when jsonb_typeof(p_extracted -> 'accounts') = 'array' then p_extracted -> 'accounts' else '[]'::jsonb end) e
    where jsonb_typeof(e) = 'object') x
  cross join lateral jsonb_array_elements(case when jsonb_typeof(x.a -> 'transactions') = 'array' then x.a -> 'transactions' else '[]'::jsonb end) t;
$$;
revoke all on function app_private.paper_rows(jsonb) from public, anon, authenticated;

-- As 20261215230000, for the account that shows the most. No start date read = no days (max() skips it).
create or replace function app_private.paper_span_days(p_extracted jsonb, p_sent timestamptz)
returns integer
language sql
stable
set search_path = ''
as $$
  select max(coalesce(p.day_to, p_sent::date) - p.day_from + 1)::int from app_private.paper_periods(p_extracted) p;
$$;

create or replace function app_private.paper_days_in_window(p_extracted jsonb, p_sent timestamptz)
returns integer
language sql
stable
set search_path = ''
as $$
  select max(greatest(0, least(coalesce(p.day_to, p_sent::date), current_date) - greatest(p.day_from, current_date - 89) + 1))::int
  from app_private.paper_periods(p_extracted) p
  where p.day_from is not null;
$$;

-- The four rules that read the document's own dates or rows themselves, patched in place so nothing newer in them is
-- overwritten. A piece that is not found stops the whole migration.
do $do$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      (1, 'app_private.lending_apps_seen(uuid)',
       E'      cross join lateral jsonb_array_elements(case when jsonb_typeof(d.extracted->''transactions'') = ''array''\n'
       || E'                                                   then d.extracted->''transactions'' else ''[]''::jsonb end) e\n',
       E'      cross join lateral app_private.paper_rows(d.extracted) e\n'),
      (2, 'app_private.raise_proof_parts(uuid)',
       E'    select (coalesce(app_private.evidence_try_date(d.extracted ->> ''period_end''), d.created_at::date)\n'
       || E'             - app_private.evidence_try_date(d.extracted ->> ''period_start'') + 1)::numeric as days\n',
       E'    select app_private.paper_span_days(d.extracted, d.created_at)::numeric as days\n'),
      (3, 'app_private.paper_states(uuid, text)',
       E'                and not app_private.pay_history_covers(app_private.evidence_try_date(d.extracted->>''period_start''),\n'
       || E'                      app_private.evidence_try_date(d.extracted->>''period_end''), (x->>''from'')::date, (d.created_at at time zone ''Asia/Manila'')::date) then\n',
       E'                and not exists (select 1 from app_private.paper_periods(d.extracted) p\n'
       || E'                                where app_private.pay_history_covers(p.day_from, p.day_to, (x->>''from'')::date, (d.created_at at time zone ''Asia/Manila'')::date)) then\n'),
      (4, 'public.evidence_dashboard_cards()',
       E'           coalesce(app_private.evidence_try_date(d.extracted ->> ''period_end''), d.created_at::date)\n'
       || E'             - app_private.evidence_try_date(d.extracted ->> ''period_start'') + 1 as days,\n',
       E'           app_private.paper_span_days(d.extracted, d.created_at) as days,\n')
    ) t(n, fn, old, new) order by n
  loop
    select pg_get_functiondef(r.fn::regprocedure) into v_def;
    if position(r.new in v_def) > 0 then continue; end if;
    if length(v_def) - length(replace(v_def, r.old, '')) <> length(r.old) then
      raise exception 'two_accounts_papers: piece % of % not found once', r.n, r.fn;
    end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end;
$do$;
