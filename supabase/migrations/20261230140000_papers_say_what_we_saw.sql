-- The borrower's fix cards know what we saw, and one month of history adds up over several files.
--
-- 1. "saw" on a paper row that is not enough: a small object with FIXED values only (src/lib/papersStep.ts PaperSaw): dates, a
--    bank from a list, a few set words, small numbers. The reader's own words are only looked at, never passed on. No names, no
--    amounts. What we are not sure of has no key, and the card then says only what it said before.
-- 2. One month of history was only accepted from ONE file, so "send the rest" went round in circles: 14 days, then the other
--    16, was twice "not enough". Now files of the same account add up, with the list the two months already use.
--    The same account = the same app or bank, the same money, and no two different account numbers. A bank page with no
--    bank name on it never adds up with another file. Two months count as before.
--
-- Nothing here sends a message or changes a row that is there. Safe to run again.
--
-- ROLLBACK: paper_states and still_needed from 20261230080000, history_days_list from 20261223221000 (drop the one with two
-- arguments first), papers_history_ok and my_papers_for without the parts marked 20261230140000, then drop history_files,
-- history_accounts, history_month_ok, history_month_seen, paper_accounts, history_account, bank_id, paper_saw, read_kind, read_why.

-- ── 1 ── whose history a file is ───────────────────────────────────────────────────────────────────────────────────
-- The bank by the names it goes by, for the ones we have a guide for (SAW_APPS in papersStep.ts). Null = another one, none, or two.
create or replace function app_private.bank_id(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when count(*) = 1 then min(b.id) end
    from (values ('bpi', '\mbpi\M|\mbank of (the )?philippine islands\M'), ('bdo', '\mbdo\M|\mbanco de oro\M'), ('unionbank', '\munion ?bank\M'),
                 ('landbank', '\mland ?bank\M'), ('gotyme', '\mgo ?tyme\M'), ('cimb', '\mcimb\M'), ('maribank', '\mmari ?bank\M|\msea ?bank\M'),
                 ('metrobank', '\mmetro ?bank\M|\mmetropolitan bank\M'), ('securitybank', '\msecurity ?bank\M')) b(id, names)
   where lower(coalesce(p_name, '')) ~ b.names;
$$;

-- One account of a read: the app or the bank, and the money. Null = we can't tell, so it never adds up with another file.
-- "institution_guess" is the bank a page looks like (incomeDocs.ts): only to keep two banks apart, never said to anyone.
create or replace function app_private.history_account(p_type text, p_read jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when a.name is not null then a.name || ' ' || upper(coalesce(nullif(btrim(p_read ->> 'currency'), ''), 'PHP')) end
    from (select case p_type
             when 'gcash_history' then 'gcash'
             when 'maya_history' then 'maya'
             when 'bank_statement' then coalesce(app_private.bank_id(n.bank), 'bank ' || case when length(n.plain) >= 3 and n.plain not in ('none', 'unknown', 'null', 'notprinted', 'notstated', 'bank', 'other') then n.plain end) end as name
            from (select b.bank, regexp_replace(lower(b.bank), '[^a-z0-9]', '', 'g') as plain
                    from (select coalesce(nullif(btrim(p_read ->> 'institution'), ''), p_read ->> 'institution_guess') as bank) b) n) a;
$$;

-- paper_shown, with whose account each part is (the main one, then "accounts": docAccounts.ts) and the last 4 of its number.
create or replace function app_private.paper_accounts(p_extracted jsonb, p_type text)
returns table (day_from date, day_to date, unseen jsonb, account text, last4 text)
language sql
stable
set search_path = ''
as $$
  select app_private.evidence_try_date(x.a ->> 'period_start'), app_private.evidence_try_date(x.a ->> 'period_end'), x.a -> 'unseen',
         app_private.history_account(coalesce(x.type, p_type), x.a),
         (select right(regexp_replace(f ->> 'value', '\D', '', 'g'), 4)
            from jsonb_array_elements(case when jsonb_typeof(x.a -> 'fields') = 'array' then x.a -> 'fields' else '[]'::jsonb end) f
           where jsonb_typeof(f) = 'object' and f ->> 'key' = 'account_last4' and length(regexp_replace(coalesce(f ->> 'value', ''), '\D', '', 'g')) >= 4 limit 1)
    from (select p_extracted as a, null::text as type
          union all
          select e, e ->> 'doc_type' from jsonb_array_elements(case when jsonb_typeof(p_extracted -> 'accounts') = 'array' then p_extracted -> 'accounts' else '[]'::jsonb end) e
           where jsonb_typeof(e) = 'object') x;
$$;

-- Every file of theirs that counts as a history: the first part of history_days_list (20261223221000) as it was, with the
-- account, its last 4 and which send it is. A paper the own-name check found in another name is kept apart from their own.
create or replace function app_private.history_files(p_user uuid)
returns table (kind text, day_from date, day_to date, unseen jsonb, sent date, account text, last4 text, src uuid)
language sql
stable
security definer
set search_path = ''
as $$
  with k as (select greatest(now() - interval '90 days', app_private.bet_fresh_since(p_user)) as since)
    select d.doc_type, s.day_from, s.day_to, s.unseen, (d.created_at at time zone 'Asia/Manila')::date,
           s.account || case when exists (select 1 from jsonb_array_elements(case when jsonb_typeof(d.flags) = 'array' then d.flags else '[]'::jsonb end) f
                                           where f ->> 'code' in ('name_mismatch', 'name_mismatch_after_id')) then ' other name' else '' end,
           s.last4, d.id
    from k, public.income_documents d cross join lateral app_private.paper_accounts(d.extracted, d.doc_type) s
    where d.user_id = p_user and d.status = 'done' and d.created_at >= k.since
      and d.doc_type in ('gcash_history', 'maya_history', 'bank_statement')
      and coalesce(d.decision, '') <> 'declined' and d.verdict is distinct from 'resend'
      and coalesce(d.extracted->>'readable', 'true') <> 'false'
      and not app_private.paper_held(d.doc_checks, d.decision, d.decided_by)
    union all
    select c.s_type, s.day_from, s.day_to, s.unseen, (c.s_created at time zone 'Asia/Manila')::date, s.account, s.last4, null
    from k, app_private.paper_link_scans(p_user) c cross join lateral app_private.paper_accounts(c.s_extracted, c.s_type) s
    where c.s_created >= k.since and c.s_type in ('gcash_history', 'maya_history', 'bank_statement')
    union all
    select case when b.source_app in ('gcash', 'maya') then b.source_app || '_history' else 'bank_statement' end,
           b.date_from, b.date_to, to_jsonb(b)->'gaps'->'need', (b.submitted_at at time zone 'Asia/Manila')::date,
           app_private.history_account(case when b.source_app in ('gcash', 'maya') then b.source_app || '_history' else 'bank_statement' end, jsonb_build_object('institution', b.source_app)), null, null
    from k, public.borrower_statements b
    where b.user_id = p_user and b.status in ('complete', 'partial') and b.submitted_at >= k.since and coalesce(b.days_covered, 0) >= 28
      and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(to_jsonb(b)->'files') = 'array' then to_jsonb(b)->'files' else '[]'::jsonb end) f
                      where jsonb_typeof(f) = 'object' and app_private.paper_file_held(f->>'path'));
