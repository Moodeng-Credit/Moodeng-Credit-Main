-- Every locked PDF ends somewhere we can see (2027-01-01): opened, asked, or told to the team. asked_at is only the password message on Messenger, so a
-- file they were asked about on a page looked as if nobody had asked. Filled by the 30-minute sweep (supabase/functions/_shared/lockedPdfEnd.ts).
-- Apply BEFORE kyc-cross-check is uploaded: it reads and writes these two. Nothing else reads them.
-- DRY RUN: supabase/queries/dryrun_20270101233000.sql (what the first sweep will write). TEST: supabase/functions/_shared/lockedPdfEnd.test.ts.
-- ROLLBACK: alter table public.locked_pdfs drop column asked_elsewhere_at, drop column team_told_at;
alter table public.locked_pdfs
  add column if not exists asked_elsewhere_at timestamptz,
  add column if not exists team_told_at timestamptz;
comment on column public.locked_pdfs.asked_at is 'The password message on Messenger (lockedPdfChat.ts)';
comment on column public.locked_pdfs.asked_elsewhere_at is 'Asked another way: the sign-up card, /documents and the paper''s own message, the proof link, the sign-up papers'' message (lockedPdfEnd.ts)';
comment on column public.locked_pdfs.team_told_at is 'The team knows it is locked: on a card of theirs, or a line of its own (lockedPdfEnd.ts)';
