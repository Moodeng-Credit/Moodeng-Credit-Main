-- The same Messenger message is not sent again to somebody who has said nothing since.
--
-- George, 2026-12-30: "the system should be able to figure out if the person has already gotten the same message on Messenger
-- already". Until now each job looked after its own repeats, and nothing knew what any other one had sent.
--
-- THE SAME, INTO SILENCE = a message with the same fingerprint went to this person less than 23 hours ago, and they have not
-- written or tapped anything since. (23 and not 24: a daily job may run a minute early.)
--
-- Every send asks messenger_same_claim first (_shared/sameMessage.ts). What happens to a repeat depends on its kind:
--   answers   it answers something they did, also on the website, which Messenger can't see: always sent
--   team      a person of the team pressed or typed it: always sent
--   noise     a repeat is only noise ("Thanks for sending it!"): held back with the switch on 'watch' or 'on'
--   auto      everything else: only marked with 'watch', held back with 'on'
-- Each send leaves one row: who, a fingerprint, when, the kind, which sender. NEVER the words. A person's rows older than 7 days go away with
-- their next message.
--
-- Switch: telegram_bot_settings.messenger_no_repeat = off | watch | on. It starts on 'watch'. 'off' or no row = nothing is
-- looked at or written down. Nothing here sends a message. Safe to run again: it never moves a switch that is there.
--
-- ROLLBACK: set the switch to 'off' (enough by itself: the functions then answer 'send'), or
-- drop function public.messenger_same_claim(text, text, text, text), public.messenger_same_release(text, text); drop table public.messenger_sent;

create table if not exists public.messenger_sent (
  id bigint generated always as identity primary key,
  person text not null,
  hash text not null,
  at timestamptz not null default now(),
  kind text not null check (kind in ('answers', 'team', 'noise', 'auto')),
  held boolean not null default false,
  would_hold boolean not null default false,
  label text
);
create index if not exists messenger_sent_person_idx on public.messenger_sent (person, hash, at desc);
alter table public.messenger_sent enable row level security;
-- The server only: no policies on purpose.
revoke all on public.messenger_sent from public, anon, authenticated;
grant select on public.messenger_sent to service_role;
comment on table public.messenger_sent is 'One row per Messenger message our app sent or held back, so the same one does not go to a silent person twice. Never the words. Written by messenger_same_claim. How to read the watch result (what ''on'' would hold back): count the rows with kind = ''auto'' and would_hold, by label.';
comment on column public.messenger_sent.person is 'Their Facebook id (PSID).';
comment on column public.messenger_sent.hash is 'Fingerprint (SHA-256) of the text, the card and its links, or of the template and its values.';
comment on column public.messenger_sent.kind is 'answers | team | noise | auto: what a repeat of it means (_shared/sameMessage.ts).';
comment on column public.messenger_sent.held is 'It was a repeat and did not go out.';
comment on column public.messenger_sent.label is 'Which sender it was (label in the code, _shared/sameMessage.ts). Null = that one has no name.';
comment on column public.messenger_sent.would_hold is 'It was a repeat and went out all the same, because of its kind or the switch.';

insert into public.telegram_bot_settings (key, value) values ('messenger_no_repeat', 'watch') on conflict (key) do nothing;

-- May this message go out? 'send' = yes. 'same' = it is a repeat: do not send it. 'send_same' = it is a repeat, send it all the
-- same (for the log line).
create or replace function public.messenger_same_claim(p_person text, p_hash text, p_kind text, p_label text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mode text := lower(btrim(replace(coalesce((select s.value from public.telegram_bot_settings s where s.key = 'messenger_no_repeat'), 'off'), '"', '')));
  v_kind text := case when p_kind in ('answers', 'team', 'noise') then p_kind else 'auto' end;
  v_last timestamptz;
  v_seen timestamptz;
  v_same boolean := false;
  v_hold boolean;
begin
  if v_mode not in ('watch', 'on') or nullif(btrim(p_person), '') is null or nullif(btrim(p_hash), '') is null then return 'send'; end if;
  -- Two of the same at the same moment: the second waits here and then sees the first.
  perform pg_advisory_xact_lock(hashtextextended('messenger_same:' || p_person || ':' || p_hash, 0));
  delete from public.messenger_sent m where m.person = p_person and m.at < now() - interval '7 days';

  -- Only one that went out counts. A held one must not start a new 23 hours, or a message tried every hour never goes again.
  select max(m.at) into v_last from public.messenger_sent m
   where m.person = p_person and m.hash = p_hash and not m.held and m.at > now() - interval '23 hours';
  if v_last is not null then
    -- When they last wrote or tapped. It is kept under the id on their account, which for many is the older SendPulse one.
    select max((public.messenger_own_contact(i.id) ->> 'last_seen_at')::timestamptz) into v_seen
      from (select p_person as id
            union select public.messenger_contact_for_psid(p_person)
            union select u.messenger_psid from public.messenger_meta_links l join public.users u on u.id = l.user_id where l.meta_psid = p_person) i
     where i.id is not null;
    v_same := v_seen is null or v_seen <= v_last;
  end if;

  v_hold := v_same and (v_kind = 'noise' or (v_kind = 'auto' and v_mode = 'on'));
  insert into public.messenger_sent (person, hash, kind, held, would_hold, label)
  values (p_person, p_hash, v_kind, v_hold, v_same and not v_hold, nullif(left(btrim(p_label), 60), ''));
  return case when v_hold then 'same' when v_same then 'send_same' else 'send' end;
end;
$$;
revoke all on function public.messenger_same_claim(text, text, text, text) from public, anon, authenticated;
grant execute on function public.messenger_same_claim(text, text, text, text) to service_role;

-- Facebook refused it: it never went out, so it does not count.
create or replace function public.messenger_same_release(p_person text, p_hash text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.messenger_sent m
   where m.id = (select n.id from public.messenger_sent n where n.person = p_person and n.hash = p_hash and not n.held order by n.at desc, n.id desc limit 1);
$$;
revoke all on function public.messenger_same_release(text, text) from public, anon, authenticated;
grant execute on function public.messenger_same_release(text, text) to service_role;
