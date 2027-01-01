-- Asked once (2027-01-01): her job and her payday from the interview, for the loan form to fill in. Of 70 borrowers who finished the interview in
-- 45 days, 15 had a job on their profile, so the others were asked "What do you do for work?" again, and everybody how often and on what day they
-- are paid. The form shows her own answer and asks "Still right?"; nothing is saved here and nothing is skipped.
--
-- my_interview_answers() -> {job, payday}, each null when she has not said it. Her own newest pre-screening only, sent or not.
--   job      the words she typed on "What is your job?" (60 letters at most, as on the profile)
--   payday   d1530 | end | week | day | changes, from the card or from what she told the interview after it
-- Reads only. Called without it (an app older or newer than this) = nothing filled in, as before.
-- Back: drop function public.my_interview_answers();
set lock_timeout = '3s';

create or replace function public.my_interview_answers()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce((
    select jsonb_build_object(
      -- The sent answers first; before that, the ones saved on the way.
      'job', nullif(left(btrim(regexp_replace(coalesce(
        (select a.value ->> 'text' from jsonb_array_elements(case when jsonb_typeof(s.answers) = 'array' then s.answers else '[]'::jsonb end) a
          where a.value ->> 'q' = 'job' and btrim(a.value ->> 'text') <> '' limit 1),
        s.draft_answers #>> '{job,text}', ''), '\s+', ' ', 'g')), 60), ''),
      'payday', (
        select p.v from (values (i.state #>> '{facts,payday,value}', 1), (s.intake ->> 'payday', 2), (s.draft_intake ->> 'payday', 3)) p(v, n)
         where p.v in ('d1530', 'end', 'week', 'day', 'changes') order by p.n limit 1))
      from public.pre_screenings s
      left join public.intake_interviews i on i.pre_screening_id = s.id
     where s.user_id = auth.uid()
     order by s.created_at desc
     limit 1), jsonb_build_object('job', null, 'payday', null));
$$;

revoke all on function public.my_interview_answers() from public, anon;
grant execute on function public.my_interview_answers() to authenticated;
