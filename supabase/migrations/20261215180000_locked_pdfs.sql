-- The AI types a locked PDF's password by itself (George, 2026-12-15: "i need the ai to type in it on its own once
-- they give it"). Before, a password was only tried on the page or message that asked for it; one sent in the chat
-- unasked was tried on nothing, proof links never tried any, and the stored file stayed locked for the team.
--
-- One row per locked PDF a borrower sent, wherever they sent it. Never the password itself.
--   open_path   the copy without a password, next to the original in the same private bucket (the original stays as
--               it was: the fake-document checks need it). The admin pages open this one.
-- Written only by the edge functions (_shared/lockedPdfs.ts); admins can read it.
create table if not exists public.locked_pdfs (
  bucket text not null check (bucket in ('income-docs', 'pre-screenings', 'proof-requests')),
  path text not null,
  user_id uuid not null references public.users(id) on delete cascade,
  source text not null check (source in ('statement', 'income_doc', 'pre_screening', 'proof_request')),
  source_id uuid,
  found_at timestamptz not null default now(),
  asked_at timestamptz,                  -- we asked them for the password on Messenger
  tries integer not null default 0,      -- chat messages tried on it
  opened_at timestamptz,
  opened_how text check (opened_how in ('standard', 'typed', 'chat')),
  open_path text,
  primary key (bucket, path)
);
create index if not exists locked_pdfs_waiting_idx on public.locked_pdfs (user_id, found_at desc) where opened_at is null;

alter table public.locked_pdfs enable row level security;
revoke all on public.locked_pdfs from anon, authenticated;
grant select on public.locked_pdfs to authenticated;
drop policy if exists "admins read locked pdfs" on public.locked_pdfs;
create policy "admins read locked pdfs" on public.locked_pdfs
  for select to authenticated
  using ((select app_private.is_moodeng_admin()));
