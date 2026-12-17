-- Papers sent after the pre-screening was sent (_shared/latePapersRead.ts): how many times the 30-min sweep tried to read
-- the ones that are waiting, and when. A newer paper starts again at 0; after 3 the team is told to open them.
-- Its own counter: ai_retries is for a grade that was never finished or that the backup AI made.
alter table public.pre_screenings
  add column if not exists late_tries smallint not null default 0,
  add column if not exists late_tried_at timestamptz;
