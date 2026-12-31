-- Which AI read the papers of the last 14 days, and why it was not Claude's batch (2026-12-31). Only reads. One row for each reader, before / after
-- the switch, and way. No names, no ids.
--   switched   when paper_reader was last changed (telegram_bot_settings.updated_at; the line itself exists since the first row in claude_line)
--   era        before = sent before the first question ever in Claude's line; after = since then
--   way, for papers another AI read since then:
--     same file as before      the read was copied from an earlier send, with its reader's name
--     waited too long          20 hours in the line without an answer: Gemini reads it (claudeLine.ts WAITED_TOO_LONG_MS)
--     Claude could not         a question of that time ended as "failed": Gemini reads it
--     asked, answered by other questions of that time were in the line, and still another AI signed it: look at these
--     never in the line        no question within 15 minutes of the send: the switch was off, or the paper could not wait
--   The link between a paper and its questions is the time, there is no other: with two people sending in the same quarter of an hour it can be wrong.
--   hours_median / hours_max   from the send to the last read (a later look moves it)
with line as (select min(asked_at) as since from public.claude_line),
sw as (select max(updated_at) as at, max(value) as value from public.telegram_bot_settings where key = 'paper_reader'),
d as (
  select i.id, i.user_id, i.created_at, i.analyzed_at, i.file_hashes, coalesce(i.model, 'none') as model, i.decided_by, i.decision,
         case when i.created_at < l.since or l.since is null then 'before' else 'after' end as era
    from public.income_documents i cross join line l
   where i.created_at > now() - interval '14 days' and i.status = 'done'
),
w as (
  select d.*, case
           when d.model ilike 'claude%' then 'Claude''s batch'
           when d.era = 'before' then 'before the line'
           when cardinality(d.file_hashes) > 0 and exists (select 1 from public.income_documents p where p.user_id = d.user_id and p.id <> d.id and p.created_at < d.created_at and p.file_hashes @> d.file_hashes) then 'same file as before'
           when d.analyzed_at - d.created_at > interval '20 hours' and q.asked > 0 then 'waited too long'
           when q.failed > 0 then 'Claude could not'
           when q.asked > 0 then 'asked, answered by other'
           else 'never in the line' end as way
    from d cross join lateral (select count(*) as asked, count(*) filter (where c.status = 'failed') as failed from public.claude_line c
                                where c.asked_at between d.created_at - interval '1 minute' and d.created_at + interval '15 minutes') q
)
select (select since from line) as line_since, (select at from sw) as switched, (select value from sw) as reader_now,
       case when created_at > now() - interval '7 days' then 'last 7 days' else '8 to 14 days ago' end as week, era, model, way, count(*) as papers,
       count(*) filter (where decision = 'approved' and decided_by like 'auto%') as auto_yes,
       round((percentile_cont(0.5) within group (order by extract(epoch from analyzed_at - created_at)) / 3600)::numeric, 1) as hours_median,
       round((max(extract(epoch from analyzed_at - created_at)) / 3600)::numeric, 1) as hours_max
  from w group by 4, 5, 6, 7 order by 4 desc, 5, 8 desc;

-- How long a question waits for Claude, by the hour it was asked in Manila: what people would wait if the automatic yes waited for the batch.
-- select extract(hour from asked_at at time zone 'Asia/Manila') as hour, count(*) as questions, count(*) filter (where status = 'failed') as failed,
--        round((percentile_cont(0.5) within group (order by extract(epoch from answered_at - asked_at)) / 3600)::numeric, 1) as hours_median,
--        round((percentile_cont(0.9) within group (order by extract(epoch from answered_at - asked_at)) / 3600)::numeric, 1) as hours_90
--   from public.claude_line where asked_at > now() - interval '14 days' and feature like 'income%' group by 1 order by 1;
