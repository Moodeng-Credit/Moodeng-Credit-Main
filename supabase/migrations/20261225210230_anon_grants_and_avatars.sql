-- Two functions a signed-out visitor has no use for. Signed-in people keep both:
--   borrower_has_active_loan: called by the wallet lock on users (lock_borrower_wallet_with_active_loan), which runs as
--     the person saving, so authenticated must keep it.
--   get_public_credit_limit: called by the profile page after the profile has loaded, and signed-out visitors get none.
-- And the profile pictures bucket gets a size and type limit. The app only uploads 512 x 512 PNG files (about 0.5 MB at
-- most); files already there are not touched and the bucket stays public.
-- Safe to run again.
set lock_timeout = '3s';

revoke execute on function public.borrower_has_active_loan(uuid) from anon;
revoke execute on function public.get_public_credit_limit(uuid) from anon;

update storage.buckets
   set file_size_limit = 5242880,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
 where id = 'avatars';

reset lock_timeout;
