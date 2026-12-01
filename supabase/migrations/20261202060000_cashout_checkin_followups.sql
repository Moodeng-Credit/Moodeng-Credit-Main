-- Cash-out check-in follow-ups (George, 2026-12-01): "are they engaged, or do they get a loan and say bye?"
--   2. Pesos: their "yes, it arrived" to a GCrypto cash-out is answered with "were you able to turn it into
--      pesos in GCash? 1/2/3". Their answer + minutes land in pesos_*.
--   3. Next day (14–30h after their last answer, Messenger inside Meta's 24h window only): what else they
--      can do in Moodeng (fiesta games, the bakery). extras_* records whether it went out and their answer.
-- Switch: telegram_bot_settings.cashout_followups = off (default) | test (is_test users only) | on.
-- See supabase/functions/_shared/cashoutCheckin*.ts.

alter table public.cashout_checkins
   add column if not exists pesos_asked_at timestamptz,
   add column if not exists pesos_replied_at timestamptz,
   add column if not exists pesos_minutes integer,
   add column if not exists pesos_answer text check (pesos_answer in ('yes', 'not_yet', 'trouble', 'other')),
   add column if not exists pesos_text text,
   -- sending = claimed by a run; sent; skipped = not sent on purpose (outside 24h, games off); failed.
   add column if not exists extras_status text check (extras_status in ('sending', 'sent', 'skipped', 'failed')),
   add column if not exists extras_sent_at timestamptz,
   add column if not exists extras_detail text,
   add column if not exists extras_replied_at timestamptz,
   add column if not exists extras_minutes integer,
   add column if not exists extras_answer text check (extras_answer in ('try', 'nice', 'not_now', 'other')),
   add column if not exists extras_text text;

insert into public.telegram_bot_settings (key, value, description)
values ('cashout_followups', 'off',
        'Cash-out check-in follow-ups (pesos question after "yes", next-day games message): off | test (is_test users) | on')
on conflict (key) do nothing;

-- Check-ins due the next-day message: they said the money arrived, nothing open is wrong (not yet / trouble
-- at either step), their last answer was 14–30 hours ago, not sent yet, and nobody got one in the last 7 days.
-- games_on = the fiesta games are open for them (app_private.pe_on, same rule as the screens).
create or replace function public.cashout_checkin_extras_due()
returns table (id bigint, user_id uuid, lang text, last_reply_at timestamptz, is_test boolean, games_on boolean)
language sql stable security definer set search_path = ''
as $$
   select c.id, c.user_id, c.lang, greatest(c.replied_at, c.pesos_replied_at), coalesce(u.is_test, false),
          app_private.pe_on('games', c.user_id)
     from public.cashout_checkins c
     join public.users u on u.id = c.user_id
    where c.status = 'sent'
      and c.answer = 'yes'
      and coalesce(c.pesos_answer, 'yes') not in ('not_yet', 'trouble')
      and c.extras_status is null
      and greatest(c.replied_at, c.pesos_replied_at) <= now() - interval '14 hours'
      and greatest(c.replied_at, c.pesos_replied_at) >= now() - interval '30 hours'
      and not exists (select 1 from public.cashout_checkins o
                       where o.user_id = c.user_id and o.extras_sent_at > now() - interval '7 days');
$$;
revoke all on function public.cashout_checkin_extras_due() from public, anon, authenticated;
grant execute on function public.cashout_checkin_extras_due() to service_role;

-- The tick also wakes for a due next-day message and for an open pesos question (WhatsApp is read, not pushed).
create or replace function private.cashout_checkin_tick()
returns void language plpgsql security definer set search_path = ''
as $$
declare
   v_followups boolean := coalesce((select value from public.telegram_bot_settings where key = 'cashout_followups'), 'off') in ('test', 'on');
begin
   if coalesce((select value from public.telegram_bot_settings where key = 'cashout_checkin'), 'off') not in ('test', 'on') then
      return;
   end if;
   if not exists (select 1 from public.withdrawals w where w.created_at > now() - interval '14 hours'
                     and not exists (select 1 from public.cashout_checkins c where c.withdrawal_id = w.id))
      and not exists (select 1 from public.cashout_checkins c
                       where c.status = 'sent' and c.replied_at is null and c.no_reply_at is null
                         and c.sent_at > now() - interval '48 hours')
      and not (v_followups and (
             exists (select 1 from public.cashout_checkins c
                      where c.pesos_asked_at > now() - interval '24 hours' and c.pesos_replied_at is null)
             or exists (select 1 from public.cashout_checkin_extras_due()))) then
      return;
   end if;
   perform net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_PROJECT_URL') || '/functions/v1/admin-messenger',
      headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
         'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'SUPABASE_SECRET_KEY'),
         'X-Admin-Token', (select decrypted_secret from vault.decrypted_secrets where name = 'ADMIN_API_TOKEN')),
      body := jsonb_build_object('action', 'cashout_checkin_run'),
      timeout_milliseconds := 60000);
end;
$$;
revoke all on function private.cashout_checkin_tick() from public, anon, authenticated;
