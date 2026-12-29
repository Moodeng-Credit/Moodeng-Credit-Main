-- "The account they spend from" (20261228213000): the timer also looks at people who booked a call. A booking moves them from
-- "none" to "pending", and a history that came in before that was then never looked at.
do $patch$
declare
  v_def text := pg_get_functiondef('public.spending_due(integer)'::regprocedure);
  v_new text;
begin
  if position('''pending''' in v_def) > 0 then return; end if;
  v_new := replace(v_def, 'u.loan_access_status::text = ''none''', 'u.loan_access_status::text in (''none'', ''pending'')');
  if v_new = v_def then raise exception 'spending_due changed: the status is not there'; end if;
  execute v_new;
end
$patch$;
