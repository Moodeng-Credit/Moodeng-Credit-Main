-- A MONTH MAY MISS 4 DAYS (George, 2027-01-02: "if he's missing just 3 or 4 days, it's not really a big issue. I think we should add leeway").
--
-- One month of history was 28 of its 30 days, written as a number in seven functions. Now it is 26, from one place: the setting
-- statement_min_days_covered, which the statement step of the sign-up already reads. app_private.history_month_days() is that number.
-- Two months (over $20) stay 56 of 62 days: they could miss 6 already. Payslips and the day a list may stop are not touched.
--
-- Each function is taken as it is on live and only the number is changed, so nothing another change put in is lost.
-- Nothing is sent. Safe to run again. ROLLBACK: update public.telegram_bot_settings set value = '28' where key = 'statement_min_days_covered'.

create or replace function app_private.history_month_days()
returns integer
language sql
stable
security definer
set search_path = ''
as $$ select app_private.statement_setting_int('statement_min_days_covered', 26, 1, 30) $$;
revoke all on function app_private.history_month_days() from public, anon, authenticated;

do $number$
declare
  r record;
  v_def text;
  v_old text;
  v_n integer;
begin
  for r in
    select * from (values
      ('app_private.history_month_ok(uuid)', 'd.n >= 28', 1),
      ('app_private.papers_history_ok(uuid)', ', 0) >= 28', 3),
      ('app_private.papers_history_ok(uuid)', 'evidence_read_days(r.read) >= 28', 1),
      ('app_private.history_files(uuid)', 'coalesce(b.days_covered, 0) >= 28', 1),
      ('app_private.paper_states(uuid,text)', 'coalesce(v_days, 0) >= 28', 1),
      ('app_private.paper_link_state(uuid,text,boolean)', 'v_span >= 28', 1),
      ('app_private.paper_link_state(uuid,text,boolean)', 'v_span < 28', 1),
      ('app_private.raise_proof_parts(uuid)', 'coalesce(v_days, 0) >= 28', 1),
      ('public.evidence_dashboard_cards()', 'h.days >= 28', 1)
    ) t(fn, old, times)
  loop
    v_def := pg_get_functiondef(r.fn::regprocedure);
    v_old := left(r.old, length(r.old) - 2);
    if position(v_old || 'app_private.history_month_days()' in v_def) > 0 then continue; end if;
    v_n := (length(v_def) - length(replace(v_def, r.old, ''))) / length(r.old);
    if v_n <> r.times then raise exception '% has "%" % times, not %', r.fn, r.old, v_n, r.times; end if;
    execute replace(v_def, r.old, v_old || 'app_private.history_month_days()');
  end loop;
end $number$;

insert into public.telegram_bot_settings (key, value) values ('statement_min_days_covered', '26')
on conflict (key) do update set value = excluded.value;
