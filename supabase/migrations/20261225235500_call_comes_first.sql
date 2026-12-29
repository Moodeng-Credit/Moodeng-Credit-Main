-- ID already checked, but the team said yes to a CALL only. The pre-KYC gate (needs_pre_kyc_gate) lets everyone with a
-- checked ID through to the loan form, so for these people the "book your call" link opened the loan form and the server
-- refused their booking ("gate_off"). The gate itself is not changed: it also decides who may start the ID check.
-- Read by /onboarding/connect (my_call_comes_first) and by the loan-access function (call_comes_first).
-- Someone whose sent request waits for the call books it on that request, as before.
-- ROLLBACK: drop function public.my_call_comes_first(); drop function public.call_comes_first(uuid);
--   (the page and loan-access read "missing" as "no", so both go back to the old behaviour)

create or replace function public.call_comes_first(p_user_id uuid)
returns boolean
language sql
stable security definer
set search_path to ''
as $function$
  select coalesce((
    select public.get_kyc_gate()
       and u.market is distinct from 'ID'
       and coalesce(u.user_role::text, '') not in ('lender', 'affiliate')
       and (u.is_didit = 'ACTIVE' or u.is_world_id = 'ACTIVE' or (to_jsonb(u) ->> 'is_world_id_passport') = 'ACTIVE')
       -- pending = the call is booked, or over and waiting for the team's yes or no
       and (u.loan_access_status = 'pending'
            or (u.loan_access_status = 'none' and u.video_call_outcome is distinct from 'attended'))
       -- their newest pre-screening, picked the way my_prescreen_path picks it
       and (select s.team_decision::text from public.pre_screenings s where s.user_id = u.id
             order by (s.status <> 'open') desc, s.created_at desc limit 1) = 'good'
       and not exists (select 1 from public.loans l where l.borrower_user_id = u.id
             and (l.funded_at is not null
                  or (l.loan_status = 'Requested' and l.created_at > now() - interval '7 days')))
      from public.users u
     where u.id = p_user_id), false);
$function$;
revoke all on function public.call_comes_first(uuid) from public, anon, authenticated;
grant execute on function public.call_comes_first(uuid) to service_role;

create or replace function public.my_call_comes_first()
returns boolean
language sql
stable security definer
set search_path to ''
as $function$
  select public.call_comes_first(auth.uid());
$function$;
revoke all on function public.my_call_comes_first() from public, anon;
grant execute on function public.my_call_comes_first() to authenticated, service_role;
