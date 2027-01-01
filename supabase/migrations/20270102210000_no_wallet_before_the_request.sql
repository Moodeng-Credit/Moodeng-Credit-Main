-- No wallet before the request is not a fault (2027-01-01). Since telegram_bot_settings.wallet_last is 'on', the wallet is made after she has
-- asked for a loan, so every new borrower goes some days without one. Two places still took that for a problem:
--
--   app_private.run_admin_integrity_check   'verified_borrower_missing_wallet' in the daily data check: now only with a request or a loan
--   public.compute_risk_score               'no_wallet' (20 points of the identity part, 4 of the score): not while wallet_last is on
--
-- With wallet_last off both are as they were. Each function is changed in one line, in the text that is live; every other line stays letter for
-- letter. If that line is not there exactly once, nothing is changed and this stops. Saved scores are not worked out again. Safe to run again.
--
-- Rehearse: supabase/queries/dryrun_20270102210000_no_wallet_before_the_request.sql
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
