-- Fraud scan: an alert the 2026-12-13 clean-up cleared can be raised again if it becomes true.
--
-- Both scans skip anything that already has an alert row, whatever its review status (one row per type + subject,
-- unique index). The clean-up after the fund-flow tracer fix set 59 shared-payout, 90 fast-off-ramp and 24
-- high-mule-risk alerts to ignored, with a note starting "2026-12-13 auto:". Left as is, those addresses, loans
-- and borrowers could never be flagged again.
-- Now: when the scan finds the condition true again, it drops the auto-cleared row and raises a fresh one.
-- An alert a person ignored by hand (any other note) stays ignored, as before.
-- Also: "fast off-ramp" had no lower bound, so a cash-out from long before the loan counted (hours_to_offramp
-- of -2,789 seen). It now has to be after the funding (1 hour of slack for the funded_at write).
-- Live bodies otherwise unchanged. Copies of the cleared rows: app_private.fraud_alerts_backup_20261213.

CREATE OR REPLACE FUNCTION public.scan_payout_convergence(fast_offramp_hours integer DEFAULT 24)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  new_signals jsonb := '[]'::jsonb;
  rec record;
  key text;
begin
  for rec in
    select f.terminal_destination,
           max(f.destination_label)                                            as label,
           bool_or(f.is_exchange_deposit)                                      as is_exchange,
           count(distinct f.borrower_user_id) filter (where not coalesce(u.is_test,false)) as borrower_count,
           jsonb_agg(distinct jsonb_build_object('user_id', f.borrower_user_id, 'username', u.username, 'loan_id', f.loan_id))
             filter (where not coalesce(u.is_test,false))                      as accounts
    from public.loan_fund_flow f
    left join public.users u on u.id = f.borrower_user_id
    where f.borrower_user_id is not null
      and f.terminal_destination not in (select address from public.flow_ignore_destinations)
    group by f.terminal_destination
    having count(distinct f.borrower_user_id) filter (where not coalesce(u.is_test,false)) > 1
  loop
    -- True again after the 2026-12-13 clean-up set it to ignored: drop that row so it is raised afresh.
    delete from public.fraud_signal_alerts a
     where a.signal_type = 'shared_payout_destination' and a.subject_key = rec.terminal_destination and a.review_status = 'ignored' and a.reviewed_note like '2026-12-13 auto:%';
    if not exists (select 1 from public.fraud_signal_alerts a
                   where a.signal_type = 'shared_payout_destination' and a.subject_key = rec.terminal_destination) then
      insert into public.fraud_signal_alerts (signal_type, subject_key, details)
      values ('shared_payout_destination', rec.terminal_destination,
              jsonb_build_object('terminal_destination', rec.terminal_destination, 'destination_label', rec.label,
                                 'is_exchange_deposit', rec.is_exchange, 'borrower_count', rec.borrower_count, 'accounts', rec.accounts));
      new_signals := new_signals || jsonb_build_object(
        'type', 'shared_payout_destination', 'severity', 'critical',
        'terminal_destination', rec.terminal_destination, 'destination_label', rec.label,
        'is_exchange_deposit', rec.is_exchange, 'account_count', rec.borrower_count, 'accounts', rec.accounts);
    end if;
  end loop;

  for rec in
    select f.loan_id, f.terminal_destination, f.destination_label, f.borrower_user_id, u.username,
           extract(epoch from (f.first_out_at - f.funded_at)) / 3600.0 as hours_to_offramp
    from public.loan_fund_flow f
    left join public.users u on u.id = f.borrower_user_id
    where f.is_exchange_deposit and not coalesce(u.is_test,false)
      and f.funded_at is not null and f.first_out_at is not null
      and f.first_out_at >= f.funded_at - interval '1 hour'
      and f.first_out_at <= f.funded_at + make_interval(hours => fast_offramp_hours)
  loop
    key := rec.loan_id::text || ':' || rec.terminal_destination;
    delete from public.fraud_signal_alerts a
     where a.signal_type = 'fast_offramp' and a.subject_key = key and a.review_status = 'ignored' and a.reviewed_note like '2026-12-13 auto:%';
    if not exists (select 1 from public.fraud_signal_alerts a
                   where a.signal_type = 'fast_offramp' and a.subject_key = key) then
      insert into public.fraud_signal_alerts (signal_type, subject_key, details)
      values ('fast_offramp', key,
              jsonb_build_object('loan_id', rec.loan_id, 'terminal_destination', rec.terminal_destination,
                                 'destination_label', rec.destination_label, 'hours_to_offramp', round(rec.hours_to_offramp::numeric, 2)));
      new_signals := new_signals || jsonb_build_object(
        'type', 'fast_offramp', 'severity', 'warning', 'loan_id', rec.loan_id,
        'user_id', rec.borrower_user_id, 'username', rec.username,
        'destination_label', rec.destination_label, 'hours_apart', round(rec.hours_to_offramp::numeric, 2));
    end if;
  end loop;

  return jsonb_build_object('generated_at', now(), 'new_signal_count', jsonb_array_length(new_signals), 'signals', new_signals);
end;
$function$;

CREATE OR REPLACE FUNCTION public.scan_mule_risk(min_score integer DEFAULT 60, top_n integer DEFAULT 200, fast_offramp_hours integer DEFAULT 24)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  new_signals jsonb := '[]'::jsonb;
  rec jsonb;
  uid text;
  sev text;
begin
  for rec in
    select value from jsonb_array_elements(app_private.score_borrower_mule_risk_impl(top_n, fast_offramp_hours))
  loop
    if (rec->>'score')::int < min_score then continue; end if;
    uid := rec->>'user_id';
    -- True again after the 2026-12-13 clean-up set it to ignored: drop that row so it is raised afresh.
    delete from public.fraud_signal_alerts a
     where a.signal_type = 'high_mule_risk' and a.subject_key = uid and a.review_status = 'ignored' and a.reviewed_note like '2026-12-13 auto:%';
    if exists (select 1 from public.fraud_signal_alerts a
               where a.signal_type = 'high_mule_risk' and a.subject_key = uid) then
      continue;
    end if;
    sev := case when (rec->>'score')::int >= 80 then 'critical' else 'warning' end;
    insert into public.fraud_signal_alerts (signal_type, subject_key, details)
    values ('high_mule_risk', uid,
            jsonb_build_object('score', rec->'score', 'reasons', rec->'reasons',
                               'username', rec->'username', 'destinations', rec->'destinations'));
    new_signals := new_signals || jsonb_build_object(
      'type', 'high_mule_risk', 'severity', sev,
      'user_id', uid, 'username', rec->>'username',
      'score', (rec->>'score')::int,
      'details', jsonb_build_object('reasons', rec->'reasons'));
  end loop;
  return jsonb_build_object('signals', new_signals);
end;
$function$;