$$;

-- As 20261223221000, reading the files from history_files. p_account = only the files of that account; without it, as before.
drop function if exists app_private.history_days_list(uuid);
create or replace function app_private.history_days_list(p_user uuid, p_account text default null)
returns table (kind text, until date, day date)
language sql
stable
security definer
set search_path = ''
as $$
  with k as (select app_private.bet_app(p_user) || '_history' as app),
  shown as (select f.kind, f.day_from, least(coalesce(f.day_to, f.sent), f.sent) as day_to, f.unseen, f.sent
            from app_private.history_files(p_user) f, k where f.day_from is not null and (k.app is null or f.kind = k.app)
              and (p_account is null or f.account = p_account)),
  ends as (select s.kind, case when max(s.day_to) >= date_trunc('month', max(s.sent))::date - 1 then max(s.day_to) else max(s.sent) end as day from shown s group by s.kind)
  select distinct s.kind, e.day, g.day
  from shown s join ends e on e.kind = s.kind
  cross join lateral (select t::date as day from generate_series(greatest(s.day_from, e.day - 61, current_date - 119)::timestamp, least(s.day_to, e.day)::timestamp, interval '1 day') t) g
  where not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(s.unseen) = 'array' then s.unseen else '[]'::jsonb end) u
                    where jsonb_typeof(u) = 'object'
                      and g.day between app_private.evidence_try_date(u->>'from') and app_private.evidence_try_date(u->>'to'));
$$;

-- ── 2 ── one month, over several files of one account ──────────────────────────────────────────────────────────────
-- The accounts whose files may be added up: we know whose they are, and no two of them show different account numbers.
create or replace function app_private.history_accounts(p_user uuid)
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select f.account from app_private.history_files(p_user) f
   where f.account is not null and f.day_from is not null
   group by f.account having count(distinct f.last4) <= 1;
$$;

-- One month is there: 28 of the 30 days up to the newest day shown, as many as one file needs (papers_history_ok), and like
-- there inside the last 90 days. The end of last month counts as the newest day, so all of last month is a month.
create or replace function app_private.history_month_ok(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from app_private.history_accounts(p_user) a
     cross join lateral (select count(distinct l.day) as n from app_private.history_days_list(p_user, a) l
                          where l.day > l.until - 30 and l.day >= current_date - 89 group by l.kind) d
     where d.n >= 28);
$$;

