-- What team_post_plan WOULD do with the posts of the last 14 days if all nine areas were on. READ ONLY: it changes no setting,
-- counts nothing (p_count false) and sends nothing. Run it on live after 20270102110000_team_post_areas.sql, before an area is on,
-- and again after a change to a rule. About 600 different first lines, some seconds.
--
-- First row = the sum: posts, how many would stand in another group, and "level_changes", which MUST be 0.
-- Then per group: what it has now, what it loses, what it gets. Then one row per (group today → group after, rule).
--   level_today    the rules from before the migration. Something else than level_after = "LOUDER / QUIETER" in `look`
--   look           EDITED = the post was edited later, so its first line is not the one it was sent with: its own rule is not the one shown
--                  no rule = nothing matched: it stays where it is sent
-- Not seen here: whether the post had buttons or was an answer to another post (team_posts does not keep that). Such a card goes only
-- where its buttons work, and an answer stays with its post. So "after" is what the post would do if it was sent on its own.
-- alarms and reports have the same group: the row of that group counts both.
-- To look at one area only: change the list in `areas`.
with areas as (select array['decisions', 'pipeline', 'calls', 'money_in', 'money_out', 'loans_due', 'reply', 'alarms', 'reports'] as list),
began as (select min(created_at) as at from public.team_post_rules where pattern = '^📈 FX today'),
groups as (
  select btrim(value, E'" \n\r\t') as chat,
         string_agg(replace(replace(key, 'area_', ''), '_chat_id', ''), ' + ' order by key) filter (where key like 'area\_%') as area,
         min(key) filter (where key not like 'area\_%') as key
    from public.telegram_bot_settings where key like '%\_chat\_id' group by 1
),
posts as (
  select chat_id, title as line, count(*) as n, sum(times) as sent, bool_or(edited_at is not null) as edited
    from public.team_posts
   where last_at > now() - interval '14 days' and chat_id not like 'discord%'
   group by 1, 2
),
plans as materialized (
  select p.*, public.team_post_plan(p_chat_id => p.chat_id, p_text => p.line, p_count => false, p_can_move => true, p_areas => (select list from areas)) as plan
    from posts p
),
seen as (
  select p.chat_id as now_in, coalesce(p.plan->>'chat', p.chat_id) as after_in, p.plan->>'label' as label, p.plan->>'area' as area,
         coalesce(o.level, 'normal') as level_today, p.plan->>'level' as level_after, p.edited, p.n, p.sent, p.line
    from plans p
    left join lateral (
      select r.level from public.team_post_rules r, began
       where r.active and r.created_at < began.at and p.line ~* r.pattern
         and (r.chat_key is null or exists (select 1 from public.telegram_bot_settings s where s.key = r.chat_key and btrim(s.value, E'" \n\r\t') = p.chat_id))
       order by r.position, r.id limit 1
    ) o on true
),
named as (
  select s.*, coalesce(a.key, s.now_in) || coalesce(' (' || a.area || ')', '') as from_group, coalesce(b.key, s.after_in) || coalesce(' (' || b.area || ')', '') as to_group
    from seen s left join groups a on a.chat = s.now_in left join groups b on b.chat = s.after_in
),
out as (
  select 1 as part, 'ALL' as group_today, null::text as group_after, 'posts that would move: ' || sum(n) filter (where now_in <> after_in) as rule,
         null::text as level_today, null::text as level_after, sum(n) as posts, sum(sent) as times_sent,
         'level_changes: ' || coalesce(sum(n) filter (where level_today <> level_after), 0) as look, null::text as example
    from named
  union all
  select 2, g, null, 'has ' || sum(had) || ', loses ' || sum(lost) || ', gets ' || sum(got), null, null, sum(had) - sum(lost) + sum(got), null, null, null
    from (select from_group as g, n as had, case when now_in <> after_in then n else 0 end as lost, 0 as got from named
          union all select to_group, 0, 0, n from named where now_in <> after_in) x
   group by g
  union all
  select 3, from_group, case when now_in <> after_in then to_group else 'stays' end, label, level_today, level_after, sum(n), sum(sent),
         concat_ws(' · ', case when level_today <> level_after then 'LOUDER / QUIETER' end, case when edited then 'EDITED' end, case when label in ('other posts', 'alarms') then 'no rule' end),
         -- No names: this query may be pasted somewhere.
         left(regexp_replace(min(line), '@[[:alnum:]_.-]+|[0-9]+', '#', 'g'), 24)
    from named group by from_group, to_group, now_in <> after_in, label, level_today, level_after, edited
)
select group_today, group_after, rule, level_today, level_after, posts, times_sent, look, example
  from out order by part, group_today, group_after nulls first, posts desc;
