-- "No regular pay in the newest history they sent" is not said when we saw their pay arrive (George, 2026-12-28: "Yes, fix
-- it"). Somebody sent their bank's history, where the pay lands, and then GCash: the newest file is GCash, so the team was
-- told there is no pay. The warning also stops "all clean" (clean_for_loan) and the last check after a loan request.
--
-- "Seen" is our own check of how they said they are paid (pay_route_checks, kyc-cross-check): the right money around their
-- payday. It counts only when all of this is true:
--   it ran after the newest history came, and the pay is from the last 45 days;
--   no other name or number stands on that payment (then it may not be their pay);
--   the newest history is not a long one (over 45 days) of the account the pay goes into: there one payment is no regular
--   pay (the same rule as worryFlags in proofOfIncomeModel.ts).
-- Everything else about pay stays as it was.
-- ROLLBACK: open_issues without "and not app_private.pay_seen_on_route(…)".
create or replace function app_private.pay_seen_on_route(p_user uuid, p_newest timestamptz, p_read jsonb)
returns boolean
language sql stable security definer set search_path to ''
as $function$
  select exists (
    select 1 from public.pay_route_checks r
     cross join lateral (select app_private.evidence_try_date(p_read->>'period_end') - app_private.evidence_try_date(p_read->>'period_start') as days,
                                lower(btrim(p_read->>'institution')) as bank) h
     where r.user_id = p_user and r.status = 'matched' and r.amount_ok
       and r.seen_on >= (now() at time zone 'Asia/Manila')::date - 45
       and r.checked_at >= p_newest
       and (r.seen_sender is null or r.sender_ok)
       -- No dates = as if it were long; no bank name = as if it were that account.
       and (coalesce(h.days, 99) <= 45 or not starts_with(lower(btrim(r.seen_in)), coalesce(h.bank, ''))));
$function$;
revoke all on function app_private.pay_seen_on_route(uuid, timestamptz, jsonb) from public, anon, authenticated;

-- In place, on what is live.
do $patch$
declare
  v_def text := pg_get_functiondef('app_private.open_issues(uuid,boolean)'::regprocedure);
  v_old text[] := array[
    $a$  select d.metrics, d.flags, d.extracted->>'currency' as currency into v_doc from public.income_documents d$a$,
    $a$v_doc.flags @> '[{"code": "no_regular_income"}]' then$a$];
  v_new text[] := array[
    $a$  select d.metrics, d.flags, d.extracted->>'currency' as currency, d.extracted, d.created_at into v_doc from public.income_documents d$a$,
    $a$v_doc.flags @> '[{"code": "no_regular_income"}]'
       and not app_private.pay_seen_on_route(p_user, v_doc.created_at, v_doc.extracted) then$a$];
begin
  if position('app_private.pay_seen_on_route(' in v_def) > 0 then return; end if;
  for i in 1 .. array_length(v_old, 1) loop
    if (length(v_def) - length(replace(v_def, v_old[i], ''))) / length(v_old[i]) <> 1 then
      raise exception 'open_issues changed: piece % is not there once', i;
    end if;
    v_def := replace(v_def, v_old[i], v_new[i]);
  end loop;
  execute v_def;
end;
$patch$;
