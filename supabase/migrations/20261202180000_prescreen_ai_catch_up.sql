-- The AI finishing what it started (_shared/preScreenCatchUp.ts): how many times the 30-min / nightly sweep
-- re-ran a pre-screening the AI left unfinished (grade killed half-way, card never posted, ✅ never saved),
-- and when. At 3 the sweep stops and the nightly list asks the team.
alter table public.pre_screenings
  add column if not exists ai_retries smallint not null default 0,
  add column if not exists ai_retried_at timestamptz;