-- What we have of the last 30 days, in the account that shows the most of them:
-- {"kind", "account", "from", "to", "seen": [{"from","to"}]}. Null = no day of them seen in an account whose files add up.
create or replace function app_private.history_month_seen(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with m as (select (now() at time zone 'Asia/Manila')::date as today),
  l as materialized (select a.a as account, d.kind, d.day from m, app_private.history_accounts(p_user) a(a)
                      cross join lateral app_private.history_days_list(p_user, a.a) d where d.day between m.today - 29 and m.today),
  best as (select l.account, l.kind from l group by l.account, l.kind order by count(*) desc, max(l.day) desc, l.account limit 1),
  runs as (select min(x.day) as a, max(x.day) as z
             from (select l.day, l.day - (row_number() over (order by l.day))::int as run from l join best b on b.account = l.account and b.kind = l.kind) x group by x.run)
  select jsonb_build_object('kind', b.kind, 'account', b.account, 'from', m.today - 29, 'to', m.today,
                            'seen', (select jsonb_agg(jsonb_build_object('from', r.a, 'to', r.z) order by r.a) from runs r))
    from best b, m;
$$;

-- ── 3 ── what we saw, in fixed words ────────────────────────────────────────────────────────────────────────────────
-- What the reader says a photo is (its words start with that: incomeDocs.ts SYSTEM), sorted by set words. Only what it says
-- plainly, and only one thing: "home screen", or ONE receipt. Anything else is null.
create or replace function app_private.read_kind(p_reason text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when s.head ~ '\m(not|no|or|and|several|multiple|two|three)\M' then null
              when s.head ~ '\mhome ?screen\M' and s.head !~ '\m(moodeng|loan|lending|phone|game|receipt)\M' then 'home_screen'
              when s.head ~ '\mreceipt\M' and s.head !~ '\m(receipts|remittance|payslip|statement|history|list|screen ?shots)\M' then 'receipt' end
    from (select btrim(split_part(regexp_replace(lower(coalesce(p_reason, '')), '[,;:.(\n—–]', '|', 'g'), '|', 1)) as head) s;
$$;

-- Why a photo could not be read, when the reader names exactly one of these and does not deny it.
create or replace function app_private.read_why(p_reason text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when count(*) = 1 and not lower(coalesce(p_reason, '')) ~ '\m(not|no|isn.t|without|background)\M[^.;]*\m(blur|dark|glare|reflection|small|tiny)' then min(w.why) end
    from (values ('blur', '\m(blurry|blurred|out of focus)\M'), ('dark', '\mtoo dark\M'), ('glare', '\m(glare|reflections?)\M'),
                 ('small', '\m(text|writing|print|words|letters|numbers|photo|image|it|too) (is |are )?(too small|tiny)\M|\mtoo small to (read|be read)\M')) w(why, words)
   where lower(coalesce(p_reason, '')) ~ w.words;
$$;

-- What we saw on the send that gave a paper its fault: the send on the form (p_doc), or the one on a link sent at p_link_sent.
-- Every value below is a date, a small number, true, or a word written in this file. Any problem = null: the plain card.
create or replace function app_private.paper_saw(p_user uuid, p_paper text, p_code text, p_doc uuid, p_link_sent timestamptz default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  d record;
  e jsonb;
  v_type text;
  v_sent date;
  v_history boolean;
  v_pay boolean := p_paper = 'papers_payslips';
  v_from date;
  v_to date;
  v_n int;
  v_two boolean;
  v_slips jsonb;
  out jsonb := '{}'::jsonb;
begin
  if p_code is null or p_paper not in ('papers_history', 'papers_payslips', 'papers_pay_lands') then return null; end if;
  if p_doc is not null then
    select i.id, i.doc_type, i.extracted, i.metrics, i.flags, i.files, i.resend_reason, i.password_tries, i.created_at, i.status, i.verdict, i.decision into d
      from public.income_documents i where i.id = p_doc and i.user_id = p_user;
  elsif p_link_sent is not null then
    -- Only when the link has exactly one read for this paper: with two we can't say which one the fault is about.
    select null::uuid as id, max(s.doc_type) as doc_type, (array_agg(s.extracted))[1] as extracted, null::jsonb as metrics, null::jsonb as flags, null::jsonb as files, null::text as resend_reason,
           null::int as password_tries, max(s.created_at) as created_at, 'done' as status, null::text as verdict, null::text as decision into d
      from (select distinct on (c.id) c.id, coalesce(c.doc_type, c.extracted ->> 'doc_type') as doc_type, c.extracted, c.created_at
              from public.proof_requests p
              join public.document_scans c on c.user_id = p_user and c.origin = 'proof_request' and c.slot = p.id::text
              cross join lateral jsonb_array_elements(case when jsonb_typeof(p.files) = 'array' then p.files else '[]'::jsonb end) f
             where p.user_id = p_user and coalesce(p.submitted_at, p.created_at) = p_link_sent
               and jsonb_typeof(f) = 'object' and f ->> 'item' = any(app_private.paper_link_items(p_paper)) and f ->> 'path' = any(c.paths)) s
    having count(*) = 1;
  end if;
  if d.created_at is null then return null; end if;
  e := case when jsonb_typeof(d.extracted) = 'object' then d.extracted else '{}'::jsonb end;
  v_type := coalesce(d.doc_type, e ->> 'doc_type', '');
  v_sent := (d.created_at at time zone 'Asia/Manila')::date;
  v_history := v_type in ('gcash_history', 'maya_history', 'bank_statement');

  -- A paper we can't use gets no reason, ever: only if it is a file or a photo.
  if p_code = 'garbled_print' then
    if jsonb_typeof(d.files) = 'array' and jsonb_array_length(d.files) > 0
       and not exists (select 1 from jsonb_array_elements(d.files) f where f ->> 'mime' is distinct from 'application/pdf') then
      return jsonb_build_object('is_file', true);
    end if;
    return null;
  end if;

  if p_code = 'locked_pdf' then
    if d.password_tries between 1 and 50 then out := out || jsonb_build_object('tries', d.password_tries); end if;
    select count(*) into v_n from public.locked_pdfs l
     where l.user_id = p_user and l.bucket = 'income-docs' and l.opened_at is null and l.source_id = d.id;
    if v_n between 1 and 50 then out := out || jsonb_build_object('files', v_n); end if;
    return nullif(out, '{}'::jsonb);
  end if;

  if v_history then
    out := out || jsonb_strip_nulls(jsonb_build_object('provider', case v_type when 'gcash_history' then 'gcash' when 'maya_history' then 'maya'
                                                                          else app_private.bank_id(e ->> 'institution') end));
  end if;

  -- The days it shows. A history with several accounts in it has no single pair of days.
  if (p_code in ('short_history', 'old_history') and v_history and not v_pay) or (p_code = 'short_earnings' and app_private.is_earnings_paper(v_type)) then
    select count(*), min(s.day_from), least(max(s.day_to), v_sent) into v_n, v_from, v_to from app_private.paper_shown(e) s where s.day_from is not null and s.day_to is not null;
    if v_n = 1 and v_from <= v_to and v_from > v_sent - 1100 then out := out || jsonb_build_object('from', v_from, 'to', v_to); end if;
    -- Payments of an earlier send count too: this send's days alone would ask again for months we have.
    if p_code = 'short_earnings' and exists (select 1 from public.income_documents i
         where i.user_id = p_user and i.id is distinct from d.id and i.status = 'done' and i.created_at >= now() - interval '90 days' and app_private.is_earnings_paper(i.doc_type)
           and coalesce(i.decision, '') <> 'declined' and i.verdict is distinct from 'resend') then
      out := out - '{from,to}'::text[];
    end if;
  elsif p_code = 'old_history' and v_pay then
    -- The newest payslip on it, or the earnings.
    if v_type = 'payslip' then
      select s.f, s.t into v_from, v_to
        from (select app_private.evidence_try_date(x ->> 'period_start') as f, app_private.evidence_try_date(x ->> 'period_end') as t
                from jsonb_array_elements(case when jsonb_typeof(e -> 'slips') = 'array' and jsonb_array_length(e -> 'slips') > 0 then e -> 'slips' else jsonb_build_array(e) end) x) s
       where s.t is not null order by s.t desc limit 1;
    elsif app_private.is_earnings_paper(v_type) then
      v_from := app_private.evidence_try_date(e ->> 'period_start'); v_to := app_private.evidence_try_date(e ->> 'period_end');
    end if;
    if v_from <= v_to and v_to <= v_sent + 40 and v_from > v_sent - 1100 then out := out || jsonb_build_object('from', v_from, 'to', v_to); end if;
  end if;

  -- The payslips on it: all of them with both days printed, or none. None either when an earlier send is in the count
  -- (pay_month, payslipMonth.ts): this one's days alone would ask again for what we have.
  if p_code = 'half_month' and v_type = 'payslip' then
    with s as (select app_private.evidence_try_date(x ->> 'period_start') as f, app_private.evidence_try_date(x ->> 'period_end') as t, app_private.safe_num(x ->> 'net_pay') as net
                 from jsonb_array_elements(case when jsonb_typeof(e -> 'slips') = 'array' and jsonb_array_length(e -> 'slips') > 0 then e -> 'slips' else jsonb_build_array(e) end) x)
    select case when count(*) between 1 and 10 and bool_and(coalesce(s.f <= s.t and s.t <= v_sent + 40 and s.f > v_sent - 1100, false))
                then (select jsonb_agg(jsonb_build_object('from', u.f, 'to', u.t) order by u.f, u.t) from (select distinct s2.f, s2.t from s s2) u) end into v_slips from s;
    if v_slips is not null and coalesce(app_private.safe_num(d.metrics -> 'pay_month' ->> 'count'), 0)
         <= greatest(1, case when jsonb_typeof(e -> 'slips') = 'array' then jsonb_array_length(e -> 'slips') else 1 end) then
      out := out || jsonb_build_object('slips', v_slips);
      if exists (select 1 from jsonb_array_elements(case when jsonb_typeof(e -> 'slips') = 'array' then e -> 'slips' else '[]'::jsonb end) x
                  where app_private.safe_num(x ->> 'net_pay') is not null
                  group by x ->> 'period_start', x ->> 'period_end', app_private.safe_num(x ->> 'net_pay') having count(*) > 1) then
        out := out || jsonb_build_object('same', true);
      end if;
    end if;
  end if;

  -- What it is, when it is another paper.
  if p_code = 'wrong_paper' then
    out := out || jsonb_strip_nulls(jsonb_build_object('kind', case
      when v_type = 'payslip' and not v_pay then 'payslip'
      when v_history and v_pay then 'history'
      when v_type = 'other' then app_private.read_kind(e ->> 'unreadable_reason') end));
    -- Only what the own-name check (incomeDocs.ts nameFlags) already found.
    if exists (select 1 from jsonb_array_elements(case when jsonb_typeof(d.flags) = 'array' then d.flags else '[]'::jsonb end) f
                where f ->> 'code' in ('name_mismatch', 'name_mismatch_after_id')) then
      out := out || jsonb_build_object('other_name', true);
    end if;
  end if;

  if p_code = 'unreadable' then
    out := out || jsonb_strip_nulls(jsonb_build_object('why', case when d.resend_reason in ('scanned_pdf', 'unsupported_file') then 'file'
                                                                  else app_private.read_why(e ->> 'unreadable_reason') end));
  end if;
  -- The reader's own mark (paperCutOff.ts). It never says which side of the page is missing, nor page numbers.
  if p_code = 'cut_off' and e -> 'money_cut_off' = 'true'::jsonb then out := out || jsonb_build_object('cut', 'amounts'); end if;

  -- The missing days on the card are those of the account with the most days. Another one is not named next to them.
  if p_paper = 'papers_history' and p_code in ('short_history', 'old_history') and out ? 'provider' and (
       (app_private.history_two_months(p_user)
        and ((select l.kind from app_private.history_days_list(p_user) l group by l.kind, l.until order by count(*) desc, l.until desc, l.kind limit 1) <> v_type
             or (select count(distinct coalesce(f.account, '?')) from app_private.history_files(p_user) f where f.kind = v_type) > 1))
       or (not app_private.history_two_months(p_user)
           and regexp_replace(app_private.history_month_seen(p_user) ->> 'account', ' other name$', '') <> coalesce(app_private.history_account(v_type, e), '?'))) then
    out := out - 'provider';
  end if;

  -- Is this file counted together with the next one? Only when it is on the list the days are counted from.
  if p_paper = 'papers_history' and p_code in ('short_history', 'old_history') then
    v_two := app_private.history_two_months(p_user);
    if exists (select 1 from app_private.history_files(p_user) f
                where f.day_from is not null and (f.src = d.id or (d.id is null and f.src is null and f.day_from = v_from))
                  and (v_two or f.account in (select a from app_private.history_accounts(p_user) a))) then
      out := out || jsonb_build_object('adds_up', true);
    end if;
  elsif p_code = 'short_earnings' and d.status = 'done' and d.verdict is distinct from 'resend' and coalesce(d.decision, '') <> 'declined' then
    -- earnings_paid_days counts the payments of all their sends.
    out := out || jsonb_build_object('adds_up', true);
  end if;
  return nullif(out, '{}'::jsonb);
exception when others then
  raise warning 'paper_saw(%, %): %', p_user, p_paper, sqlstate;
  return null;
end;
$$;

revoke all on function app_private.bank_id(text), app_private.history_account(text, jsonb), app_private.paper_accounts(jsonb, text), app_private.history_files(uuid),
  app_private.history_days_list(uuid, text), app_private.history_accounts(uuid), app_private.history_month_ok(uuid), app_private.history_month_seen(uuid),
  app_private.read_kind(text), app_private.read_why(text), app_private.paper_saw(uuid, text, text, uuid, timestamptz) from public, anon, authenticated;

-- ── 4 ── the rule and the loan form's list ──────────────────────────────────────────────────────────────────────────
-- One piece into the live text of each; stops when the live text is another one.
do $piece$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      ('app_private.papers_history_ok(uuid)', $o$        and coalesce(app_private.paper_days_in_window(s.s_extracted, s.s_created), 0) >= 28);$o$,
       $n$        and coalesce(app_private.paper_days_in_window(s.s_extracted, s.s_created), 0) >= 28)
    -- 20261230140000: several files of one account together
    or app_private.history_month_ok(p_user);$n$),
      ('public.my_papers_for(text,numeric)', $o$            from jsonb_array_elements(v_out->'papers') with ordinality t(p, i)));
        end if;
      end if;$o$,
       $n$            from jsonb_array_elements(v_out->'papers') with ordinality t(p, i)));
        end if;
      else
        -- 20261230140000: the same for one month, now that its files add up too
        v_seen := app_private.history_month_seen(v_uid) - '{kind,account}'::text[];
        if v_seen is not null then
          v_out := jsonb_set(v_out, '{papers}', (
            select jsonb_agg(case when p->>'id' = 'papers_history' and p->>'state' is distinct from 'done'
                                  then p || jsonb_build_object('window', v_seen) else p end order by i)
            from jsonb_array_elements(v_out->'papers') with ordinality t(p, i)));
        end if;
      end if;$n$)
    ) t(fn, old, new)
  loop
    select pg_get_functiondef(r.fn::regprocedure) into v_def;
    if position(r.new in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, r.old, ''))) <> length(r.old) then raise exception '% does not have the expected text once', r.fn; end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end $piece$;

