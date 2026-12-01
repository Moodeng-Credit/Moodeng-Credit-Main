-- The AI brain's weekly learning loop (George, 2026-12-01: "an AI file to run once a week to learn from
-- past experiences and improve our AI").
--
-- public.ai_brain_lessons (20261202040000) is the one store. Every Monday 09:30 Bangkok the job
-- (loan-weekly-digest event 'ai_brain_learn', _shared/aiBrainLearn.ts):
--   1. scores predictions against what really happened: only reads made BEFORE the loan was funded
--      (public.ai_review_outcomes() below, and loan_signal_rows().ai_chance_pct, which is already
--      "latest read before funding"),
--   2. counts on-time rates per signal (loan_signal_rows: aggregates only, never borrower text),
--   3. asks the AI for at most 5 lessons, each backed by at least 8 loans,
--   4. saves them as 'proposed' and posts them to the team chat with a link to Admin → AI brain.
-- Nothing reaches a prompt until someone taps Approve (status 'live'). Retire takes one out again.
--
-- Switch telegram_bot_settings 'ai_brain_learn' ('on' | 'off', default on: it only proposes).
-- ROLLBACK: select cron.unschedule('ai-brain-learn'); drop the functions below.

-- Each AI borrower read made before a loan was funded, with how that loan turned out.
create or replace function public.ai_review_outcomes()
returns table (repay_chance integer, verdict text, tier_suggested text, tier_now text, outcome text, days_late integer)
language sql
stable
security definer
set search_path to ''
as $$
  select r.repay_chance, r.verdict, r.tier_suggested, r.tier_now, s.outcome, s.days_late
  from public.loan_signal_rows() s
  join public.loans l on l.id = s.loan_id
  join lateral (
    select x.* from public.borrower_ai_reviews x
    where x.user_id = l.borrower_user_id and x.created_at < s.funded_at
    order by x.created_at desc limit 1
  ) r on true
  where s.outcome <> 'not_due';
$$;
revoke all on function public.ai_review_outcomes() from public, anon, authenticated;
grant execute on function public.ai_review_outcomes() to service_role;

-- Admin → AI brain: every lesson, newest first.
create or replace function public.admin_ai_brain_list()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', l.id, 'area', l.area, 'lesson', l.lesson, 'evidence', l.evidence, 'status', l.status,
        'source', l.source, 'created_at', l.created_at, 'decided_at', l.decided_at)
      order by (l.status = 'proposed') desc, (l.status = 'live') desc, l.created_at desc)
    from public.ai_brain_lessons l), '[]'::jsonb);
end;
$$;
revoke all on function public.admin_ai_brain_list() from public, anon;
grant execute on function public.admin_ai_brain_list() to authenticated;

-- Approve (live) or retire a lesson. A retired lesson can be approved again.
create or replace function public.admin_ai_brain_decide(p_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if p_status not in ('live', 'retired') then
    raise exception 'Status must be live or retired' using errcode = '22023';
  end if;
  update public.ai_brain_lessons set status = p_status, decided_at = now(), decided_by = auth.uid() where id = p_id;
  if not found then
    raise exception 'Lesson not found' using errcode = 'P0002';
  end if;
  insert into public.admin_audit_logs (actor_user_id, action, target_table, metadata)
  values (auth.uid(), 'ai_brain_' || p_status, 'ai_brain_lessons', jsonb_build_object('id', p_id));
  return public.admin_ai_brain_list();
end;
$$;
revoke all on function public.admin_ai_brain_decide(uuid, text) from public, anon;
grant execute on function public.admin_ai_brain_decide(uuid, text) to authenticated;

-- The team writes a lesson of its own (goes live at once: a person wrote it).
create or replace function public.admin_ai_brain_add(p_lesson text, p_area text default 'lending')
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
begin
  if not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_lesson, ''))) < 5 or length(trim(p_lesson)) > 400 then
    raise exception 'A lesson is 5 to 400 characters' using errcode = '22023';
  end if;
  insert into public.ai_brain_lessons (area, lesson, status, source, decided_at, decided_by)
  values (coalesce(nullif(p_area, ''), 'lending'), trim(p_lesson), 'live', 'team', now(), auth.uid());
  return public.admin_ai_brain_list();
end;
$$;
revoke all on function public.admin_ai_brain_add(text, text) from public, anon;
grant execute on function public.admin_ai_brain_add(text, text) to authenticated;

insert into public.telegram_bot_settings (key, value) values ('ai_brain_learn', 'on')
on conflict (key) do nothing;

create or replace function private.ai_brain_learn_tick()
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if coalesce((select value from public.telegram_bot_settings where key = 'ai_brain_learn'), 'on') <> 'on' then
    return;
  end if;
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL' limit 1) || '/functions/v1/loan-weekly-digest',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY' limit 1)),
    body := jsonb_build_object('event', 'ai_brain_learn'),
    timeout_milliseconds := 120000);
end;
$$;
revoke all on function private.ai_brain_learn_tick() from public, anon, authenticated;

-- Mondays 02:30 UTC = 09:30 Bangkok (after the 09:00 due list and signal report).
select cron.unschedule('ai-brain-learn') where exists (select 1 from cron.job where jobname = 'ai-brain-learn');
select cron.schedule('ai-brain-learn', '30 2 * * 1', $cron$select private.ai_brain_learn_tick()$cron$);
