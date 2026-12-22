-- Local test for 20261222130000_paper_cut_off_words.sql (paper_cut_off_words.sh): a stand-in paper_states with the
-- live function's resend-reason lines; the patch adds 'cut_off' once, and running it twice changes nothing.
create schema if not exists app_private;
create function app_private.paper_states(p_user uuid, p_reason text) returns jsonb language plpgsql as $f$
declare v_code text;
begin
          v_code := case p_reason
                      when 'old_document' then 'old_history'
                      when 'short_history' then 'short_history'
                      when 'not_financial' then 'wrong_paper'
                      when 'no_income' then 'no_money'
                      else 'unreadable' end;
  return jsonb_build_object('code', v_code);
end;
$f$;
\i :migration
\i :migration
create temp table checks (name text, ok boolean);
insert into checks values
  ('cut_off → cut_off', app_private.paper_states(null, 'cut_off')->>'code' = 'cut_off'),
  ('unreadable stays', app_private.paper_states(null, 'unreadable')->>'code' = 'unreadable'),
  ('not_financial stays', app_private.paper_states(null, 'not_financial')->>'code' = 'wrong_paper'),
  ('short_history stays', app_private.paper_states(null, 'short_history')->>'code' = 'short_history'),
  ('added once', (select (length(d) - length(replace(d, 'cut_off', ''))) / 7 = 2 from (select pg_get_functiondef('app_private.paper_states(uuid, text)'::regprocedure) d) x));
select case when ok then 'PASS' else 'FAIL' end, name from checks;
select count(*) filter (where ok) || '/' || count(*) as passed from checks;
