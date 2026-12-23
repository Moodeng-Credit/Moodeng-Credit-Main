-- Papers a borrower emails to support@ go on their account by themselves (George, 2026-12-23).
--
-- email-inbound notes the email here when its sender is a borrower and it has files; kyc-cross-check
-- (_shared/emailPapers.ts) then fetches it, checks that the sender is real, sorts the files and sends them through the
-- doors that exist already: a proof link for a history or payslip, the loan form's own read for an electric bill or a
-- GScore. Nothing here approves anything.
-- Switch: telegram_bot_settings.email_papers = 'on'. Anything else = off: an email is only a ticket, as before.

create table if not exists public.email_paper_pickups (
  id uuid primary key default gen_random_uuid(),
  -- Resend's id of the received email. One pickup per email, however often the webhook comes.
  email_id text not null unique,
  message_id text,
  user_id uuid not null references public.users(id) on delete cascade,
  status text not null default 'new' check (status in ('new', 'working', 'done', 'nothing', 'not_proven', 'failed')),
  tries int not null default 0,
  started_at timestamptz,
  -- One entry per file: what it was sorted as and where it went. Kept as the work goes, so a second try repeats nothing.
  result jsonb not null default '[]'::jsonb,
  note text,
  created_at timestamptz not null default now(),
  done_at timestamptz
);
create index if not exists email_paper_pickups_user on public.email_paper_pickups (user_id, created_at desc);
create index if not exists email_paper_pickups_open on public.email_paper_pickups (created_at) where status in ('new', 'working');
alter table public.email_paper_pickups enable row level security;
revoke all on public.email_paper_pickups from public, anon, authenticated;
grant all on public.email_paper_pickups to service_role;

create or replace function app_private.email_papers_on() returns boolean
language sql stable security definer set search_path to '' as $$
  select lower(btrim(coalesce((select s.value from public.telegram_bot_settings s where s.key = 'email_papers'), 'off'))) = 'on';
$$;
revoke all on function app_private.email_papers_on() from public, anon, authenticated;

-- The one borrower account this address belongs to, or null. Only a confirmed address, only when it is the only one
-- (the same Gmail box written with dots counts as the same), and never the team, a lender, a test account or somebody
-- we turned down.
create or replace function public.email_paper_owner(p_email text) returns uuid
language sql stable security definer set search_path to '' as $$
  with box as (
    select a.id, lower(btrim(a.email)) = lower(btrim(p_email)) as exact
    from auth.users a
    where a.deleted_at is null and a.email_confirmed_at is not null
      and app_private.canonical_email(btrim(a.email)) = app_private.canonical_email(btrim(p_email))
  )
  select b.id
  from box b
  join public.users u on u.id = b.id
  where b.exact and (select count(*) from box) = 1
    and u.user_role = 'borrower'
    and not coalesce(u.is_test, false)
    and u.market is distinct from 'ID'
    and public.email_proven(b.id)
    and app_private.send_link_owner_open(b.id)
    and not exists (select 1 from public.admin_users a where a.user_id = b.id);
$$;
revoke all on function public.email_paper_owner(text) from public, anon, authenticated;
grant execute on function public.email_paper_owner(text) to service_role;

-- An email with files came from this borrower: note it and start. Null = not picked up (off, or over 5 in a day).
create or replace function public.email_papers_note(p_email_id text, p_message_id text, p_user uuid) returns uuid
language plpgsql security definer set search_path to '' as $$
declare
  v_id uuid;
begin
  if not app_private.email_papers_on() or coalesce(btrim(p_email_id), '') = '' or p_user is null then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('email_papers:' || p_user::text, 0));
  select k.id into v_id from public.email_paper_pickups k where k.email_id = p_email_id;
  if found then return v_id; end if;
  if (select count(*) from public.email_paper_pickups k where k.user_id = p_user and k.created_at > now() - interval '1 day') >= 5 then
    return null;
  end if;
  insert into public.email_paper_pickups (email_id, message_id, user_id) values (p_email_id, p_message_id, p_user) returning id into v_id;
  perform app_private.proof_request_call('email_papers', v_id);
  return v_id;
end;
$$;
revoke all on function public.email_papers_note(text, text, uuid) from public, anon, authenticated;
grant execute on function public.email_papers_note(text, text, uuid) to service_role;

-- Take one pickup to work on. Null = somebody has it, or it is finished. Three tries, then `give_up`.
create or replace function public.email_papers_claim(p_id uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  k public.email_paper_pickups;
begin
  select * into k from public.email_paper_pickups where id = p_id for update;
  if not found or k.status not in ('new', 'working') then return null; end if;
  if k.status = 'working' and k.started_at > now() - interval '4 minutes' then return null; end if;
  if k.tries >= 3 then
    update public.email_paper_pickups set status = 'failed', done_at = now() where id = p_id;
    return to_jsonb(k) || jsonb_build_object('give_up', true);
  end if;
  update public.email_paper_pickups set status = 'working', tries = tries + 1, started_at = now() where id = p_id returning * into k;
  return to_jsonb(k) || jsonb_build_object('give_up', false);
end;
$$;
revoke all on function public.email_papers_claim(uuid) from public, anon, authenticated;
grant execute on function public.email_papers_claim(uuid) to service_role;

-- Every 5 minutes: the ones that did not finish. No call goes out when there are none.
create or replace function app_private.email_papers_retry() returns void
language plpgsql security definer set search_path to '' as $$
declare
  k record;
begin
  if not app_private.email_papers_on() then return; end if;
  for k in
    select id from public.email_paper_pickups
    where (status = 'new' and created_at < now() - interval '4 minutes')
       or (status = 'working' and started_at < now() - interval '4 minutes')
    order by created_at limit 5
  loop
    perform app_private.proof_request_call('email_papers', k.id);
  end loop;
end;
$$;
revoke all on function app_private.email_papers_retry() from public, anon, authenticated;

do $do$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('email-papers-retry', '3-59/5 * * * *', 'select app_private.email_papers_retry()');
  end if;
end;
$do$;

-- The rules map shows whether it is on.
do $do$
declare
  d text := pg_get_functiondef('public.admin_rules_map(uuid[])'::regprocedure);
begin
  if position('''email_papers''' in d) = 0 then
    if position('''garbled_words'')' in d) = 0 then raise exception 'admin_rules_map changed: add email_papers by hand'; end if;
    execute replace(d, '''garbled_words'')', '''garbled_words'', ''email_papers'')');
  end if;
end;
$do$;
