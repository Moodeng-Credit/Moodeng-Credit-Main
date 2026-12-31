-- Four faults the made-up test papers found in the money history row (2026-12-31).
--
-- THIS NARROWS 20261231050000, a loosening of the same day: see 2.
--
-- 1) TWO ACCOUNTS IN ONE SEND ARE NEVER ONE MONTH. Two half months of two accounts of one bank passed as a month: the accounts were told
--    apart by the bank's name alone. Now each account of such a read has its own key: its last 4 digits, else its place in the read and its
--    first day. The number of an account is the one printed on its own pages. A later file that prints one of those numbers goes with that
--    account; one that prints none stays apart. A single list with two numbers on it keeps both as its key, so it only adds up with the
--    same pair; alone it counts as before (it may be the account and its card). Two months are counted per app, not per account: there only
--    the account with the most days counts, of the ones we can tell apart.
--    paper_saw: "accounts": 2 and "account_days": [{"last4", "from", "to", "days"}], and no "adds_up": the card asks for one of them.
-- 2) A LIST THAT STARTS IN THE MIDDLE. A month may end up to 14 quiet days ago, or with last month. But when the reader saw that the top of
--    the list is NOT in the photos (list_top = not_shown), later days exist: then the month ends on the day we ask, and the newest days are
--    the missing ones. Only when that file holds the newest day we have. "shown" and no answer stay as they were. One file with 28 days
--    in it still counts alone, as before.
-- 3) PAGES MISSING. The days taken off the end of a statement (tailCut, photoGaps.ts) are not days it shows: paper_saw "to" is the last day
--    we have, with "cut": "pages".
-- 4) ONLY THE SUMMARY PAGE. Printed days and no rows at all is a page without its list, not an account without money: paper_saw
--    "why": "no_rows". The code stays no_money. When the opening and closing balance are the same, nothing moved: that is no_money.
--
-- Nothing is sent. Safe to run again. ROLLBACK: paper_accounts from 20261230140000 and history_files from there with paper_link_scans_days
-- (drop both first: they return more now), the pieces of history_days_list_on, history_month_seen and paper_saw back, drop history_ends.

-- ── 1 ── whose days they are
do $drop$
begin
  if position('list_top' in pg_get_function_result('app_private.paper_accounts(jsonb,text)'::regprocedure)) = 0 then
    drop function app_private.paper_accounts(jsonb, text);
  end if;
end $drop$;

-- As 20261230140000. part = its place in the read, only when another account of the read has the same name.
create or replace function app_private.paper_accounts(p_extracted jsonb, p_type text)
returns table (day_from date, day_to date, unseen jsonb, account text, last4 text, part integer, list_top text)
language sql
stable
set search_path = ''
as $$
  with x as (
    select 1 as n, p_extracted as a, app_private.history_account(p_type, p_extracted) as account
    union all
    select 1 + e.o::int, e.v, app_private.history_account(coalesce(e.v ->> 'doc_type', p_type), e.v)
      from jsonb_array_elements(case when jsonb_typeof(p_extracted -> 'accounts') = 'array' then p_extracted -> 'accounts' else '[]'::jsonb end) with ordinality e(v, o)
     where jsonb_typeof(e.v) = 'object'),
  -- every printed account number is in the main account's fields (docAccounts.ts), with the page it is on
  nums as (
    select x.n, f.o, f.v ->> 'page' as page, right(regexp_replace(f.v ->> 'value', '\D', '', 'g'), 4) as last4
      from x cross join lateral jsonb_array_elements(case when jsonb_typeof(x.a -> 'fields') = 'array' then x.a -> 'fields' else '[]'::jsonb end) with ordinality f(v, o)
     where jsonb_typeof(f.v) = 'object' and f.v ->> 'key' = 'account_last4' and length(regexp_replace(coalesce(f.v ->> 'value', ''), '\D', '', 'g')) >= 4),
  pages as (
    select distinct x.n, t ->> 'page' as page
      from x cross join lateral jsonb_array_elements(case when jsonb_typeof(x.a -> 'transactions') = 'array' then x.a -> 'transactions' else '[]'::jsonb end) t
     where x.n > 1 and jsonb_typeof(t) = 'object')
  select app_private.evidence_try_date(x.a ->> 'period_start'), app_private.evidence_try_date(x.a ->> 'period_end'), x.a -> 'unseen', x.account,
         case when (select count(*) from x) = 1 then (select string_agg(distinct m.last4, '+' order by m.last4) from nums m)
              when x.n = 1 then (select m.last4 from nums m where m.n = 1 and not exists (select 1 from pages p where p.page = m.page) order by m.o limit 1)
              else (select m.last4 from nums m where m.n = x.n or (m.n = 1 and exists (select 1 from pages p where p.n = x.n and p.page = m.page)) order by m.n desc, m.o limit 1) end,
         case when (select count(*) from x o where o.account = x.account) > 1 then x.n end,
         -- one answer for all photos: with two accounts we can't say whose list it is
         case when (select count(*) from x) = 1 and x.a ->> 'list_top' in ('shown', 'not_shown') then x.a ->> 'list_top' end
    from x;
