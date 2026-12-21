-- Messenger through our own Meta app, step 3: a message SendPulse would send goes straight to Meta from
-- our own app. SendPulse's contact is still read first, so its stops still apply (unsubscribed, disabled,
-- the 24h window). Switch messenger_own_send: 'off' (default; SendPulse sends, as before) | 'test' (direct
-- only for a contact whose accounts are all test accounts) | 'on' (direct for everyone we hold a Facebook id
-- for). If Meta refuses before anything went out, SendPulse sends it. Only functions deployed after this
-- change read the switch.
insert into public.telegram_bot_settings (key, value) values ('messenger_own_send', 'off')
on conflict (key) do nothing;
