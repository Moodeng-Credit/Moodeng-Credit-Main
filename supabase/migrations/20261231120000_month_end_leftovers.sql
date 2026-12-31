-- THE STATEMENT STEP OF THE SIGN-UP KEEPS THE OWNER'S RULE OF 2026-12-23: one PDF of all of last month is a full month, screenshots must
-- still show the last 30 days (a bank may have no newer PDF yet, but an app always shows this week). So the step does not take
-- history_until as it is: that one ends the month on any day from the end of last month on, also for screenshots, and so screenshots of
-- November would be enough all through December. The step takes only its other half: nothing newer than a day at most 14 days ago
-- (history_quiet_until), for screenshots and PDFs alike. The whole last month stays for a PDF only, where it was (monthShown, statement_submit).
--
-- Three leftovers of "one rule for the day a month of history ends on" (history_until, 20261231050000), 2026-12-31.
--
-- 1) DAYS WE ASKED FOR STAY GOOD FOR 3 DAYS. The month ends on the newest day shown while that is at most 14 days old, or the end of last
--    month. So the day we ask for moves: a list that stops 14 days ago is asked for older days today and for newer ones tomorrow, and
--    who sent today's days tomorrow was not done. The rule now also takes the month as it ended on each of the 3 days before
--    their last send, worked out from the files we had on that day. That is the month every card and message of that day asked for: nothing
--    has to be stored. It is one more way to be done, next to the rule as it was: nobody loses a day.
--    It is NOT for the first send (there was no ask yet), and what we ask for keeps following the day we ask on: an ask that itself
--    looked back 3 days would have to be good for 3 more.
--    history_ask_good_days: the 3. history_days_list_on: the list as it ended that many days before the last send; history_days_list
--    is that with 0. history_month_ok (one month) and papers_history_ok (two months) go through 0 to 3.
-- 2) THE STATEMENT STEP takes the 14 days. statement_submit asked for the last week, or a PDF of the whole last month. Now also: 28 days up
--    to a newest day at most 14 days before today, or before one of the 3 days we may have asked on. history_quiet_until is that half,
--    taken out of history_until, which now asks it: the 14 is written once and history_until answers the same for every day. The
--    days are counted by the reader (statementCoverage.ts quietUntil, compared with this function by month_end_leftovers.sh).
-- 3) paper_saw: "quiet_since". A list that ends more than 75 days ago is sent back with "send the last 30 days", and an account with
--    nothing newer can never do that. One read does not tell an old file from a quiet account. A second list that stops on the same
--    day, sent after we asked for a newer one and not the same file, most likely does. Only then the row says so, and the card asks for
--    the account they use now.
--
-- Nothing is sent. Safe to run again. ROLLBACK: history_until and history_days_list from 20261231050000, history_month_ok from 20261230140000, the pieces of
-- papers_history_ok, statement_submit and paper_saw back, then drop history_days_list_on, history_quiet_until and history_ask_good_days.

create or replace function app_private.history_ask_good_days()
returns integer
language sql
immutable
set search_path = ''
as $$ select 3 $$;

create or replace function app_private.history_quiet_until(p_shown date, p_sent date)
returns date
language sql
immutable
set search_path = ''
as $$ select case when p_shown >= p_sent - 14 then p_shown else p_sent end $$;

-- As 20261231050000: the end of last month or later, or at most 14 days before the send.
create or replace function app_private.history_until(p_shown date, p_sent date)
returns date
language sql
immutable
set search_path = ''
as $$ select case when p_shown >= date_trunc('month', p_sent::timestamp)::date - 1 then p_shown else app_private.history_quiet_until(p_shown, p_sent) end $$;

-- history_days_list_on = the live history_days_list with "p_back"; history_days_list then asks it with 0.
do $list$
declare
  r record;
  v_def text := pg_get_functiondef('app_private.history_days_list(uuid,text)'::regprocedure);