$$;

-- The live history_files, with the key of each account. apart = one of several accounts with the same name that came in one read.
do $files$
declare
  r record;
  v_def text := pg_get_functiondef('app_private.history_files(uuid)'::regprocedure);
begin
  if position('list_top' in v_def) > 0 then return; end if;
  for r in
    select * from (values
      ('last4 text, src uuid)', 'last4 text, src uuid, apart boolean, list_top text)'),
      (E' as since)\n    select d.doc_type, s.day_from', E' as since),\n  a(kind, day_from, day_to, unseen, sent, account, last4, src, part, list_top) as (\n    select d.doc_type, s.day_from'),
      (E's.last4, d.id\n', E's.last4, d.id, s.part, s.list_top\n'),
      (E's.account, s.last4, null\n', E's.account, s.last4, null, s.part, s.list_top\n'),
      (E'b.source_app)), null, null\n', E'b.source_app)), null, null, null, null\n'),
      ($o$app_private.paper_file_held(f->>'path'));$o$, $n$app_private.paper_file_held(f->>'path')))
  -- 20261231150000: an account of a read with several of that name has its own key, and so has a later file with one of their numbers
  select a.kind, a.day_from, a.day_to, a.unseen, a.sent,
         case when m.num is null then a.account else regexp_replace(a.account, '( other name)?$', ' no ' || m.num || '\1') end,
         a.last4, a.src, m.num is not null and m.pair is null, a.list_top
    from a cross join lateral (select case when a.last4 like '%+%' then a.last4 end as pair) p
    cross join lateral (select p.pair, case when a.part is not null then coalesce(a.last4, 'part' || a.part || ':' || coalesce(a.day_from::text, '?'))
                                            when p.pair is not null then p.pair
                                            when a.last4 is not null and exists (select 1 from a o where o.part is not null and o.account = a.account) then a.last4 end as num) m;$n$)
    ) t(old, new)
  loop
    if (length(v_def) - length(replace(v_def, r.old, ''))) <> length(r.old) then raise exception 'history_files does not have the expected text once: %', left(r.old, 60); end if;
    v_def := replace(v_def, r.old, r.new);
  end loop;
  drop function app_private.history_files(uuid);
  execute v_def;
end $files$;

-- ── 2 ── the day the month ends on. p_newest = the newest day we have, p_open = the newest day of the files not known to start in the
-- middle of their list, p_sent = the day we ask.
create or replace function app_private.history_ends(p_newest date, p_open date, p_sent date)
returns date
language sql
immutable
set search_path = ''
as $$ select case when p_newest > coalesce(p_open, '-infinity'::date) then p_sent else app_private.history_until(p_newest, p_sent) end $$;

revoke all on function app_private.paper_accounts(jsonb, text), app_private.history_files(uuid), app_private.history_ends(date, date, date) from public, anon, authenticated;

