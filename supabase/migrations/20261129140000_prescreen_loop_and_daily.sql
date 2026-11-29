-- Pre-screening follow-up loop + nightly "did we miss anyone?" (preScreenLoop.ts, preScreenDaily.ts).
--
-- * prescreen_auto_good_at 80 (was the default 70): last 7 days, 4 auto ✅ scored 70–79; 2 were later
--   rejected and none approved. Under 80 the AI keeps asking on Messenger instead.
-- * prescreen_auto_reject 'on' | 'dry' | 'off': automatic ❌ for plainly AI-made proof (most AI reads agree)
--   and for follow-ups that failed twice (no / bad answers) at or under prescreen_auto_reject_at (50) or
--   while clearly desperate. 'dry' only says under the card what it would do — launched dry; flip to 'on'
--   once the 🧪 lines look right.
-- * Cron prescreen-daily 20:30 UTC = 03:30 Bangkok: everyone from the last 24 hours nobody decided yet.
insert into public.telegram_bot_settings (key, value) values
  ('prescreen_auto_good_at', '80'),
  ('prescreen_auto_reject', 'dry'),
  ('prescreen_auto_reject_at', '50')
on conflict (key) do update set value = excluded.value;

select cron.unschedule('prescreen-daily') where exists (select 1 from cron.job where jobname = 'prescreen-daily');
select cron.schedule('prescreen-daily', '30 20 * * *',
  $cron$select app_private.pre_screening_call('{"prescreen_daily": true}'::jsonb)$cron$);

-- Follow-up replies are appended in SQL so photos arriving seconds apart never overwrite each other.
create or replace function public.append_followup_answers(p_id uuid, p_items jsonb)
returns jsonb
language sql
security definer
set search_path to ''
as $$
  update public.pre_screenings
  set followup_answers = coalesce(followup_answers, '[]'::jsonb) || p_items
  where id = p_id
  returning followup_answers;
$$;
revoke all on function public.append_followup_answers(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.append_followup_answers(uuid, jsonb) to service_role;
