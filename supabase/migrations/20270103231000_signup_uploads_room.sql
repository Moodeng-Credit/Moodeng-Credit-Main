create or replace function app_private.pre_screening_open(p_token text)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
  -- At most 200 files per link: answers (video + sound), papers, photos and their retakes, the interview's recordings, and
  -- retries (60 until 2027-01-02: somebody whose six pictures were refused again and again could add nothing any more).
  -- An interview with saved answers comes back for 30 days (pre_screening_start_base), so it takes files as long.
  select exists (
    select 1 from public.pre_screenings s
    where s.token = p_token and p_token ~ '^[0-9a-f]{32}$'
      and case when s.status = 'open'
               then s.created_at > now() - interval '1 day'
                    or (s.draft_answers <> '{}'::jsonb and s.files_removed_at is null and s.created_at > now() - interval '30 days')
               else app_private.pre_screening_takes_papers(s) end
  ) and (
    select count(*) from storage.objects o
    where o.bucket_id = 'pre-screenings' and o.name like p_token || '/%'
  ) < 200;
$function$;