do $piece$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      ('app_private.history_days_list_on(uuid,text,integer)', $o$  shown as (select f.kind$o$, $n$  files as materialized (select * from app_private.history_files(p_user)),
  -- 20261231150000: with no account named, only one of the accounts we can tell apart: the one with the most days
  most as (select distinct on (c.kind) c.kind, c.account
             from (select f.kind, f.account, count(distinct g.t) as days, max(f.sent) as sent
                     from files f cross join lateral generate_series(greatest(f.day_from, f.sent - 119)::timestamp, least(coalesce(f.day_to, f.sent), f.sent)::timestamp, interval '1 day') g(t)
                    where p_account is null and f.apart group by f.kind, f.account) c
            order by c.kind, c.days desc, c.sent desc, c.account),
  shown as (select f.kind$n$),
      ('app_private.history_days_list_on(uuid,text,integer)', $o$f.unseen, f.sent
            from app_private.history_files(p_user) f, k$o$, $n$f.unseen, f.sent, f.list_top
            from files f, k$n$),
      ('app_private.history_days_list_on(uuid,text,integer)', $o$(p_account is null or f.account = p_account)$o$,
       $n$case when p_account is null then not f.apart or exists (select 1 from most o where o.kind = f.kind and o.account = f.account) else f.account = p_account end$n$),
      ('app_private.history_days_list_on(uuid,text,integer)', 'app_private.history_until(max(s.day_to), a.day)',
       $n$app_private.history_ends(max(s.day_to), max(s.day_to) filter (where s.list_top is distinct from 'not_shown'), a.day)$n$),
      ('app_private.history_month_seen(uuid)', 'app_private.history_until(max(least(coalesce(f.day_to, f.sent), f.sent)), m.today)',
       $n$app_private.history_ends(max(least(coalesce(f.day_to, f.sent), f.sent)), max(least(coalesce(f.day_to, f.sent), f.sent)) filter (where f.list_top is distinct from 'not_shown'), m.today)$n$),
      ('app_private.paper_saw(uuid,text,text,uuid,timestamptz)', $o$' other name$', '') <> coalesce(app_private.history_account(v_type, e), '?')$o$,
       $n$'( no [^ ]+)?( other name)?$', '') <> coalesce(app_private.history_account(v_type, e), '?')$n$),
      ('app_private.paper_saw(uuid,text,text,uuid,timestamptz)', $o$  return nullif(out, '{}'::jsonb);
exception when others then$o$, $n$  -- 20261231150000: what the test papers found
  declare
    v_last date;
    v_each jsonb;
  begin
    if v_history and p_paper = 'papers_history' and p_code = 'short_history' then
      -- its last pages are not there: "to" is the last day we have
      select min(app_private.evidence_try_date(u ->> 'from')) - 1 into v_last
        from app_private.paper_shown(e) s cross join lateral jsonb_array_elements(case when jsonb_typeof(s.unseen) = 'array' then s.unseen else '[]'::jsonb end) u
       where s.day_from is not null and s.day_to is not null and jsonb_typeof(u) = 'object'
         and app_private.evidence_try_date(u ->> 'to') >= least(s.day_to, v_sent) and app_private.evidence_try_date(u ->> 'from') > s.day_from;
      if out ? 'to' and v_last < (out ->> 'to')::date then out := out || jsonb_build_object('to', v_last, 'cut', 'pages'); end if;
      -- several accounts of one name in this send: each with its own days
      select case when count(distinct coalesce(a.last4, a.part::text)) > 1 then jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
               'last4', case when a.last4 ~ '^[0-9]{4}$' then a.last4 end, 'from', a.day_from, 'to', least(a.day_to, v_sent),
               'days', least(a.day_to, v_sent) - a.day_from + 1 - app_private.paper_unseen_days(a.unseen, a.day_from, least(a.day_to, v_sent)))) order by a.part) end
        into v_each
        from app_private.paper_accounts(e, v_type) a where a.part is not null and a.day_from <= least(a.day_to, v_sent);
      if v_each is not null then out := out - 'adds_up' || jsonb_build_object('accounts', jsonb_array_length(v_each), 'account_days', v_each); end if;
    elsif v_history and p_code = 'no_money' and e -> 'transactions' = '[]'::jsonb and coalesce(e -> 'accounts', '[]'::jsonb) in ('[]'::jsonb, 'null'::jsonb)
          and app_private.evidence_try_date(e ->> 'period_start') <= app_private.evidence_try_date(e ->> 'period_end')
          and coalesce(app_private.safe_num(e ->> 'opening_balance') <> app_private.safe_num(e ->> 'closing_balance'), true) then
      out := out || jsonb_build_object('why', 'no_rows');
    end if;
  end;
  return nullif(out, '{}'::jsonb);
exception when others then$n$)
    ) t(fn, old, new)
  loop
    select pg_get_functiondef(r.fn::regprocedure) into v_def;
    if position(r.new in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, r.old, ''))) <> length(r.old) then raise exception '% does not have the expected text once: %', r.fn, left(r.old, 60); end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end $piece$;
