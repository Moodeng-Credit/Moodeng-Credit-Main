-- Who read our last Messenger message and has not written back (George, 2026-12-20).
--
-- Until now we could not tell: our own Meta app did not ask Meta for read events, and the webhook threw them
-- away. Meta's `message_reads` event carries the person's Page-scoped id (PSID) and a WATERMARK: a time, meaning
-- "everything the Page sent up to here was read". It is not a receipt per message, it cannot be asked for
-- afterwards, and it only arrives once the Page subscription includes `message_reads` (admin-messenger, action
-- menu_subscribe, run by hand). So this only knows about reads from the day that is turned on.
--
-- What this adds:
--   messenger_contacts.last_read_at       the newest watermark for that contact (never moves backwards)
--   messenger_contacts.read_event_at      when Meta says that read happened
--   messenger_contacts.read_received_at   when we received it
--   public.messenger_read_seen(...)       the only writer, called by sendpulse-events (service role)
--   app_private.messenger_last_out(...)   our newest outgoing Messenger message WE HAVE A TIME FOR, per borrower
--   app_private.messenger_read_states(..) / app_private.messenger_read_state(p_user_id)   the state, see the rule
--   public.admin_messenger_read_states()  the same list for the admin screen, admins only
--
-- THE RULE (app_private.messenger_read_state_of):
--   unknown        we have no time for any message of ours to them; or our last message is from before read
--                  marks were turned on and no mark covers it; or we do not know their PSID, so a read could
--                  never be matched to them
--   replied        they wrote to us after our last message
--   read_no_reply  last_read_at >= last_out_at, and nothing from them after last_out_at
--   not_read       none of the above: sent after read marks were turned on, no mark covers it yet
--
-- WHICH OUTGOING MESSAGES HAVE A TIME (app_private.messenger_last_out lists them). Our send function
-- (sendMessengerMessage) keeps no log, so only messages whose own table records "sent on Messenger at" count:
-- repay reminders, check-ins, asks for papers, pre-screening questions and nudges, campaigns, the team's replies
-- from the ticket and from Admin. NO recorded time: every call message (booked, moved, reminders), the loan
-- notices (funded, due, overdue: their row does not say which channel), approved / rejected, almost all bot
-- replies, and anything typed by hand in Meta's Page inbox. So last_out_at can be older than our real last
-- message, and for a borrower who only ever got such messages the state is `unknown`.

alter table public.messenger_contacts
   add column if not exists last_read_at timestamptz,
   add column if not exists read_event_at timestamptz,
   add column if not exists read_received_at timestamptz;
comment on column public.messenger_contacts.last_read_at is
   'Meta read watermark: everything the Page sent up to this time was read by this person. Only moves forward. Null until a read event arrives (needs the message_reads subscription).';
comment on column public.messenger_contacts.read_event_at is 'When Meta says the newest read happened (the event''s own timestamp).';
comment on column public.messenger_contacts.read_received_at is 'When our webhook received the newest read watermark.';

