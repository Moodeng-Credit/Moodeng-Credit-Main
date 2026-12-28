-- After the offer of a call (20261228030000): no "you passed the pre-screening" reminder.
--
-- bookCallNudge.ts reminds everybody with a yes for a call, and says "you passed" and "you can ask for your first loan right
-- after". Not true for somebody whose papers are still missing. So the offer counts as both of its reminders.
-- It reached nobody: the yes is taken back, so nobody has one they never heard of. They stay with the check on quiet applications.
--
-- Safe to run twice. ROLLBACK: public.quiet_call_sent as in 20261228030000.
create or replace function public.quiet_call_sent(p_id uuid, p_ways text[])
returns void
language plpgsql
security definer
set search_path to ''
as $function$
begin
  perform public.quiet_sent(p_id, p_ways);
  update public.pre_screenings p
     set book_nudges = case when cardinality(p_ways) > 0 then 2 else p.book_nudges end,
         book_nudged_at = case when cardinality(p_ways) > 0 then now() else p.book_nudged_at end,
         team_decision = case when cardinality(p_ways) > 0 then p.team_decision end,
         team_decided_by = case when cardinality(p_ways) > 0 then p.team_decided_by end,
         team_decided_at = case when cardinality(p_ways) > 0 then p.team_decided_at end
    from public.quiet_steps q
   where q.id = p_id and q.kind = 'call' and p.user_id = q.user_id and p.team_decision = 'good'
     and p.team_decided_by = 'auto: call offered, papers still missing' and p.book_nudges < 2;
end;
$function$;
revoke all on function public.quiet_call_sent(uuid, text[]) from public, anon, authenticated;
grant execute on function public.quiet_call_sent(uuid, text[]) to service_role;
