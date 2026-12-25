-- APPLY LAST: after 20261225210220_lender_report_lockout.sql, the lender-report function and the new page are live, and
-- someone opened /creditline once on the new page. It stops by itself if nobody has.
-- The old check ran inside the visitor's own request, so they could undo a wrong try and guess without limit. Visitors
-- and signed-in people can no longer call it. Pages loaded before the new version need a reload. Safe to run again.
set lock_timeout = '3s';

do $g$
begin
  -- Only the new function saves an address.
  if not exists (select 1 from public.credit_facility_access_attempts where ok and ip is not null) then
    raise exception 'nobody opened the lender report through lender-report yet: open /creditline first';
  end if;
end $g$;

revoke execute on function public.credit_line_lender_report(text) from public, anon, authenticated;

reset lock_timeout;
