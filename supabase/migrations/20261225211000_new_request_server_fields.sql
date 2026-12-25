-- A new loan request made from the app: the server sets its id, its times and its hold marks, whatever was sent along.
-- The page (loanSlice.ts createLoan) sends none of these columns, so its requests stay the same. Requests and loans made
-- by the server are not touched. The trigger's name puts it first, so every hold after it is still set as before.
-- And a payment plan can only be set by the team: that check read a setting that is never filled in, now it looks at the
-- role that is saving.
-- Safe to run again. No existing row changes.
--
-- ROLLBACK:
--   drop trigger if exists aa_new_request_server_fields on public.loans;
--   drop function if exists app_private.new_request_server_fields();
--   and private.enforce_loan_repayment_schedule() with the two lines of v_old below in place of v_new.
set lock_timeout = '3s';

create or replace function app_private.new_request_server_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Not SECURITY DEFINER on purpose: current_user must be the role that is saving.
  if current_user in ('authenticated', 'anon') then
    new.id := gen_random_uuid();
    new.created_at := now();
    new.updated_at := now();
    new.on_hold_since := null;
    new.on_hold_reason := null;
    new.funding_method := null;
    new.repayment_schedule_late_at := null;
  end if;
  return new;
end;
$$;
revoke all on function app_private.new_request_server_fields() from public;

create or replace trigger aa_new_request_server_fields
  before insert on public.loans
  for each row execute function app_private.new_request_server_fields();

do $patch$
declare
  f regprocedure := 'private.enforce_loan_repayment_schedule()'::regprocedure;
  d text := pg_get_functiondef(f);
  v_old text := $q$     and coalesce(current_setting('request.jwt.claim.role', true), '') not in ('', 'service_role')
     and current_user not in ('postgres', 'supabase_admin', 'service_role') then
$q$;
  v_new text := $q$     and current_user in ('authenticated', 'anon') then
$q$;
begin
  if position(v_new in d) > 0 then return; end if;
  if length(d) - length(replace(d, v_old, '')) <> length(v_old) then
    raise exception '% is not the one we know', f;
  end if;
  execute replace(d, v_old, v_new);
end;
$patch$;

reset lock_timeout;
