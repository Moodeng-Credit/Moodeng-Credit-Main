-- Posts of the last 14 days that still ask for someone although the thing is done (round 2 of the team posts, 2027-01-01). READ ONLY: it lists, it
-- edits nothing. For the posts from before 20270102010000_team_posts_close: nothing was kept of them that a program could close.
--
-- "NEEDS YOU · " is put on a post on its way out and is not in team_posts (the log saves the words of the sender). So "still has the mark" here =
-- its first line has a NEEDS YOU rule, and the post was never edited since (an edit takes the mark off).
-- team_posts knows the person, not the paper or the link. "why_done" therefore speaks about the person: nothing of that sort waits for us any more.
-- Posts about nobody we can name, and the reminders of waiting requests, are not in the log at all. The same text twice in a day is one row, and
-- only its last message is listed.
with mark as (
  select t.id, t.user_id, t.chat_id, t.message_id, t.title, t.first_at, t.last_at, t.times, r.label
    from public.team_posts t
    cross join lateral (
      select x.level, x.label from public.team_post_rules x
       where x.active and (x.chat_key is null or exists (select 1 from public.telegram_bot_settings s where s.key = x.chat_key and btrim(s.value, E'" \n\r\t') = t.chat_id))
         and btrim(t.title) ~* x.pattern
       order by x.position, x.id limit 1) r
   where t.last_at > now() - interval '14 days' and t.edited_at is null and t.message_id is not null and r.level = 'act' and t.chat_id like '-%'
     -- Before this moment no post got the mark (the rules were switched on then).
     and t.last_at > '2026-12-30 07:42+07'
     -- Its place is kept: the 10-minute job closes it.
     and not exists (select 1 from public.admin_message_refs a where a.channel = 'telegram' and a.chat_id = t.chat_id and a.message_id = t.message_id::text)
), facts as (
  select m.*, u.loan_access_status::text as access, u.messenger_verified_at, u.is_didit::text as didit, u.video_call_starts_at, u.video_call_outcome::text as outcome,
         exists (select 1 from public.income_documents d where d.user_id = m.user_id and d.decision is null and d.verdict is distinct from 'resend' and d.created_at <= m.last_at) as paper_waits,
         exists (select 1 from public.proof_requests q where q.user_id = m.user_id and q.status = 'submitted') as link_waits,
         exists (select 1 from public.loans l where l.borrower_user_id = m.user_id and l.loan_status::text = 'Requested' and l.funded_at is null and l.on_hold_since is not null) as request_held,
         exists (select 1 from public.messenger_contacts c where c.user_id = m.user_id and c.team_typed_at > m.last_at) as answered
    from mark m join public.users u on u.id = m.user_id
), said as (
  select f.*, case
    when access = 'rejected' then 'turned down'
    when label = 'Facebook accounts not confirmed' or label = 'Facebook chats to match' then case when messenger_verified_at is not null then 'Facebook is connected' end
    when label = 'papers that wait for a yes or no' then case when not paper_waits then 'no paper of theirs waits' end
    when label in ('link reads that wait for a person', 'papers nobody has reviewed', 'papers that need a look', 'answers that wait for a yes or no', 'possible bets to look at')
      then case when not link_waits then 'no link of theirs waits' end
    when label = 'requests with one thing open' then case when not request_held then 'no request of theirs is held' end
    when label in ('people in a call', 'calls to mark') then case when outcome is not null then 'the call is marked' when last_at < now() - interval '3 hours' then 'the call is over' end
    when label in ('help requests', 'cash-outs that need help') then case when answered then 'one of us wrote to them' end
    when label = 'ID checks declined' then case when didit = 'ACTIVE' then 'the ID check is approved' end
  end as why_done from facts f
)
select (select string_agg(s.key, ', ') from public.telegram_bot_settings s where s.key like '%\_chat\_id' and btrim(s.value, E'" \n\r\t') = d.chat_id) as team_group,
       d.chat_id, d.message_id, to_char(d.last_at at time zone 'Asia/Bangkok', 'DD Mon HH24:MI') as bangkok, d.label, d.why_done, d.title, d.user_id
  from said d
 where d.why_done is not null
 order by d.last_at desc;
