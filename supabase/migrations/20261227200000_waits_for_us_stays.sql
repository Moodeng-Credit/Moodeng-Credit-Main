-- The bottom of the ranking: somebody who asked us something that nobody answered stays on the list (2026-12-27).
-- A reminder of ours after their question looked like a check-in they ignored, so they dropped off after a day. It is our
-- turn then, not theirs. app_private.check_in_at feeds the page, the daily post and the board on Home, so it is said here:
-- no check-in counts while app_private.stuck_chat_waits is true. An answer of the team makes it count again.
-- ROLLBACK: app_private.check_in_at from 20261227191000_ranking_focus.sql.
create or replace function app_private.check_in_at(p_user uuid, p_stage jsonb)
returns timestamptz
language sql
stable security definer
set search_path to ''
as $function$
  select greatest((select min(r.at) from app_private.our_reminders(p_user) r where r.at > a.act), case when c.team_typed_at > a.act then c.team_typed_at end)
  from public.users u
  left join public.messenger_contacts c on c.contact_id = u.messenger_psid
  cross join lateral (select greatest(app_private.stage_ts(p_stage ->> 'last_seen_at'), c.last_seen_at, u.created_at) as act) a
  where u.id = p_user
    and not exists (select 1 from public.stuck_chats w where w.user_id = u.id and app_private.stuck_chat_waits(w));
$function$;
