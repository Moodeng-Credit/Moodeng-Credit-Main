-- "Your next step" also for someone whose ID is already checked while our team said yes to a call only (call_comes_first).
-- my_next_step dropped every call step for anyone past the pre-KYC gate, so home said nothing about the call and the
-- request board offered a loan. The booking page already opens the calendar for them (20261225235500_call_comes_first).
-- One condition is added to the function as it is; nothing else in it changes. Reads only, sends nothing.
do $do$
declare
  v_def text := pg_get_functiondef('public.my_next_step()'::regprocedure);
  v_old text := $q$'book_call', 'rebook_call', 'call_again', 'call_booked', 'call_over', 'call_done') then
    v_step := null;$q$;
  v_new text := $q$'book_call', 'rebook_call', 'call_again', 'call_booked', 'call_over', 'call_done')
     -- ID checked, yes to a call only: the call still comes first, and /onboarding/connect opens it.
     and not (v_step in ('book_call', 'rebook_call', 'call_again', 'call_booked', 'call_over', 'call_done')
              and coalesce(public.call_comes_first(v_uid), false)) then
    v_step := null;$q$;
begin
  if position('call_comes_first' in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'my_next_step: the lines to change were not found exactly once';
  end if;
  execute replace(v_def, v_old, v_new);
end
$do$;
