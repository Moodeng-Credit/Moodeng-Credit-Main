-- The person page (admin_user_dossier) read a person's income answers, job and payday only after they pressed Send: somebody
-- with 15 answers saved showed "1 of 13 answered" and "No job given". Until they send, the page now shows what is saved.
-- Team read only: private.loan_checkin_for_team itself is also read by the borrower's own family card, so it stays as it is.
create or replace function private.unsent_answers_for_team(p_user uuid) returns jsonb
language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object('from', 'sign_up', 'at', s.at, 'same', false, 'not_sent', true,
                            'answers', s.answers, 'sign_up', s.answers, 'sign_up_at', s.at)
    from (
      select p.created_at as at, (
          select jsonb_object_agg(e.key, e.value) from jsonb_each(p.draft_intake) e
           where e.key in ('work', 'worktime', 'jobstart', 'side', 'rent', 'bills', 'billsby', 'debts', 'apphist', 'appdebt',
                           'payback', 'backup', 'band', 'payday', 'purpose')) as answers
        from public.pre_screenings p
       where p.user_id = p_user and p.status = 'open' and p.intake is null and p.draft_intake <> '{}'::jsonb
       order by p.created_at desc limit 1) s
   where s.answers is not null;
$function$;
revoke all on function private.unsent_answers_for_team(uuid) from public, anon, authenticated;

-- Patched on top of whatever is live, and it stops when a line is not there exactly once.
do $do$
declare
  src text := pg_get_functiondef('public.admin_user_dossier'::regproc);
  pairs constant text[] := array[
    $q$'loan_checkin', private.loan_checkin_for_team(u.id)$q$,
    $q$'loan_checkin', coalesce(private.loan_checkin_for_team(u.id), private.unsent_answers_for_team(u.id))$q$,
    $q$'payday', p.intake->>'payday'$q$,
    $q$'payday', coalesce(p.intake->>'payday', case when p.status = 'open' then p.draft_intake->>'payday' end)$q$,
    $q$'job', (select left(j->>'text', 200)$q$,
    $q$'job', coalesce(case when p.status = 'open' then left(p.draft_answers->'job'->>'text', 200) end, (select left(j->>'text', 200)$q$,
    $q$where j->>'q' = 'job' limit 1)$q$,
    $q$where j->>'q' = 'job' limit 1))$q$];
  i int;
begin
  if position('unsent_answers_for_team' in src) > 0 then return; end if;
  for i in 1 .. 4 loop
    if length(src) - length(replace(src, pairs[2 * i - 1], '')) <> length(pairs[2 * i - 1]) then
      raise exception 'admin_user_dossier changed near: %', pairs[2 * i - 1];
    end if;
    src := replace(src, pairs[2 * i - 1], pairs[2 * i]);
  end loop;
  execute src;
end
$do$;
