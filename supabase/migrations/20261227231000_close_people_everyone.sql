-- Admin → Home, "Write to everyone" (George, 2026-12-27: "an overall button so AI can contact all of them and get them to finish").
-- The button leaves out whoever heard from us lately, and the function close-people asks again right before each message.
-- For each person: when we last wrote (every reminder of ours, or somebody of the team in the chat), when anybody last wrote in
-- the chat, and whether they wait for our answer or told us they do not want the loan (the same two as in close_people_extra).
create or replace function public.close_people_heard(p_users uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
set statement_timeout to '10s'
as $$
begin
  if coalesce((select auth.role()), '') <> 'service_role' then raise exception 'Service role only' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_object_agg(i.id, jsonb_build_object(
      'heard_at', greatest((select max(r.at) from app_private.our_reminders(i.id) r), m.team_typed_at),
      'talk_at', greatest(m.last_seen_at, m.last_out_at),
      'stop', exists (select 1 from public.stuck_chats c where c.user_id = i.id and c.problem <> 'none'
                        and (app_private.stuck_chat_waits(c) or (c.problem = 'no_loan' and not coalesce(m.last_seen_at > c.problem_at + interval '1 hour', false))))))
    from (select distinct x.id from unnest(coalesce(p_users, '{}'::uuid[])) x(id)) i
    join public.users u on u.id = i.id
    left join lateral (select max(k.team_typed_at) as team_typed_at, max(k.last_seen_at) as last_seen_at, max(k.last_out_at) as last_out_at
                         from public.messenger_contacts k where k.contact_id = u.messenger_psid or k.user_id = i.id) m on true), '{}'::jsonb);
end;
$$;
revoke all on function public.close_people_heard(uuid[]) from public, anon, authenticated;
grant execute on function public.close_people_heard(uuid[]) to service_role;
