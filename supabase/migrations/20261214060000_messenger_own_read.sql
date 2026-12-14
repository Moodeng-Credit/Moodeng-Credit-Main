-- Messenger through our own Meta app, step 2: the admin side reads a borrower's Facebook name, when they
-- last wrote (the 24h window) and their message history from Meta's own thread instead of SendPulse.
-- Switch messenger_own_read: 'off' (default; SendPulse is asked, as before) | 'on' (Meta is asked first,
-- SendPulse when Meta has no thread for them). One request can ask for either with via: 'meta' / 'sendpulse'
-- (admin-messenger: profiles, sync_history). Replies are not affected by this switch.
insert into public.telegram_bot_settings (key, value) values ('messenger_own_read', 'off')
on conflict (key) do nothing;
