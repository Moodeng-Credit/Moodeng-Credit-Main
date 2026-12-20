-- Messenger with no SendPulse at all (George, 2026-12-20: "i dont want to use sendpulse anymore").
-- WhatsApp and TikTok are NOT touched: they stay on SendPulse.
--
-- Before this, every Messenger send still asked SendPulse about the person first (unsubscribed? disabled? when
-- did they last write?), the Confirm-Facebook link carried a SendPulse flow id, and a few helpers read
-- SendPulse's chat log. With the switch below on, all of that comes from our own tables and from Meta.
--
-- Switch: telegram_bot_settings.messenger_no_sendpulse
--   'off'  (default) nothing changes.
--   'test' only for a person whose accounts are all test accounts (and, for the link, a signed-in test account).
--   'on'   everyone: no Messenger code path calls SendPulse.
-- See supabase/functions/_shared/messengerOwnOnly.ts.
--
-- OUR OWN RECORD OF A PERSON (public.messenger_contacts, one row per id we know them under):
--   last_seen_at    when they last wrote to us or tapped a button (Meta's 24-hour rule counts from here)
--   stopped_at      NEW: our own stop flag. They asked for no more messages ("/stop"), or SendPulse held them as
--                   unsubscribed when we copied its list. It holds until they next write to us (last_seen_at
--                   later than stopped_at), which is how SendPulse treated an unsubscribe too.
--   last_out_at     NEW: when the Page last sent them anything (from Meta's message_echoes).
--   team_typed_at   NEW: when a person on the team last typed to them in Meta's Page inbox (an echo that did
--                   not come from our own app). The booking and proof-of-income bots step aside after it.
-- /ghost stays what it is: users.ghosted_at. A ghosted person gets nothing, whatever they write.

insert into public.telegram_bot_settings (key, value) values ('messenger_no_sendpulse', 'off')
on conflict (key) do nothing;

alter table public.messenger_contacts
   add column if not exists stopped_at timestamptz,
   add column if not exists stopped_reason text,
   add column if not exists last_out_at timestamptz,
   add column if not exists team_typed_at timestamptz;
comment on column public.messenger_contacts.stopped_at is
   'Our own stop flag: no Messenger messages while last_seen_at is not later than this. Set by /stop, or copied from SendPulse (unsubscribed / disabled) before SendPulse was removed.';
comment on column public.messenger_contacts.stopped_reason is 'Why stopped_at was set: typed_stop, sendpulse_unsubscribed, sendpulse_disabled.';
comment on column public.messenger_contacts.last_out_at is 'When the Page last sent this person a message, by any hand (Meta message_echoes). Null until echoes are subscribed.';
comment on column public.messenger_contacts.team_typed_at is 'When someone on the team last typed to this person in the Page inbox (an echo not sent by our own app).';

-- Everything a send needs to know about one person, from our own tables, in one call. p_id is the id on file
-- (users.messenger_psid: a SendPulse contact id, or the Facebook PSID). Rows for the same person under their
-- PSID count too, so a message that was filed under the other id is not lost.
create or replace function public.messenger_own_contact(p_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
   v_psid text;
   v_accounts int;
   v_all_test boolean;
   v_ghosted boolean;
   v_name text;
   v_seen timestamptz;
   v_stopped timestamptz;
   v_out timestamptz;
   v_typed timestamptz;
   v_contact_name text;
begin
   if nullif(btrim(coalesce(p_id, '')), '') is null then
      return null;
   end if;
   -- An id on file that is all digits IS the Facebook id (someone who only ever reached our own app).
   v_psid := coalesce(public.messenger_psid_for(p_id), case when p_id ~ '^[0-9]{5,25}$' and p_id <> '1148756028310286' then p_id end);

   select count(*), coalesce(bool_and(coalesce(u.is_test, false)), false), coalesce(bool_or(u.ghosted_at is not null), false),
          (array_agg(u.facebook_name order by u.messenger_verified_at desc nulls last) filter (where nullif(btrim(u.facebook_name), '') is not null))[1]
     into v_accounts, v_all_test, v_ghosted, v_name
     from public.users u
    where u.messenger_psid = p_id;

   select max(c.last_seen_at), max(c.stopped_at), max(c.last_out_at), max(c.team_typed_at),
          (array_agg(c.facebook_name order by c.last_seen_at desc) filter (where nullif(btrim(c.facebook_name), '') is not null))[1]
     into v_seen, v_stopped, v_out, v_typed, v_contact_name
     from public.messenger_contacts c
    where c.contact_id = p_id or (v_psid is not null and c.contact_id = v_psid);

   return jsonb_build_object(
      'psid', v_psid,
      'accounts', v_accounts,
      'all_test', v_all_test,
      'ghosted', v_ghosted,
      'facebook_name', coalesce(v_name, v_contact_name),
      'last_seen_at', v_seen,
      'stopped_at', v_stopped,
      'last_out_at', v_out,
      'team_typed_at', v_typed);
end;
$$;
revoke all on function public.messenger_own_contact(text) from public, anon, authenticated;
grant execute on function public.messenger_own_contact(text) to service_role;

-- A button tap or a link tap counts as "they were here" for Meta's 24-hour rule, but it is not a message: it
-- moves last_seen_at forward and nothing else. Creates the row for someone we have never seen.
create or replace function public.messenger_contact_touch(p_contact_id text, p_at timestamptz default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
   v_at timestamptz := least(coalesce(p_at, now()), now());
begin
   if nullif(btrim(coalesce(p_contact_id, '')), '') is null then
      return;
   end if;
   insert into public.messenger_contacts (contact_id, first_seen_at, last_seen_at, message_count)
   values (p_contact_id, v_at, v_at, 0)
   on conflict (contact_id) do update
      set last_seen_at = greatest(public.messenger_contacts.last_seen_at, excluded.last_seen_at);
end;
$$;
revoke all on function public.messenger_contact_touch(text, timestamptz) from public, anon, authenticated;
grant execute on function public.messenger_contact_touch(text, timestamptz) to service_role;

-- Set our own stop flag for one id. Always "from now": it holds until they next write to us.
create or replace function public.messenger_stop_set(p_contact_id text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
   if nullif(btrim(coalesce(p_contact_id, '')), '') is null then
      return;
   end if;
   insert into public.messenger_contacts (contact_id, first_seen_at, last_seen_at, message_count, stopped_at, stopped_reason)
   values (p_contact_id, now(), now(), 0, now(), p_reason)
   on conflict (contact_id) do update
      set stopped_at = now(), stopped_reason = excluded.stopped_reason;
end;
$$;
revoke all on function public.messenger_stop_set(text, text) from public, anon, authenticated;
grant execute on function public.messenger_stop_set(text, text) to service_role;

-- One echo from Meta: the Page sent this person a message. p_typed = it did not come from our own app, so a
-- person typed it (Page inbox, Business Suite). Only updates rows we already hold, like messenger_read_seen.
-- The first echo ever also records when echoes began (messenger_echoes_since): before that day we cannot tell
-- whether the team typed to someone, and the bots stay on the careful side.
create or replace function public.messenger_echo_seen(p_psid text, p_at timestamptz, p_typed boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
   v_at timestamptz := least(coalesce(p_at, now()), now());
   v_contact text;
   v_ids text[];
   v_moved int;
begin
   if p_psid is null or p_psid !~ '^[0-9]{5,25}$' or p_psid = '1148756028310286' then
      return 'unknown';
   end if;
   insert into public.telegram_bot_settings (key, value) values ('messenger_echoes_since', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
   on conflict (key) do nothing;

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

   update public.messenger_contacts c
      set last_out_at = greatest(coalesce(c.last_out_at, v_at), v_at),
          team_typed_at = case when coalesce(p_typed, false) then greatest(coalesce(c.team_typed_at, v_at), v_at) else c.team_typed_at end
    where c.contact_id = any(v_ids);
   get diagnostics v_moved = row_count;
   return case when v_moved > 0 then 'saved' else 'unknown' end;
end;
$$;
revoke all on function public.messenger_echo_seen(text, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.messenger_echo_seen(text, timestamptz, boolean) to service_role;

-- For the website: which Confirm-Facebook link to build.
--   'sendpulse'  the old link, m.me/<page>?ref=<SendPulse flow id>__mdng_code=<code>
--   'own'        m.me/<page>?ref=<code>, read by our own app (no flow id)
-- Our own app reads the code out of BOTH forms, so a link built before the switch still works after it.
create or replace function public.messenger_link_style()
returns text
language sql
stable
security definer
set search_path = ''
as $$
   select case
      when s.mode = 'on' then 'own'
      when s.mode = 'test' and exists (select 1 from public.users u where u.id = auth.uid() and coalesce(u.is_test, false)) then 'own'
      else 'sendpulse'
   end
   from (
      select lower(btrim(replace(coalesce((select value from public.telegram_bot_settings where key = 'messenger_no_sendpulse'), 'off'), '"', ''))) as mode
   ) s;
$$;
revoke all on function public.messenger_link_style() from public;
grant execute on function public.messenger_link_style() to anon, authenticated, service_role;
