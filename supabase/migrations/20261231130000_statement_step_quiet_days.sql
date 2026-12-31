-- WAITS FOR THE OWNER'S WORD (2026-12-31): not to be applied before he says that screenshots may stop up to two weeks ago when nothing
-- happened since. After 20261231120000 (history_ask_good_days).
--
-- THE STATEMENT STEP OF THE SIGN-UP KEEPS THE OWNER'S RULE OF 2026-12-23: one PDF of all of last month is a full month, screenshots must
-- still show the last 30 days (a bank may have no newer PDF yet, but an app always shows this week). So the step does not take
-- history_until as it is: that one ends the month on any day from the end of last month on, also for screenshots, and so screenshots of
-- November would be enough all through December. The step takes only its other half: nothing newer than a day at most 14 days ago
-- (history_quiet_until), for screenshots and PDFs alike. The whole last month stays for a PDF only, where it was (monthShown, statement_submit).
-- WHAT IT LOOSENS: a list of screenshots may stop up to 14 days before today (17 when we asked and they answered within 3 days). We can't tell
-- "nothing happened since" from "I left it out".
--
-- WHAT CHANGES. statement_submit asked for the last week, or a PDF of the whole last month. Now also: 28 days up
-- to a newest day at most 14 days before today, or before one of the 3 days we may have asked on. history_quiet_until is that half,
-- taken out of history_until, which now asks it: the 14 is written once and history_until answers the same for every day. The
-- days are counted by the reader (statementCoverage.ts quietUntil, compared with this function by statement_step_quiet_days.sh).
--
-- Before the upload of check-loan-input: else its reader says "enough" and statement_submit refuses.
-- Nothing is sent. Safe to run again. ROLLBACK: history_until from 20261231050000, the piece of statement_submit back, drop history_quiet_until.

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
revoke all on function app_private.history_quiet_until(date, date), app_private.history_until(date, date) from public, anon, authenticated;

do $piece$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      ('public.statement_submit(uuid)', $o$v_row.date_to >= v_today - 6 then 'complete'$o$,
       $n$(v_row.date_to >= v_today - 6
        -- 20261231130000: or nothing after that day, at most 14 days before today or before a day we may have asked on
        or app_private.history_quiet_until(v_row.date_to, v_today - app_private.history_ask_good_days()) = v_row.date_to) then 'complete'$n$)
    ) t(fn, old, new)
  loop
    select pg_get_functiondef(r.fn::regprocedure) into v_def;
    if position(r.new in v_def) > 0 then continue; end if;
    if (length(v_def) - length(replace(v_def, r.old, ''))) <> length(r.old) then raise exception '% does not have the expected text once', r.fn; end if;
    execute replace(v_def, r.old, r.new);
  end loop;
end $piece$;
