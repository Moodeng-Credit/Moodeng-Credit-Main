-- Photos the gambling check could not read when a pre-screening was graded (_shared/gamblingRetry.ts): how many times the
-- 30-min sweep tried again, and when. A new grade or a new late paper starts again at 0; after 6 the team opens them.
-- Its own counter: ai_retries is for the whole grade and late_tries for papers sent after applying.
alter table public.pre_screenings
  add column if not exists gambling_tries smallint not null default 0,
  add column if not exists gambling_tried_at timestamptz;
