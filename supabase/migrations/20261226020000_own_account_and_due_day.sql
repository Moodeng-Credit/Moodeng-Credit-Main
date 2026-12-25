-- Two false alarms on the fund window (George, 2026-12-25: "Fix both", "fix the underlying issue too").
--
-- 1. "Signs of a fake paper". A borrower made a second account by mistake and sent the same bank statement on both. The check
--    said somebody else had sent it. public.own_other_accounts names the accounts that are PROVEN to be the borrower's own and
--    were never used to borrow; the paper checks (_shared/ownAccounts.ts) leave those out.
--
-- 2. "Risk score 100 (Critical)". compute_risk_score compared due_date (midnight UTC = 08:00 in Manila on the due day) with
--    now(), so everybody who had not paid by 08:00 on their due day was "overdue", and everybody who paid later that day was
--    "late". It also counted requests that were never funded as overdue loans. Now: funded loans only, and late starts when
--    the due day is over where the borrower lives (app_private.loan_past_due_at, the rule every other late number uses).
--    And a score older than the borrower's last loan change is not used by a risk check (before: up to 6 hours old, so
--    somebody who had just repaid was still "overdue").

-- ---------- 1. The borrower's own other accounts ----------
-- Of p_others, the accounts that are p_user again. Proof = app_private.dup_proven_via (same verified Messenger, verified
-- WhatsApp or phone, or the same person in the ID check). Same internet, same phone or same wallet is no proof.
-- Never one that was rejected, blocked, blacklisted or ghosted us, and never one that ever asked for a loan: the same paper
-- used to borrow twice stays a fraud sign.
create or replace function public.own_other_accounts(p_user uuid, p_others uuid[])
returns uuid[]
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce(array_agg(distinct o.id), '{}'::uuid[])
    from public.users o
   where o.id = any (p_others)
     and o.id <> p_user
     and cardinality(app_private.dup_proven_via(p_user, o.id)) > 0
     and o.loan_access_status::text is distinct from 'rejected'
     and o.ghosted_at is null
     and coalesce(o.account_status::text, '') not in ('blocked', 'banned')
     and not exists (select 1 from public.kyc_blacklist b where b.user_id = o.id)
     and not exists (select 1 from public.loans l where l.borrower_user_id = o.id);
$$;

