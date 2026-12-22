-- The big view of a paper on the admin pages (George, 22 Dec 2026: "draws a circle or arrow of the useful pieces of info").
--
-- public.paper_marks: where our AI says the pay, the employer, loans, betting and so on are printed on one file, as boxes
-- in thousandths of the page. One row per file, so a paper is looked at (and paid for) once. `version` is the reader's
-- (_shared/paperMarks.ts MARKS_VERSION): an older row is looked at again when somebody opens that paper.
--
-- Only the server reads and writes it (admin-messenger, { action: 'paper_marks' }), for active admins. Nothing else reads
-- it: no score, limit, hold, approval or message. A row goes when the person does.
--
-- Edge functions: admin-messenger. Safe to run twice.
-- ROLLBACK: drop table public.paper_marks;

create table if not exists public.paper_marks (
  bucket text not null check (bucket in ('income-docs', 'pre-screenings', 'proof-requests', 'messenger-attachments')),
  path text not null check (length(path) between 3 and 500),
  version int not null,
  user_id uuid references public.users(id) on delete cascade,
  marks jsonb not null check (jsonb_typeof(marks) = 'array'),
  created_at timestamptz not null default now(),
  primary key (bucket, path)
);
create index if not exists paper_marks_user_idx on public.paper_marks (user_id);
comment on table public.paper_marks is 'Where the useful parts of a paper are, found by AI for the team''s big view. Display only: nothing decides from it.';
alter table public.paper_marks enable row level security;
revoke all on public.paper_marks from public, anon, authenticated;
grant select, insert, update, delete on public.paper_marks to service_role;
