-- Vouchers ended on 2026-12-03, and the dashboard no longer asks "Did your Moo-meal arrive?".
-- Stop the Telegram line that an answer used to post (a phone with an old copy of the app can
-- still answer). confirm_voucher_received stays, so that tap does not error.
drop trigger if exists notify_voucher_receipt on public.voucher_claims;
drop function if exists private.notify_voucher_receipt();