revoke all on function public.own_other_accounts(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.own_other_accounts(uuid, uuid[]) to service_role;

-- ---------- 2. The score: only funded loans, late only after the due day ----------
-- Only the repayment part changes, in the function as it is live (the rest stays letter for letter).
do $patch$
declare
  v_def text := pg_get_functiondef('public.compute_risk_score(uuid)'::regprocedure);
  v_total_old constant text := 'SELECT count(*) INTO total_loans FROM public.loans WHERE borrower_user_id = p_user_id;';
  v_total_new constant text := 'SELECT count(*) INTO total_loans FROM public.loans l
   WHERE l.borrower_user_id = p_user_id AND l.loan_status::text = ''Lent'' AND l.refunded_at IS NULL;';
  v_counts_old constant text := '      count(*) FILTER (WHERE repayment_status = ''Paid''    AND updated_at <= due_date),
      count(*) FILTER (WHERE repayment_status = ''Paid''    AND updated_at > due_date AND updated_at <= due_date + interval ''7 days''),
      count(*) FILTER (WHERE repayment_status = ''Paid''    AND updated_at > due_date + interval ''7 days''),
      count(*) FILTER (WHERE repayment_status = ''Unpaid''  AND due_date < now()),
      count(*) FILTER (WHERE repayment_status = ''Partial'' AND due_date < now())
    INTO paid_on_time, paid_late, paid_very_late, overdue_now, partial
      FROM public.loans WHERE borrower_user_id = p_user_id;';
  v_counts_new constant text := '      count(*) FILTER (WHERE f.status = ''Paid''    AND f.paid_at < f.late_from AND NOT f.part_late),
      count(*) FILTER (WHERE f.status = ''Paid''    AND (f.paid_at >= f.late_from OR f.part_late) AND f.paid_at < f.late_from + interval ''7 days''),
      count(*) FILTER (WHERE f.status = ''Paid''    AND f.paid_at >= f.late_from + interval ''7 days''),
      count(*) FILTER (WHERE f.status = ''Unpaid''  AND f.late_from <= now()),
      count(*) FILTER (WHERE f.status = ''Partial'' AND f.late_from <= now())
    INTO paid_on_time, paid_late, paid_very_late, overdue_now, partial
      FROM (
        -- late_from: the end of the due day where the borrower lives (20261226020000)
        SELECT l.repayment_status::text AS status, COALESCE(l.repaid_at, l.updated_at) AS paid_at,
               app_private.loan_past_due_at(l) AS late_from, l.repayment_schedule_late_at IS NOT NULL AS part_late
          FROM public.loans l
         WHERE l.borrower_user_id = p_user_id AND l.loan_status::text = ''Lent'' AND l.refunded_at IS NULL
      ) f;';
begin
  if position(v_counts_new in v_def) > 0 and position(v_total_new in v_def) > 0 then
    return;   -- already done
  end if;
  if position(v_total_old in v_def) = 0 or position(v_counts_old in v_def) = 0 then
    raise exception 'compute_risk_score is not the version this change was written for';
  end if;
  v_def := replace(replace(v_def, v_total_old, v_total_new), v_counts_old, v_counts_new);
  -- The copy in 20260506003000 cannot run (text[] || 'word' without a type). Live was repaired by hand; this makes a new
  -- database the same. Nothing to do on live.
  execute regexp_replace(v_def, '(factors_[ivrnaeb] \|\| ''[^'']*'');', '\1::text;', 'g');
end
$patch$;

-- ---------- The same due-day mistake in three other rules ----------
--   home_checkin_card: the card was hidden on the due day ("late"), while the app itself is not locked yet.
--   paper_request_refused: "they have a late loan" from 08:00 Manila on the due day.
--   emit_time_based_state_events: the change log said "overdue" on the due day.
do $late$
declare
  v_fn text;
  v_def text;
begin
  foreach v_fn in array array['public.home_checkin_card()', 'app_private.paper_request_refused(uuid,numeric)', 'private.emit_time_based_state_events()'] loop
    v_def := pg_get_functiondef(v_fn::regprocedure);
    if position('l.due_date < now()' in v_def) > 0 then
      execute replace(v_def, 'l.due_date < now()', 'app_private.loan_past_due_at(l) <= now()');
    elsif position('app_private.loan_past_due_at(l) <= now()' in v_def) = 0 then
      raise exception '% is not the version this change was written for', v_fn;
    end if;
  end loop;
end
$late$;

-- A risk check never uses a score from before the borrower's last loan change (a repayment, a moved due date, a new loan).
create or replace function public.risk_check_input_for(p_user uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $function$
declare
  v_id uuid;
begin
  if not exists (select 1 from public.risk_scores r
                  where r.user_id = p_user and r.computed_at > now() - interval '6 hours'
                    and r.computed_at >= coalesce((select max(greatest(l.created_at, l.updated_at, l.repaid_at))
                                                     from public.loans l where l.borrower_user_id = p_user), '-infinity')) then
    begin
      select (public.compute_risk_score(p_user)).id into v_id;
      update public.risk_scores set trigger = 'risk_check' where id = v_id;
    exception when others then
      raise warning 'risk_check_input_for: score refresh failed for %: %', p_user, sqlerrm;
    end;
  end if;
  return app_private.risk_check_input(p_user);
end;
$function$;

revoke all on function public.risk_check_input_for(uuid) from public, anon, authenticated;
grant execute on function public.risk_check_input_for(uuid) to service_role;

-- ---------- The scores that are wrong today ----------
-- Anybody whose saved score says "overdue" while no funded loan of theirs is late. This only writes the score.
do $fix$
declare
  r record;
begin
  for r in
    select u.id from public.users u
     where exists (select 1 from public.risk_scores s
                    where s.user_id = u.id and s.computed_at = u.risk_computed_at
                      and s.signal_breakdown -> 'R' -> 'factors' @> '["overdue_now=1"]')
       and not exists (select 1 from public.loans l
                        where l.borrower_user_id = u.id and l.loan_status::text = 'Lent' and l.refunded_at is null
                          and l.repayment_status::text <> 'Paid' and app_private.loan_past_due_at(l) <= now())
  loop
    perform public.compute_risk_score(r.id);
  end loop;
end
$fix$;
