-- READ ONLY. How often a proof link was too big for one read (more than 20 files or 14 MB: callFollowups.ts MAX_FILES, MAX_BYTES) and the AI's
-- "missing" was turned into "unseen" for it (unseenWhenLeftOut), so that a person had to look. Links sent in the last 30 days. Counts only.
-- A link keeps only its newest read (ai_read), so an earlier send of the same link that went this way is not seen: the number is a minimum.
-- A file that did not load gives the same words as one that was left out for the limit: "turned_not_over" counts those.
--   links            sent in the last 30 days
--   over_files       more than 20 files the AI can read
--   over_size        more than 14 MB together
--   over             one of the two
--   over_turned      of those, at least one "missing" became "unseen"
--   over_turned_history  of those, it was the money history
--   turned_not_over  it became "unseen" on a link inside the limits
with links as (
  select q.id, (select count(*) from jsonb_array_elements(f.files) x where x ->> 'mime' ~* '^(image/(jpe?g|png|webp|heic|heif)|application/pdf)$') as n,
         (select coalesce(sum(case when x ->> 'size' ~ '^\d+$' then (x ->> 'size')::bigint end), 0) from jsonb_array_elements(f.files) x) as bytes,
         (select coalesce(jsonb_agg(m), '[]') from jsonb_array_elements(case when jsonb_typeof(q.ai_read -> 'marks') = 'array' then q.ai_read -> 'marks' else '[]'::jsonb end) m
           where m ->> 'mark' = 'unseen' and m ->> 'why' like '%not read by the AI (too many or too big for one read)%') as turned
    from public.proof_requests q
    cross join lateral (select case when jsonb_typeof(q.files) = 'array' then q.files else '[]'::jsonb end as files) f
   where q.submitted_at > now() - interval '30 days'
), said as (
  select l.*, l.n > 20 as over_files, l.bytes > 14 * 1024 * 1024 as over_size, jsonb_array_length(l.turned) > 0 as did,
         exists (select 1 from jsonb_array_elements(l.turned) m where m ->> 'item' in ('papers_history', 'cf_bank', 'wallet', 'web_pay_pdf')) as history
    from links l
)
select count(*) as links, count(*) filter (where over_files) as over_files, count(*) filter (where over_size) as over_size,
       count(*) filter (where over_files or over_size) as over,
       count(*) filter (where (over_files or over_size) and did) as over_turned,
       count(*) filter (where (over_files or over_size) and did and history) as over_turned_history,
       count(*) filter (where did and not (over_files or over_size)) as turned_not_over
  from said;
