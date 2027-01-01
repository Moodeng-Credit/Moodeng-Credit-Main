-- DRY RUN of 20270102230000_my_interview_answers. Changes nothing. Run this ONE statement: the last line raises an error on purpose, so everything is
-- rolled back and the answer comes back in the error text. Only counts, never a word of theirs.
--
-- 60 people who sent an interview in the last 45 days, each asked as themselves. "people" = how many, "job" and "payday" = how many get one filled in,
-- "job_needed" = of those with a job, how many have none on their profile (they are the ones the form asks). "other_persons" MUST be 0: every job is in a
-- pre-screening of their own. "signed_out" MUST be {"job": null, "payday": null}. "ms" = all of them together.
do $do$
declare
  v_id uuid; v jsonb; v_out jsonb; n int := 0; j int := 0; p int := 0; need int := 0; other int := 0; v_ids uuid[]; v_days jsonb := '{}'; t timestamptz;
begin
  execute $mig$-- Asked once (2027-01-01): her job and her payday from the interview, for the loan form to fill in. Of 70 borrowers who finished the interview in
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
$mig$;
  select array_agg(user_id) into v_ids from (select user_id from public.pre_screenings where sent_at > now() - interval '45 days' and user_id is not null group by 1 order by max(sent_at) desc limit 60) x;
  t := clock_timestamp();
  foreach v_id in array v_ids loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_id, 'role', 'authenticated')::text, true);
    v := public.my_interview_answers();
    n := n + 1;
    if v ->> 'payday' is not null then p := p + 1; v_days := v_days || jsonb_build_object(v ->> 'payday', coalesce((v_days ->> (v ->> 'payday'))::int, 0) + 1); end if;
    if v ->> 'job' is not null then
      j := j + 1;
      need := need + (select (coalesce(btrim(u.profession), '') = '')::int from public.users u where u.id = v_id);
      other := other + (not exists (select 1 from public.pre_screenings s where s.user_id = v_id
        and position(v ->> 'job' in regexp_replace(s.answers::text || s.draft_answers::text, '(\\n|\\t|\s)+', ' ', 'g')) > 0))::int;
    end if;
  end loop;
  v_out := jsonb_build_object('people', n, 'job', j, 'job_needed', need, 'payday', p, 'paydays', v_days, 'other_persons', other, 'ms', round(extract(epoch from clock_timestamp() - t) * 1000));
  perform set_config('request.jwt.claims', '{}', true);
  raise exception 'DRYRUN %', v_out || jsonb_build_object('signed_out', public.my_interview_answers());
end
$do$;
