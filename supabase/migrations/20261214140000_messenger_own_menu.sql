-- Messenger through our own Meta app, step 5: the ☰ menu and the Get Started button. Today a tap goes to
-- SendPulse, whose flow calls our code for the answer. With this switch a tap that reaches our own app is
-- answered by the same code directly. Switch messenger_own_menu: 'off' (default; taps are left to
-- SendPulse) | 'test' (only for a person whose accounts are all test accounts) | 'on'. A tap is only acted
-- on when Meta signed the post (META_APP_SECRET in the vault). While SendPulse is still connected, 'on'
-- would answer each tap twice: it is for the moment our app becomes the Page's default app.
insert into public.telegram_bot_settings (key, value) values ('messenger_own_menu', 'off')
on conflict (key) do nothing;
