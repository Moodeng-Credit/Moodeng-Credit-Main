-- Messenger archive keeps only relevant photos (George, 2026-12-02): what the AI said each one is
-- (id, proof_of_income, payment_proof, screenshot, document | person_photo, meme_or_sticker, other_photo,
-- or file / unchecked). Dropped ones keep their row (skipped = 'not_relevant') but no stored file.
alter table public.messenger_attachments add column if not exists category text;