begin
  if position('history_days_list_on(' in v_def) > 0 then return; end if;
  for r in
    select * from (values
      ('app_private.history_days_list(p_user uuid, p_account text DEFAULT NULL::text)', 'app_private.history_days_list_on(p_user uuid, p_account text, p_back integer)'),
      ('ends as (select s.kind, app_private.history_until(max(s.day_to), max(s.sent)) as day from shown s group by s.kind)',
       '-- the day they last sent, or p_back days before it, with the files we had then
  asked as (select s.kind, max(s.sent) - p_back as day from shown s group by s.kind),
  ends as (select s.kind, app_private.history_until(max(s.day_to), a.day) as day from shown s join asked a on a.kind = s.kind where s.sent <= a.day group by s.kind, a.day)')
    ) t(old, new)
  loop
    if (length(v_def) - length(replace(v_def, r.old, ''))) <> length(r.old) then raise exception 'history_days_list does not have the expected text once: %', left(r.old, 60); end if;
    v_def := replace(v_def, r.old, r.new);
  end loop;
  execute v_def;
end $list$;

create or replace function app_private.history_days_list(p_user uuid, p_account text default null)
returns table (kind text, until date, day date)
language sql
stable
security definer
set search_path = ''
as $$ select l.kind, l.until, l.day from app_private.history_days_list_on(p_user, p_account, 0) l $$;

revoke all on function app_private.history_ask_good_days(), app_private.history_quiet_until(date, date), app_private.history_until(date, date), app_private.history_days_list_on(uuid, text, integer), app_private.history_days_list(uuid, text) from public, anon, authenticated;

do $piece$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      ('app_private.history_month_ok(uuid)', $o$    select 1 from app_private.history_accounts(p_user) a
     cross join lateral (select count(distinct l.day) as n from app_private.history_days_list(p_user, a) l$o$,
       $n$    -- 20261231120000: the month as it ended on their last send, or on one of the days before it that we may have asked on
    select 1 from generate_series(0, app_private.history_ask_good_days()) b cross join app_private.history_accounts(p_user) a
     cross join lateral (select count(distinct l.day) as n from app_private.history_days_list_on(p_user, a, b) l$n$),
      ('app_private.papers_history_ok(uuid)', $o$    return app_private.history_days_together(p_user) >= 56
$o$, $n$    return app_private.history_days_together(p_user) >= 56
      -- 20261231120000: or the two months as we asked for them in the days before their last send
      or exists (select 1 from generate_series(1, app_private.history_ask_good_days()) b
                 cross join lateral (select count(*) as n from app_private.history_days_list_on(p_user, null, b) l group by l.kind) x where x.n >= 56)
$n$),
      ('public.statement_submit(uuid)', $o$v_row.date_to >= v_today - 6 then 'complete'$o$,
       $n$(v_row.date_to >= v_today - 6
        -- 20261231120000: or nothing after that day, at most 14 days before today or before a day we may have asked on
        or app_private.history_quiet_until(v_row.date_to, v_today - app_private.history_ask_good_days()) = v_row.date_to) then 'complete'$n$),
      ('app_private.paper_saw(uuid,text,text,uuid,timestamptz)', $o$    if v_n = 1 and v_from <= v_to and v_from > v_sent - 1100 then out := out || jsonb_build_object('from', v_from, 'to', v_to); end if;
$o$, $n$    if v_n = 1 and v_from <= v_to and v_from > v_sent - 1100 then out := out || jsonb_build_object('from', v_from, 'to', v_to); end if;
    -- 20261231120000: an earlier list of this account was sent back as too old and stops on the same day: not the same file again
    if p_code = 'old_history' and p_paper = 'papers_history' and out ? 'to' and d.verdict = 'resend' and d.resend_reason = 'old_document' and exists (
         select 1 from public.income_documents i join public.income_documents n on n.id = d.id
          cross join lateral app_private.paper_accounts(i.extracted, i.doc_type) a cross join lateral app_private.paper_accounts(n.extracted, n.doc_type) b
          where i.user_id = p_user and i.id <> d.id and i.doc_type = v_type and i.verdict = 'resend' and i.resend_reason = 'old_document'
            and i.created_at between d.created_at - interval '30 days' and d.created_at - interval '10 minutes'
            and cardinality(i.file_hashes) > 0 and cardinality(n.file_hashes) > 0 and not i.file_hashes && n.file_hashes
            and a.account = b.account and coalesce(a.last4 = b.last4, true) and a.day_to = v_to and b.day_to = v_to) then
      out := out || jsonb_build_object('quiet_since', v_to);
    end if;
$n$)
    ) t(fn, old, new)
  loop
    select pg_get_functiondef(r.fn::regprocedure) into v_def;
    if position(r.new in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, r.old, ''))) <> length(r.old) then raise exception '% does not have the expected text once', r.fn; end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end $piece$;
