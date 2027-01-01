-- Messages on Messenger in the last 7 days: how many posts they were, and how many cards they would be. Read only, no names, works before the
-- migration too. We only know when the team LAST answered somebody, so the cards are a range:
--   cards_least   a new card only after that last answer
--   cards_most    somebody answered in every pause of more than an hour
-- cards_likely    somebody answered in every pause of more than 12 hours (how a "New Messenger chat" is counted today)
-- open_now        people whose last message is newer than our last answer: the cards that would stand open
with m as (
  select c.messenger_contact_id as contact, m.created_at as at, k.team_typed_at as typed, lag(m.created_at) over (partition by c.id order by m.created_at) as prev
    from public.widget_messages m join public.widget_conversations c on c.id = m.conversation_id
    left join public.messenger_contacts k on k.contact_id = c.messenger_contact_id
   where c.channel = 'messenger' and m.sender = 'visitor' and m.created_at > now() - interval '7 days')
select count(*) as posts, count(distinct contact) as people,
       count(*) filter (where prev is null or (typed > prev and typed <= at)) as cards_least,
       count(*) filter (where prev is null or at - prev > interval '12 hours') as cards_likely,
       count(*) filter (where prev is null or at - prev > interval '1 hour') as cards_most,
       (select count(*) from (select contact, max(at) as last, max(typed) as typed from m group by contact) x where x.typed is null or x.typed < x.last) as open_now
  from m;
-- Once it is on: cards and how they ended.
-- select state, count(*), round(avg(extract(epoch from close_at - created_at) / 60)) as minutes from public.admin_message_refs where kind = 'reply_wait' group by 1;
-- select count(*) filter (where posting_at is not null) as stuck_while_sending, max(n) as most_on_one_card from public.reply_cards;
