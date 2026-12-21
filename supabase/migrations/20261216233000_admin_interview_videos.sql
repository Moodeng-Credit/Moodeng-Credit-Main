-- The pre-screening interview's recorded answers, for the team's person page and call page. Until now the clips were
-- linked only from the Telegram / Discord card, and someone who never finished has no card: their clips were nowhere.
-- Read-only, admins only. Each clip's link is made in the browser (storage rule "pre screenings: admins read").

create or replace function public.admin_interview_videos(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.is_moodeng_admin() then raise exception 'not authorized' using errcode = '42501'; end if;
  return (
    select coalesce(jsonb_agg(c.clip order by c.ps_at, c.at, c.seq), '[]'::jsonb)
      from (
        -- The intro of a pre-screening they did not finish (a finished one shows next to their face already).
        select p.created_at as ps_at, p.created_at as at, 0 as seq,
               jsonb_build_object('ps', p.id, 'unfinished', true, 'seq', 0, 'qid', 'intro', 'level', 1, 'at', p.created_at,
                                  'path', p.draft_answers -> 'intro' ->> 'video') as clip
          from public.pre_screenings p
         where p.user_id = p_user_id and p.status = 'open' and p.files_removed_at is null
           and nullif(p.draft_answers -> 'intro' ->> 'video', '') is not null
        union all
        -- Every recorded answer, and what they typed at a video question instead.
        select p.created_at, s.created_at, s.seq,
               jsonb_build_object('ps', p.id, 'unfinished', p.status = 'open', 'seq', s.seq, 'qid', s.qid, 'level', s.level,
                                  'at', s.created_at, 'path', case when p.files_removed_at is null then s.video_path end,
                                  'typed', case when s.video_path is null then s.raw end,
                                  'read', coalesce(nullif(s.server -> 'read', 'null'::jsonb), s.server -> 'late' -> 'read'))
          from public.intake_interview_steps s
          join public.pre_screenings p on p.id = s.pre_screening_id
         where p.user_id = p_user_id and s.channel = 'app'
           and (s.video_path is not null or (s.kind = 'video' and nullif(s.raw, '') is not null))
      ) c
  );
end;
$$;
revoke all on function public.admin_interview_videos(uuid) from public, anon;
grant execute on function public.admin_interview_videos(uuid) to authenticated;