-- As 20261230080000, with the field "saw".
create or replace function app_private.paper_states(p_user uuid, p_reason text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  x jsonb;
  d record;
  a record;
  v_state text;
  v_code text;
  v_days int;
  v_doc uuid;
  v_landing timestamptz;
  v_link jsonb;
  v_medical boolean;
  v_sent timestamptz;
  v_cash text;
  v_file text;
  v_again timestamptz;
  v_none text;
  v_ask text;
  v_wait boolean;
  v_in record;
  v_received jsonb;
  out jsonb := '[]'::jsonb;
  v_held text[] := app_private.papers_held_only(p_user, p_reason);
begin
  for x in select * from jsonb_array_elements(app_private.papers_check(p_user, p_reason)) loop
    v_medical := x->>'kind' is not distinct from 'medical';
    v_state := 'missing'; v_code := null; v_days := null; v_doc := null; v_link := null; v_sent := null; v_cash := null; v_file := null; v_none := null; v_wait := false; v_received := null;
    v_again := app_private.paper_asked_again(p_user, x);
    -- They tapped "paid in cash" but named a bank before: one screenshot of it is asked for (cash_screenshot_ask).
    v_ask := case when x->>'id' = 'papers_pay_lands' then app_private.cash_screenshot_ask(p_user, (x->>'from')::date) end;
    if (x->>'done')::boolean then
      v_state := 'done';
    elsif x->>'id' = any(v_held) then
      v_state := 'waiting_team';
    elsif x->>'id' = 'papers_pay_lands' and v_ask is null and exists (select 1 from public.paid_in_cash_says c
                                                   where c.user_id = p_user and c.said_at > now() - interval '90 days') then
      -- They said they are paid in cash (say_paid_in_cash): a person checks it with the employer. Only this paper.
      v_state := 'waiting_team'; v_cash := 'said';
    elsif x->>'id' = 'papers_electric' and exists (select 1 from public.no_electric_bill_says n
                                                   where n.user_id = p_user and n.said_at > now() - interval '90 days' and n.said_at > v_again) then
      -- They have no electric bill and wrote how they pay for it (say_no_electric_bill): a person decides. Only this paper.
      v_state := 'waiting_team'; v_none := 'said';
    elsif x->>'id' <> 'papers_history' and exists (select 1 from public.other_proofs o
                                                   where o.user_id = p_user and o.paper = x->>'id' and o.sent_at > now() - interval '90 days' and o.sent_at > v_again) then
      -- They can't get this one and sent something else for it (say_other_proof): a person decides. Only this paper.
      v_state := 'waiting_team';
    elsif x->>'id' in ('papers_history', 'papers_payslips', 'papers_pay_lands') then
      select i.id, i.status, i.doc_type, i.verdict, i.resend_reason, i.decision, i.extracted, i.metrics, i.questions, i.answers, i.created_at, i.error, i.read_retry_at,
             greatest(i.created_at, coalesce(i.password_at, i.created_at)) as started, s.created_at as sent_at
        into d
      from public.paper_sends s join public.income_documents i on i.id = s.doc_id
      where s.user_id = p_user and s.paper = x->>'id' and s.created_at > now() - interval '14 days'
      order by s.created_at desc limit 1;
      if found and d.sent_at > v_again then
        v_doc := d.id; v_sent := d.sent_at;
        if d.verdict = 'resend' and d.resend_reason = 'password_protected' and d.decision is null then
          v_state := 'not_enough'; v_code := 'locked_pdf';
        elsif d.status in ('pending', 'processing') then
          v_state := case when d.started > now() - interval '3 minutes' then 'reading' else 'waiting_team' end;
        elsif d.status in ('failed', 'skipped') and d.verdict is distinct from 'resend' then
          v_state := 'waiting_team';
          -- In Claude's waiting line (claudeLine.ts WAITS_WORDS): it is read at the next batch. Nobody of the team has
          -- to look, and nothing is broken. Still "waiting_team" for the form, so the request can go out as before.
          v_wait := d.status = 'failed' and d.read_retry_at is not null and d.decision is null
                    and position('waits for Claude' in coalesce(d.error, '')) > 0
                    and d.created_at > now() - interval '24 hours';
        elsif d.decision = 'declined' then
          v_state := 'not_enough'; v_code := 'wrong_paper';
        elsif d.verdict = 'resend' then
          -- The read's own "send again" reason (incomeDocs.ts ResendReason) as the one thing to fix.
          v_state := 'not_enough';
          v_code := case d.resend_reason
                      when 'old_document' then 'old_history'
                      when 'short_history' then 'short_history'
                      when 'not_financial' then 'wrong_paper'
                      when 'cut_off' then 'cut_off'
                      when 'garbled_print' then 'garbled_print'
                      when 'no_income' then case when x->>'id' = 'papers_history' then 'no_money' else 'wrong_paper' end
                      else 'unreadable' end;
          if v_code = 'short_history' then v_days := app_private.paper_span_days(d.extracted, d.created_at); end if;
        elsif coalesce(d.extracted->>'readable', 'true') = 'false' then
          v_state := 'not_enough'; v_code := 'unreadable';
        elsif x->>'id' in ('papers_history', 'papers_pay_lands') and d.doc_type not in ('gcash_history', 'maya_history', 'bank_statement') then
          v_state := 'not_enough'; v_code := 'wrong_paper';
        elsif x->>'id' = 'papers_history' then
          v_days := app_private.paper_span_days(d.extracted, d.created_at);
          v_state := 'not_enough';
          v_code := case when coalesce(v_days, 0) >= 28 then 'old_history' else 'short_history' end;
          if app_private.history_two_months(p_user) then v_code := 'short_history'; v_days := app_private.history_days_together(p_user); end if;
        elsif x->>'id' = 'papers_pay_lands' then
          -- The pay landing is worked out again just after the read (kyc-cross-check): wait for it.
          select l.checked_at into v_landing from public.pay_landings l where l.user_id = p_user;
          if v_landing is null or v_landing < d.created_at then
            v_state := case when d.started > now() - interval '3 minutes' then 'reading' else 'waiting_team' end;
          elsif x->>'from' is not null
                and not exists (select 1 from app_private.paper_periods(d.extracted) p
                                where app_private.pay_history_covers(p.day_from, p.day_to, (x->>'from')::date, (d.created_at at time zone 'Asia/Manila')::date)) then
            -- (3b) it does not reach from that payday to the day it was sent: the fix line says the dates
            v_state := 'not_enough'; v_code := 'old_history';
          else
            v_state := 'not_enough'; v_code := 'wrong_paper';
          end if;
        elsif d.doc_type = 'payslip' and d.metrics->'pay_month'->>'status' = 'part' then
          v_state := 'not_enough'; v_code := 'half_month';
        elsif x->>'id' = 'papers_payslips' and d.doc_type = 'other' and d.verdict = 'needs_review' then
          v_state := 'waiting_team';   -- their own sales record, or an invoice they wrote
        elsif x->>'id' = 'papers_payslips' and x->>'label' = 'Payslips for the whole month' and app_private.is_earnings_paper(d.doc_type) then
          if (select count(*) > 0 and bool_and(f.answered) from app_private.paper_form_questions(d.questions, d.answers) f) then
            v_state := 'waiting_team';
          else
            v_state := 'not_enough'; v_code := 'short_earnings';
          end if;
        elsif d.doc_type = 'payslip' or d.doc_type in ('coe', 'salary_notice', 'contract') then
          -- Read, but the month is not worked out (or it waits on the team's look): a person decides.
          v_state := 'waiting_team';
        else
          v_state := 'not_enough'; v_code := 'wrong_paper';
        end if;
        -- A fault named more than a day ago: the paper is simply missing again.
        if v_state <> 'waiting_team' and d.sent_at <= now() - interval '1 day' then
          v_state := 'missing'; v_code := null; v_days := null; v_doc := null;
        end if;
      end if;
      -- Sent in batches: all of them read first, and a fault in an earlier one is named (history_batch).
      if x->>'id' = 'papers_history' and v_doc is not null and v_state <> 'done' then
        select b.state, b.code, b.doc into v_state, v_code, v_doc from app_private.history_batch(p_user, v_doc, v_state, v_code) b;
      end if;
      if v_state in ('missing', 'not_enough') then v_link := app_private.paper_link_state(p_user, x->>'id'); end if;
      -- (item 2 of the review) Where the pay arrives: a history sent on a team link after the landing was last worked
      -- out, or read since, waits until kyc-cross-check works it out again with it (payLanding.ts, documentScans.ts).
      if x->>'id' = 'papers_pay_lands' and v_state = 'missing' and v_link is null then
        select l.checked_at into v_landing from public.pay_landings l where l.user_id = p_user;
        if exists (select 1 from public.proof_requests p
                   cross join lateral jsonb_array_elements(case when jsonb_typeof(p.files) = 'array' then p.files else '[]'::jsonb end) f
                   where p.user_id = p_user and (p.status = 'submitted' or (p.status = 'reviewed' and p.review = 'ok'))
                     and coalesce(p.submitted_at, p.created_at) > coalesce(v_landing, '-infinity'::timestamptz)
                     and jsonb_typeof(f) = 'object' and coalesce(f->>'path', '') <> ''
                     and f->>'item' in ('cf_bank', 'wallet', 'papers_history', 'papers_pay_lands'))
           or exists (select 1 from app_private.paper_link_scans(p_user) s
                      where s.s_type in ('gcash_history', 'maya_history', 'bank_statement')
                        and s.s_created > coalesce(v_landing, '-infinity'::timestamptz)) then
          v_state := 'waiting_team';
        end if;
      end if;
    elsif x->>'id' in ('papers_bill', 'papers_electric', 'papers_gscore') then
      -- The medical loan's paper is sent as bill-med-… (src/lib/evidence/cardSend.ts): it and the utility bill never
      -- stand in for each other, not even while one is being read.
      select e.readable, e.created_at, e.failed, e.path into a from public.evidence_card_attempts e
      where e.user_id = p_user and e.card = case when x->>'id' in ('papers_bill', 'papers_electric') then 'bill' else 'gscore' end
        and e.created_at > now() - interval '14 days'
        and (x->>'id' <> 'papers_bill' or (e.path ~ '/evidence/bill-med-') = v_medical)
        -- The electric row's sends are bill-elec-…: its own, and never the bill this loan will pay.
        and (x->>'id' = 'papers_gscore' or (e.path ~ '/evidence/bill-elec-') = (x->>'id' = 'papers_electric'))
      order by e.created_at desc limit 1;
      if found and a.created_at > v_again then
        v_sent := a.created_at;
        if a.failed or a.readable is null or a.readable then
          v_file := a.path;
          v_state := case when not a.failed and a.created_at > now() - interval '3 minutes' then 'reading' else 'waiting_team' end;
        elsif a.created_at > now() - interval '1 day' then
          v_state := 'not_enough'; v_code := 'unreadable';
        end if;
      end if;
      -- An app from before this migration sends the prescription as a plain bill-…, read with the utility words: a
      -- person looks at it. Without this the medical paper would be missing for ever on an old app.
      if v_medical and v_state = 'missing' then
        select e.readable, e.created_at, e.failed into a from public.evidence_card_attempts e
        where e.user_id = p_user and e.card = 'bill' and e.path !~ '/evidence/bill-(med|elec)-' and e.created_at > now() - interval '1 day'
        order by e.created_at desc limit 1;
        if found and a.created_at > v_again then
          v_state := case when not a.failed and a.readable is null and a.created_at > now() - interval '3 minutes' then 'reading' else 'waiting_team' end;
        end if;
      end if;
      if v_state in ('missing', 'not_enough') then
        v_link := app_private.paper_link_state(p_user, x->>'id', v_medical);
      end if;
    end if;
    -- Sent on a link nobody has reviewed yet (a file, not typed text): never "missing" again. Next to a faulty send on
    -- the form, the newer of the two counts.
    if v_state = 'not_enough' and (v_link->>'sent')::timestamptz <= v_sent then v_link := null; end if;
    if v_link is not null then
      v_doc := null;
      v_state := v_link->>'state'; v_code := v_link->>'code'; v_days := (v_link->>'days')::int;
    end if;
    -- What they sent before the tap is not the answer to it: the row says which screenshot, not what was wrong before.
    if v_ask is not null and v_state = 'not_enough' and v_code in ('wrong_paper', 'old_history', 'short_history', 'no_money') then
      v_state := 'missing'; v_code := null; v_days := null; v_doc := null;
    end if;
    -- 20261230080000: a file of this paper came in by any door and is not read yet: not "missing". The same as a send on
    -- this form: "reading" for 3 minutes, then "waiting_team", so the request can go out. Sent before we last asked again,
    -- or before they tapped "paid in cash" when we ask for one screenshot = not it.
    -- A file that can be any paper changes nothing here: the row stays "missing" and only says the file is there.
    if v_state = 'missing' and x->>'id' in ('papers_history', 'papers_payslips', 'papers_pay_lands') then
      select r.at, r.door, r.ref, r.files, r.paper, r.why into v_in from app_private.papers_received(p_user) r
      where r.at > v_again
        and (v_ask is null or r.at > (select max(c.said_at) from public.paid_in_cash_says c where c.user_id = p_user))
        and (r.paper is null or r.paper = x->>'id' or (x->>'id' = 'papers_pay_lands' and r.paper = 'papers_history'))
      order by (r.paper is not null) desc, r.at desc limit 1;
      if found and v_in.paper is not null then
        v_state := case when v_in.at > now() - interval '3 minutes' then 'reading' else 'waiting_team' end;
        v_wait := v_in.why in ('unread', 'waits_retry');   -- our read failed for good = a person's turn
      end if;
      if found then
        -- "ref": the read of this very file must not take it for another one (fileAsks.ts)
        v_received := jsonb_strip_nulls(jsonb_build_object('at', v_in.at, 'door', v_in.door, 'files', v_in.files, 'ref', v_in.ref,
                                                           'unsure', case when v_in.paper is null then true end));
      end if;
    end if;
    out := out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'id', x->>'id', 'label', x->>'label', 'kind', x->>'kind',
      -- The form has no "I don't have this" (that is the /proof link's button): its own words for this one.
      'hint', case when v_ask is not null then v_ask
                   when x->>'id' = 'papers_pay_lands' and x->>'account' is not null then x->>'hint'
                   when x->>'id' = 'papers_pay_lands' and x->>'from' is not null
                   then 'The history of the account your pay goes into, from ' || to_char((x->>'from')::date, 'FMDD Mon') || ' to today'
                   when x->>'id' = 'papers_pay_lands' then 'The history of the account your pay goes into, showing your last payday'
                   else x->>'hint' end,
      -- what the same paper says on a proof link, where there is an "I don't have this" button (papers_items)
      'link_hint', case when x->>'id' = 'papers_pay_lands' then x->>'hint' end,
      'done', v_state = 'done',
      'state', v_state, 'code', v_code, 'days', v_days, 'doc', v_doc,
      -- 'claude' = sent and in Claude's waiting line: our software's turn, not a person's
      'wait', case when v_wait and v_state = 'waiting_team' and v_link is null then 'claude' end,
      -- 20261230140000: what we saw on it, in fixed words (paper_saw), for the fix card
      'saw', case when v_state = 'not_enough' then app_private.paper_saw(p_user, x->>'id', v_code, v_doc, (v_link->>'sent')::timestamptz) end,
      -- the unread file that is this paper, or may be it (papers_received)
      'received', v_received,
      'file', case when v_state = 'waiting_team' and v_link is null then v_file end,
      -- (3b) the payday asked from: the form's fix line says "Send it from 30 Nov to today"
      'from', x->>'from',
      -- "letter": done by a certificate or contract, no payslip (papers_check)
      'by', case when v_state = 'done' then x->>'by' end,
      'cash', case when v_ask is not null then null when x->>'id' = 'papers_pay_lands' and v_state in ('missing', 'not_enough') then 'offer' else v_cash end,
      -- "I don't have one" on the electric bill row (say_no_electric_bill)
      'none', case when x->>'id' = 'papers_electric' and v_state in ('missing', 'not_enough') then 'offer' else v_none end)));
  end loop;
  return out;
