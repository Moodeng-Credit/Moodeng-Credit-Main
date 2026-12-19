-- The sound check on a recording, the moment it is made (supabase/functions/_shared/hearGate.ts): a speech AI writes
-- down the sound file; no words or words nobody can use = the person is asked to record again.
-- What it said about each recording, by the sound file's path, for the team to read. No score or decision uses it.
alter table public.pre_screenings add column if not exists hear_checks jsonb;
comment on column public.pre_screenings.hear_checks is
  'Sound check per recording (key = the sound file path): {verdict: none|hard|ok, why, words, at}. For the team; no score or decision uses it.';

-- Off until it is tried on recordings we know: 'on' = the speech AI listens to every new intro. Anything else = as before.
insert into public.telegram_bot_settings (key, value)
values ('video_hear_gate', 'off')
on conflict (key) do nothing;

-- The page asks once whether to show the sound test before the first video (src/lib/soundTest.ts).
create or replace function public.video_hear_gate_on()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select replace(s.value, '"', '') = 'on' from public.telegram_bot_settings s where s.key = 'video_hear_gate'), false)
     and coalesce((select replace(s.value, '"', '') <> 'off' from public.telegram_bot_settings s where s.key = 'video_hear_check'), true);
$$;
revoke all on function public.video_hear_gate_on() from public;
grant execute on function public.video_hear_gate_on() to anon, authenticated;
