-- DRY RUN of 20270102220000_no_wallet_before_the_request. Changes nothing. Run this ONE statement: the last line raises an error on purpose, so everything is
-- rolled back and the answer comes back in the error text. Only counts, no names.
--
-- "check" = the daily data check before and after: only verified_borrower_missing_wallet may be lower (2027-01-01, read only: 1, then 0).
-- "left" MUST be the same as its number after. "other_lines_changed" MUST be 0 twice.
-- "risk" = 20 borrowers without a wallet, worked out again before and after: "no_wallet_after" MUST be 0, "lower" at most 4 points each.
-- "switch" = wallet_last. When it is false, nothing changes: every number after is as before.
do $do$
declare
  v_check text; v_risk text; v_before jsonb; v_after jsonb; v_left int; v_ids uuid[]; v_was jsonb; v_now jsonb; v_changed int[]; v_run uuid;
begin
  v_check := pg_get_functiondef('app_private.run_admin_integrity_check()'::regprocedure);
  v_risk := pg_get_functiondef('public.compute_risk_score(uuid)'::regprocedure);
  select array_agg(id) into v_ids from (select id from public.users where user_role = 'borrower' and wallet_address is null order by created_at desc limit 20) x;
  v_run := app_private.run_admin_integrity_check();
  select r.summary -> 'issue_counts' into v_before from public.admin_integrity_runs r where r.id = v_run;
  select jsonb_object_agg(i, to_jsonb(public.compute_risk_score(i))) into v_was from unnest(v_ids) i;
  execute $mig$-- No wallet before the request is not a fault (2027-01-01). Since telegram_bot_settings.wallet_last is 'on', the wallet is made after she has
-- asked for a loan, so every new borrower goes some days without one. Two places still took that for a problem:
--
--   app_private.run_admin_integrity_check   'verified_borrower_missing_wallet' in the daily data check: now only with a request or a loan
--   public.compute_risk_score               'no_wallet' (20 points of the identity part, 4 of the score): not while wallet_last is on
--
-- With wallet_last off both are as they were. Each function is changed in one line, in the text that is live; every other line stays letter for
-- letter. If that line is not there exactly once, nothing is changed and this stops. Saved scores are not worked out again. Safe to run again.
--
-- Rehearse: supabase/queries/dryrun_20270102220000_no_wallet_before_the_request.sql
-- Back:     run the two blocks below with v_old and v_new swapped.
set lock_timeout = '3s';

do $patch$
declare
  v_def text := pg_get_functiondef('app_private.run_admin_integrity_check()'::regprocedure);
  v_old constant text := $o$      and nullif(trim(coalesce(u.wallet_address, '')), '') is null$o$;
  v_new constant text := $n$      and nullif(trim(coalesce(u.wallet_address, '')), '') is null
      and not (public.get_wallet_last() and not exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.loan_status in ('Requested', 'Lent')))$n$;
begin
  if position(v_new in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'run_admin_integrity_check is not as expected: nothing changed';
  end if;
  execute replace(v_def, v_old, v_new);
end
$patch$;

do $patch$
declare
  v_def text := pg_get_functiondef('public.compute_risk_score(uuid)'::regprocedure);
  v_old constant text := 'IF u.wallet_address IS NULL OR length(u.wallet_address) < 10 THEN';
  v_new constant text := 'IF (u.wallet_address IS NULL OR length(u.wallet_address) < 10) AND NOT public.get_wallet_last() THEN';
begin
  if position(v_new in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'compute_risk_score is not as expected: nothing changed';
  end if;
  execute replace(v_def, v_old, v_new);
end
$patch$;
$mig$;
  v_run := app_private.run_admin_integrity_check();
  select r.summary -> 'issue_counts' into v_after from public.admin_integrity_runs r where r.id = v_run;
  select jsonb_object_agg(i, to_jsonb(public.compute_risk_score(i))) into v_now from unnest(v_ids) i;
  select count(*) into v_left from public.users u where u.user_role = 'borrower' and u.is_world_id = 'ACTIVE' and nullif(trim(coalesce(u.wallet_address, '')), '') is null
     and exists (select 1 from public.loans l where l.borrower_user_id = u.id and l.loan_status in ('Requested', 'Lent'));
  -- Lines that were there and are not any more: the changed IF of the score, and nothing else.
  v_changed := array[
    (select count(*) from (select unnest(string_to_array(v_check, E'\n')) except all select unnest(string_to_array(pg_get_functiondef('app_private.run_admin_integrity_check()'::regprocedure), E'\n'))) x),
    (select count(*) - 1 from (select unnest(string_to_array(v_risk, E'\n')) except all select unnest(string_to_array(pg_get_functiondef('public.compute_risk_score(uuid)'::regprocedure), E'\n'))) x)];
  raise exception 'DRYRUN %', jsonb_build_object(
    'switch', public.get_wallet_last(),
    'check', jsonb_build_object('before', v_before, 'after', v_after),
    'left', v_left,
    'other_lines_changed', v_changed,
    'risk', (select jsonb_build_object('people', count(*), 'no_wallet_before', count(*) filter (where v_was -> i::text -> 'signal_breakdown' -> 'I' -> 'factors' ? 'no_wallet'),
      'no_wallet_after', count(*) filter (where v_now -> i::text -> 'signal_breakdown' -> 'I' -> 'factors' ? 'no_wallet'),
      'lower', jsonb_agg((v_was -> i::text ->> 'score')::int - (v_now -> i::text ->> 'score')::int),
      'band_changed', count(*) filter (where v_was -> i::text ->> 'band' <> v_now -> i::text ->> 'band')) from unnest(v_ids) i));
end
$do$;