-- One read event from Meta. Only ever updates contacts we already hold: the PSID's own row, the SendPulse
-- contact it is logged under, and the id on file of an account linked to that PSID. Never creates a row, never
-- touches last_seen_at or message_count (a read is not a message). 'saved' = the mark moved forward,
-- 'unchanged' = not newer than what we hold, 'unknown' = nobody we know.
create or replace function public.messenger_read_seen(p_psid text, p_watermark timestamptz, p_event_at timestamptz default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
   v_mark timestamptz := least(p_watermark, now());
   v_event timestamptz := least(coalesce(p_event_at, now()), now());
   v_contact text;
   v_ids text[];
   v_known int;
   v_moved int;
begin
   if p_psid is null or p_psid !~ '^[0-9]{5,25}$' or p_psid = '1148756028310286' or p_watermark is null then
      return 'unknown';
   end if;
   v_contact := public.messenger_contact_for_psid(p_psid);
   select array_agg(distinct x.id) into v_ids
     from (
        select p_psid as id
        union all select v_contact
        union all
        select u.messenger_psid
          from public.messenger_meta_links l
          join public.users u on u.id = l.user_id
         where l.meta_psid = p_psid
     ) x
    where x.id is not null;

   select count(*) into v_known from public.messenger_contacts c where c.contact_id = any(v_ids);
   if v_known = 0 then
      return 'unknown';
   end if;

   update public.messenger_contacts c
      set last_read_at = v_mark,
          read_event_at = v_event,
          read_received_at = now()
    where c.contact_id = any(v_ids)
      and (c.last_read_at is null or c.last_read_at < v_mark);
   get diagnostics v_moved = row_count;
   if v_moved = 0 then
      return 'unchanged';
   end if;

   -- The day read marks started arriving: a message of ours from before it can't be called "not read".
   insert into public.telegram_bot_settings (key, value)
   values ('messenger_reads_since', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
   on conflict (key) do nothing;
   return 'saved';
end;
$$;
revoke all on function public.messenger_read_seen(text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.messenger_read_seen(text, timestamptz, timestamptz) to service_role;

-- When the first read mark ever reached us, or null while read marks are not turned on.
create or replace function app_private.messenger_reads_since()
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
   v text;
begin
   select s.value into v from public.telegram_bot_settings s where s.key = 'messenger_reads_since';
   if v is null or btrim(v, ' "') = '' then
      return null;
   end if;
   return btrim(v, ' "')::timestamptz;
exception when others then
   return null;
end;
$$;
revoke all on function app_private.messenger_reads_since() from public, anon, authenticated;

-- The rule, on its own so it can be read and tested in one place.
create or replace function app_private.messenger_read_state_of(
   p_last_out timestamptz,
   p_last_read timestamptz,
   p_last_in timestamptz,
   p_reads_since timestamptz,
   p_psid_known boolean
)
returns text
language sql
immutable
set search_path = ''
as $$
   select case
      when p_last_out is null then 'unknown'
      when p_last_in is not null and p_last_in > p_last_out then 'replied'
      when p_last_read is not null and p_last_read >= p_last_out then 'read_no_reply'
      when p_reads_since is null or p_last_out < p_reads_since or not coalesce(p_psid_known, false) then 'unknown'
      else 'not_read'
   end;
$$;
revoke all on function app_private.messenger_read_state_of(timestamptz, timestamptz, timestamptz, timestamptz, boolean) from public, anon, authenticated;

-- Our newest outgoing Messenger message we have a time for, per borrower (all borrowers when p_user_ids is null).
-- Only rows whose own sending code says "this went out on Messenger" (checked in supabase/functions, 2026-12-20):
--   messenger_reminder_sends   repay reminders (the approved template), status 'sent'
--   cashout_checkins           "did your money arrive?" and its next-day message, on Messenger, 'sent'
--   wallet_arrivals            "your money is in your wallet", channel 'messenger', status 'sent'
--   repay_check_ins            "is everything okay?" after an early repayment (Messenger only, row made after the send)
--   loan_notifications         only 'early_repay_play' (Messenger only); every other type does not say which channel
--   income_documents           questions_told_at: "questions about your paper wait on the website"
--   pre_screenings             the follow-up questions; the book-your-call nudge and the remind-me-later message
--                              when their result names Messenger
--   users                      the finish-pre-screening nudge, when its result names Messenger
--   proof_requests             the link asking for papers, when 'Messenger' is in sent_via
--   signup_no_papers_steps     the day 2 / day 5 reminders and the turn-down, when 'Messenger' is in ways
--   locked_pdfs                "what is the PDF password?" (asked_at is cleared when the send fails)
--   wrong_network_funds        "we found the money you sent on the wrong network"
--   admin_campaign_sends, admin_automation_sends   campaigns and automations, channel 'messenger', status 'sent'
--   admin_audit_logs           a message a team member typed with "Message on Messenger" in Admin
--   widget_messages            the team's replies from the Discord ticket on a Messenger ticket, stamped
--                              channel_delivered_at when Messenger took them. NOT the automatic first reply
--                              ('system'): it goes out seconds after THEIR message, so counting it would list
--                              people who wrote to us and are waiting on us as "read, no reply".
-- Times are ours, not Meta's: some rows are stamped just before the send, some just after it returned.
create or replace function app_private.messenger_last_out(p_user_ids uuid[] default null)
returns table (user_id uuid, last_out_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
   select o.user_id, max(o.out_at)
     from (
        select s.user_id, s.sent_at as out_at
          from public.messenger_reminder_sends s
         where s.status = 'sent'
        union all
        select c.user_id, c.sent_at
          from public.cashout_checkins c
         where c.channel = 'messenger' and c.status = 'sent'
        union all
        select c.user_id, c.extras_sent_at
          from public.cashout_checkins c
         where c.extras_status = 'sent'
        union all
        select a.user_id, a.sent_at
          from public.wallet_arrivals a
         where a.channel = 'messenger' and a.status = 'sent'
        union all
        select r.user_id, r.sent_at
          from public.repay_check_ins r
        union all
        select n.user_id, n.email_sent_at
          from public.loan_notifications n
         where n.notification_type::text = 'early_repay_play'
        union all
        select d.user_id, d.questions_told_at
          from public.income_documents d
        union all
        select p.user_id, p.followup_sent_at
          from public.pre_screenings p
        union all
        select p.user_id, p.book_nudged_at
          from public.pre_screenings p
         where p.book_nudge_result like '%Messenger%'
        union all
        select p.user_id, p.intake_reminded_at
          from public.pre_screenings p
         where p.intake_remind_result = 'sent'
        union all
        select u.id, u.prescreen_start_nudged_at
          from public.users u
         where u.prescreen_start_nudge_result like '%Messenger%'
        union all
        select q.user_id, q.sent_at
          from public.proof_requests q
         where 'Messenger' = any(q.sent_via)
        union all
        select n.user_id, n.sent_at
          from public.signup_no_papers_steps n
         where 'Messenger' = any(n.ways)
        union all
        select k.user_id, k.asked_at
          from public.locked_pdfs k
        union all
        select f.user_id, f.user_notified_at
          from public.wrong_network_funds f
        union all
        select g.user_id, g.created_at
          from public.admin_campaign_sends g
         where g.channel = 'messenger' and g.status = 'sent'
        union all
        select g.user_id, g.created_at
          from public.admin_automation_sends g
         where g.channel = 'messenger' and g.status = 'sent'
        union all
        select l.target_user_id, l.created_at
          from public.admin_audit_logs l
         where l.action = 'messenger_message_sent'
        union all
        select u.id, m.channel_delivered_at
          from public.widget_messages m
          join public.widget_conversations w on w.id = m.conversation_id
          join public.users u on u.messenger_psid = w.messenger_contact_id
         where w.channel = 'messenger'
           and m.sender = 'agent'
           and m.channel_error is null
     ) o
    where o.user_id is not null
      and o.out_at is not null
      and (p_user_ids is null or o.user_id = any(p_user_ids))
    group by o.user_id;
$$;
revoke all on function app_private.messenger_last_out(uuid[]) from public, anon, authenticated;

-- The state for borrowers with Messenger connected (all of them when p_user_ids is null).
create or replace function app_private.messenger_read_states(p_user_ids uuid[] default null)
returns table (user_id uuid, last_out_at timestamptz, last_read_at timestamptz, last_in_at timestamptz, state text)
language sql
stable
security definer
set search_path = ''
as $$
   with who as (
      select u.id, u.messenger_psid, l.meta_psid
        from public.users u
        left join public.messenger_meta_links l on l.user_id = u.id
       where u.messenger_psid is not null
         and u.messenger_verified_at is not null
         and coalesce(u.user_role::text, '') <> 'lender'
         and (p_user_ids is null or u.id = any(p_user_ids))
   ),
   facts as (
      select w.id,
             o.last_out_at,
             -- A person can be held under two ids (SendPulse contact id, PSID): the newest mark of either.
             (select max(c.last_read_at)
                from public.messenger_contacts c
               where c.contact_id in (w.messenger_psid, w.meta_psid) or c.user_id = w.id) as last_read_at,
             -- Messages only: subscribes and language picks are not an answer.
             greatest(
                (select max(e.occurred_at) from public.messenger_contact_events e where e.user_id = w.id and e.kind = 'message'),
                (select max(e.occurred_at) from public.messenger_contact_events e where e.contact_id = w.messenger_psid and e.kind = 'message')
             ) as last_in_at,
             (w.meta_psid is not null or private.messenger_meta_psid(w.messenger_psid) is not null) as psid_known
        from who w
        left join app_private.messenger_last_out(p_user_ids) o on o.user_id = w.id
   )
   select f.id, f.last_out_at, f.last_read_at, f.last_in_at,
          app_private.messenger_read_state_of(f.last_out_at, f.last_read_at, f.last_in_at, app_private.messenger_reads_since(), f.psid_known)
     from facts f;
$$;
revoke all on function app_private.messenger_read_states(uuid[]) from public, anon, authenticated;

-- One borrower (for the follow-up helper board, later). No row when they have no Messenger connected.
create or replace function app_private.messenger_read_state(p_user_id uuid)
returns table (last_out_at timestamptz, last_read_at timestamptz, last_in_at timestamptz, state text)
language sql
stable
security definer
set search_path = ''
as $$
   select s.last_out_at, s.last_read_at, s.last_in_at, s.state
     from app_private.messenger_read_states(array[p_user_id]) s;
$$;
revoke all on function app_private.messenger_read_state(uuid) from public, anon, authenticated;

-- The admin screen (Borrower contacts → "Read, no reply"). The people to act on come first, so a row limit on
-- the way out never cuts them.
create or replace function public.admin_messenger_read_states()
returns table (user_id uuid, last_out_at timestamptz, last_read_at timestamptz, last_in_at timestamptz, state text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
   if not app_private.is_moodeng_admin() then
      raise exception 'admins only' using errcode = '42501';
   end if;
   return query
      select s.user_id, s.last_out_at, s.last_read_at, s.last_in_at, s.state
        from app_private.messenger_read_states(null) s
       order by case s.state when 'read_no_reply' then 0 when 'not_read' then 1 when 'replied' then 2 else 3 end,
                s.last_read_at desc nulls last,
                s.last_out_at desc nulls last;
end;
$$;
revoke all on function public.admin_messenger_read_states() from public, anon;
grant execute on function public.admin_messenger_read_states() to authenticated;