end;
$function$;
revoke all on function app_private.paper_states(uuid, text) from public, anon, authenticated;

-- As 20261230080000, with "saw", and the missing days of a one-month history.
create or replace function app_private.still_needed(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_reason text;
  v_rows jsonb := '[]'::jsonb;
  x jsonb;
  v_done boolean;
  v_have jsonb;
  v_missing jsonb;
  v_account text;
  v_month jsonb;
  v_n int;
  v_last timestamptz;
  v_papers jsonb := '[]'::jsonb;
  v_asks jsonb;
  v_all int;
  v_open int;
begin
  if app_private.papers_rule_on() and not app_private.papers_pass(p_user)
     and exists (select 1 from public.users u where u.id = p_user and u.market is distinct from 'ID') then
    -- The same reason as person_papers: the request, else the one they are writing, else the interview.
    v_reason := coalesce(
      (select l.reason from public.loans l
        where l.borrower_user_id = p_user and l.loan_status::text = 'Requested' and l.funded_at is null and not coalesce(l.is_test, false)
          and l.created_at > now() - interval '7 days' order by l.created_at desc limit 1),
      (select d.reason from public.loan_request_drafts d
        where d.user_id = p_user and d.sent_at is null
          and not exists (select 1 from public.loans n where n.borrower_user_id = p_user and n.created_at >= d.updated_at)
        order by d.updated_at desc limit 1),
      (select app_private.prescreen_reason(coalesce(p.intake, p.draft_intake)) from public.pre_screenings p
        where p.user_id = p_user and p.sent_at is not null order by p.sent_at desc limit 1), '');
    -- The rule's own list WITH what they did on the loan form: said "I have no electric bill" or "paid in cash", sent
    -- another proof, or sent the paper there and it waits for a person ("waiting_team"). papers_check alone calls
    -- all of those not done, the same as a paper never sent.
    v_rows := coalesce(app_private.paper_states(p_user, v_reason), '[]'::jsonb);
  end if;

  for x in select t.p from jsonb_array_elements(v_rows) with ordinality t(p, o) order by t.o loop
    v_done := coalesce((x ->> 'done')::boolean, false);
    v_have := '[]'::jsonb;
    v_missing := '[]'::jsonb;
    v_account := null;
    if x ->> 'id' = 'papers_history' then
      v_have := coalesce(app_private.history_two_months_seen(p_user) -> 'seen', '[]'::jsonb);
      -- The same pick as history_two_months_seen: the account with the most days.
      select case b.kind when 'gcash_history' then 'gcash' when 'maya_history' then 'maya' else 'bank' end into v_account
        from (select l.kind from app_private.history_days_list(p_user) l
               group by l.kind, l.until order by count(*) desc, l.until desc, l.kind limit 1) b;
      -- Two months: the rule gives its first day ("from"). One month gives none.
      if not v_done and x ->> 'from' is not null then
        select coalesce(jsonb_agg(jsonb_build_object('from', r.a, 'to', r.z) order by r.a), '[]'::jsonb) into v_missing
          from (select min(m.day) as a, max(m.day) as z
                  from (select g.day, g.day - (row_number() over (order by g.day))::int as run
                          from (select t::date as day from generate_series((x ->> 'from')::date::timestamp, v_today::timestamp, interval '1 day') t) g
                         where not exists (select 1 from jsonb_array_elements(v_have) h
                                            where g.day between (h ->> 'from')::date and (h ->> 'to')::date)) m
                 group by m.run) r
         where not (r.z >= v_today and r.z - r.a < 2);
      -- 20261230140000: one month adds up over files too, so its missing days have names as well: in the one account whose
      -- files are added up, of the last 30 days.
      elsif not v_done then
        v_month := app_private.history_month_seen(p_user);
        if v_month is not null then
          v_have := v_month -> 'seen';
          v_account := case v_month ->> 'kind' when 'gcash_history' then 'gcash' when 'maya_history' then 'maya' else 'bank' end;
          select coalesce(jsonb_agg(jsonb_build_object('from', r.a, 'to', r.z) order by r.a), '[]'::jsonb) into v_missing
            from (select min(m.day) as a, max(m.day) as z
                    from (select g.day, g.day - (row_number() over (order by g.day))::int as run
                            from (select t::date as day from generate_series((v_month ->> 'from')::date::timestamp, v_today::timestamp, interval '1 day') t) g
                           where not exists (select 1 from jsonb_array_elements(v_have) h
                                              where g.day between (h ->> 'from')::date and (h ->> 'to')::date)) m
                   group by m.run) r
           where not (r.z >= v_today and r.z - r.a < 2);
        end if;
      end if;
    end if;
    select count(distinct (a.ref, a.at)), max(a.at) into v_n, v_last from app_private.paper_asks(p_user) a
     where a.paper = case when x ->> 'id' = 'papers_bill' and x ->> 'kind' = 'medical' then 'papers_bill_medical' else x ->> 'id' end;
    v_papers := v_papers || jsonb_build_array(jsonb_build_object(
      'id', x ->> 'id', 'label', x ->> 'label', 'done', v_done,
      'state', case when not v_done then x ->> 'state' end, 'kind', x ->> 'kind',
      'account', v_account, 'have', v_have, 'missing', v_missing, 'asked', v_n, 'last_asked_at', v_last)
      -- 20261230080000: whose turn it is, the one thing to fix, and the unread file. Only when the form's row has them.
      || jsonb_strip_nulls(jsonb_build_object('wait', x -> 'wait', 'code', x -> 'code', 'received', x -> 'received', 'saw', x -> 'saw')));
  end loop;

  select count(distinct (a.ref, a.at)) into v_all from app_private.paper_asks(p_user) a;
  select coalesce(jsonb_agg(jsonb_build_object('at', a.at, 'by', a.by, 'paper', a.paper, 'words', left(coalesce(a.words, ''), 200), 'ref', a.ref) order by a.at desc), '[]'::jsonb)
    into v_asks from (select * from app_private.paper_asks(p_user) s order by s.at desc limit 20) a;
  -- A link they can still use or have sent, and nobody has decided it: not looked at, looked at by the app only, or
  -- asked again (by the app or by a person).
  select count(*) into v_open from public.proof_requests q
   where q.user_id = p_user and (q.reviewed_by is null or q.reviewed_by like 'Papers %' or q.review = 'ask_again')
     and (q.status = 'submitted' or (q.status = 'open' and q.declined_at is null and q.expires_at > now()));

  return jsonb_build_object('papers', v_papers, 'asks', v_asks, 'asked_24h', v_all, 'open_links', v_open);
end;
$$;
revoke all on function app_private.still_needed(uuid) from public, anon, authenticated;
