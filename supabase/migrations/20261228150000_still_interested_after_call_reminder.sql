-- "Are you still interested?" just after our "book your call" reminder: the short question only (George, 2026-12-28).
--
-- The first person who was asked had our call reminder 66 minutes before, and the question said "pick a time for your call"
-- again. told_at (they know where they stand, so stillInterestedRun.ts leaves the update out for 12 hours) counted only the
-- updates. Now also the call reminder (bookCallNudge.ts) and the call offer after 12 quiet hours (quiet_call_sent, which
-- saves the time and no result). One that reached nobody, or was not sent because they were past that step, does not count.
--
-- The text that is live, with one line changed: anything else in it stays. Safe to run twice.
-- ROLLBACK: run public.still_interested_rows from 20261228140000_still_interested.sql again.
do $told$
declare
  v_old text := pg_get_functiondef('public.still_interested_rows(uuid[])'::regprocedure);
  v_new text;
begin
  if position('book_nudged_at' in v_old) = 0 then
    v_new := replace(v_old,
      '      (select max(x.created_at) from public.person_updates x where x.user_id = w.id and cardinality(x.ways) > 0) as told_at,',
      '      greatest((select max(x.created_at) from public.person_updates x where x.user_id = w.id and cardinality(x.ways) > 0),' || chr(10) ||
      '               (select max(b.book_nudged_at) from public.pre_screenings b where b.user_id = w.id' || chr(10) ||
      '                   and coalesce(b.book_nudge_result, '''') not in (''unreached'', ''past_steps''))) as told_at,');
    if v_new = v_old then raise exception 'still_interested_rows is not as expected: change told_at by hand'; end if;
    execute v_new;
  end if;
end;
$told$;
