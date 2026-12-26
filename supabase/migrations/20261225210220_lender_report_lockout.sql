-- The lender report password (/creditline). Ten wrong tries by anyone locked everyone out for 15 minutes, so a stranger
-- could keep the lender out for good. And because a signed-out visitor called the check directly, they could make their
-- own request fail after the check ran: the wrong try was then undone with it and never counted.
-- Now the page asks the edge function lender-report, and only that function (service key) can call the check below.
-- It saves every try in a transaction the visitor has no hand in, and it is told the visitor's address:
--   * 5 wrong tries in 15 minutes from one address lock that address (10 for callers with no readable address);
--   * 30 in 15 minutes or 960 in 24 hours from everybody lock addresses that never opened the report. 960 a day is
--     what the old limit was meant to allow;
--   * an address that opened the report in the last 30 days only has its own count.
-- Same answers as before ('locked', 'wrong_password', the report).
-- Order: this file, then deploy lender-report, then the new page. Then open /creditline once and RUN THIS FILE AGAIN:
-- the last part closes the old credit_line_lender_report(text), and until then a visitor can still guess through it
-- without being counted. It skips itself, with a warning, while nobody has opened the report the new way.
-- Safe to run again.
set lock_timeout = '3s';

do $g$
begin
  -- The report part below is a copy of the live function. If that one changed since, copy it again.
  if (select md5(prosrc) from pg_proc where oid = 'public.credit_line_lender_report(text)'::regprocedure)
     is distinct from 'b15c4c5e232b92bd2613cdae544ca68b' then
    raise exception 'credit_line_lender_report is not the version this migration was written for';
  end if;
end $g$;

-- No default, may be empty: the table is not rewritten. Only the functions read it (no client grants on the table).
alter table public.credit_facility_access_attempts add column if not exists ip text;

create or replace function public.credit_line_lender_report_server(p_password text, p_ip text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
set lock_timeout = '3s'
as $function$
declare
  v_facility_id uuid;
  v_result jsonb;
  v_addr inet;
  v_ip text;
  v_mine int;
  v_all int;
  v_day int;
  v_known boolean;
begin
  -- An IPv6 network (/64) counts as one address. Missing or unreadable = null: those callers share one count with the
  -- old limit of 10.
  begin
    v_addr := nullif(btrim(p_ip), '')::inet;
    -- An IPv4 address in IPv6 form (::ffff:192.0.2.1) is that IPv4 address. As a /64 they would all be one.
    if v_addr <<= inet '::ffff:0:0/96' then
      v_addr := split_part(host(v_addr), '::ffff:', 2)::inet;
    end if;
    v_ip := case when family(v_addr) = 6 then host(network(set_masklen(v_addr, 64))) else host(v_addr) end;
  exception when others then
    v_ip := null;
  end;

  -- One try at a time, so tries sent together cannot all read the same old count. A locked answer takes well under a
  -- millisecond and at most 30 passwords are checked in 15 minutes, so nobody waits long.
  perform pg_advisory_xact_lock(hashtextextended('credit_line_lender_report', 0));

  select count(*) filter (where a.attempted_at > now() - interval '15 minutes' and a.ip is not distinct from v_ip),
         count(*) filter (where a.attempted_at > now() - interval '15 minutes'),
         count(*)
    into v_mine, v_all, v_day
    from public.credit_facility_access_attempts a
   where not a.ok and a.attempted_at > now() - interval '24 hours';

  -- An address that opened the report before is not shut out by other people's wrong tries. 30 days, because
  -- app_private.flood_guard_sweep() may delete older tries.
  v_known := v_ip is not null and exists (
    select 1 from public.credit_facility_access_attempts a
     where a.ok and a.ip = v_ip and a.attempted_at > now() - interval '30 days');

  if v_mine >= (case when v_ip is null then 10 else 5 end)
     or (not v_known and (v_all >= 30 or v_day >= 960)) then
    return jsonb_build_object('error', 'locked');
  end if;

  select a.facility_id into v_facility_id
  from public.credit_facility_access a
  where p_password is not null and length(trim(p_password)) between 1 and 200
    and a.password_hash = extensions.crypt(lower(trim(p_password)), a.password_hash)
  limit 1;

  insert into public.credit_facility_access_attempts (ok, ip) values (v_facility_id is not null, v_ip);
  if v_facility_id is null then
    return jsonb_build_object('error', 'wrong_password');
  end if;

  select jsonb_build_object(
    'facility', (
      select to_jsonb(f) - 'notes' - 'created_at'
      from public.credit_facilities f where f.id = v_facility_id
    ),
    'loans', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id,
        'tracking_id', l.tracking_id,
        'borrower_user_id', l.borrower_user_id,
        'funded_at', l.funded_at,
        'due_date', l.due_date,
        'loan_amount', l.loan_amount,
        'total_repayment_amount', l.total_repayment_amount,
        'usd_total_at_request', l.usd_total_at_request,
        'repaid_amount', l.repaid_amount,
        'repaid_at', l.repaid_at,
        'repayment_status', l.repayment_status,
        'hash', to_jsonb(l.hash),
        'reason', l.reason,
        'rationale', c.rationale,
        'borrower_wallet', l.borrower_wallet,
        'vault_address', l.vault_address,
        'lender_wallet', l.lender_wallet,
        'borrower', jsonb_build_object(
          'username', u.username,
          'kyc_passed', (u.is_didit = 'ACTIVE' or u.is_world_id = 'ACTIVE'),
          'kyc_provider', case when u.is_didit = 'ACTIVE' then 'Didit' when u.is_world_id = 'ACTIVE' then 'World ID' end,
          'kyc_date', u.didit_submitted_at,
          'liveness', (u.liveness_status = 'APPROVED'),
          'facebook_verified', (u.messenger_verified_at is not null),
          'video_call_attended', (u.video_call_outcome = 'attended')
        )
      ) order by l.funded_at)
      from public.credit_facility_loans c
      join public.loans l on l.id = c.loan_id
      left join public.users u on u.id = l.borrower_user_id
      where c.facility_id = v_facility_id
    ), '[]'::jsonb),
    'ledger', coalesce((
      select jsonb_agg(to_jsonb(g) - 'facility_id' - 'created_at' order by g.occurred_at)
      from public.credit_facility_ledger g where g.facility_id = v_facility_id
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$function$;
revoke all on function public.credit_line_lender_report_server(text, text) from public, anon, authenticated;
grant execute on function public.credit_line_lender_report_server(text, text) to service_role;

-- The old door. Closed once the report was opened the new way (only the new function saves an address), or when there is
-- no lender password at all. Pages loaded before the new version then need a reload.
do $g$
begin
  if exists (select 1 from public.credit_facility_access_attempts where ok and ip is not null)
     or not exists (select 1 from public.credit_facility_access) then
    revoke execute on function public.credit_line_lender_report(text) from public, anon, authenticated;
  else
    raise warning 'credit_line_lender_report(text) is STILL OPEN to visitors: open /creditline on the new page, then run this file again';
  end if;
end $g$;

reset lock_timeout;
