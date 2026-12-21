-- A second AI listens to the recorded video answers (supabase/functions/_shared/secondListener.ts). Team only.
-- What it heard and how that compares with Gemini; apart from `grade`, which every new grade writes again.
alter table public.pre_screenings add column if not exists second_listen jsonb;
comment on column public.pre_screenings.second_listen is
  'What the second AI (speech only) heard in the recorded answers, next to Gemini''s version. For the team to read: no score or decision uses it.';

-- On from now: only people graded after this moment. 'off' = nothing is sent.
insert into public.telegram_bot_settings (key, value)
values ('second_listener', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
on conflict (key) do nothing;

-- Its price, dollars per million tokens (Singapore, 2026-12-19).
update public.telegram_bot_settings
   set value = (value::jsonb || '{"qwen-audio-3.1-asr-flash":{"in":0.15,"out":0.47}}'::jsonb)::text
 where key = 'ai_prices';
