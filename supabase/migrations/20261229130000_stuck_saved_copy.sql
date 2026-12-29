-- Stuck people opens with the last answer, which is here at once, and then gets a new one.
-- RUN AFTER 20261229110000_stuck_list_once.sql. Nothing that exists is changed: one table and two functions are new.
--
-- Until now the page waited while the database worked out everybody again (George, 2026-12-29: "11 seconds is way too long").
-- 1. app_private.stuck_saved: the last answer, one row. Only the two functions below read or write it.
-- 2. public.admin_stuck_now(p_fresh): a new answer (what public.admin_stuck_page gives), saved on the way. Two people who open the
--    page together wait for one answer. p_fresh = one that is worked out after this call: the Refresh button, and after a decision.
-- 3. public.admin_stuck_saved(): the last answer, not older than a day, for the seconds until the new one is there. Who got a yes or
--    a no, had their call marked, was asked for papers or was written to since is never shown as they were: the last 8 of them are
--    read again, more than that are left out until the new answer.
-- Nothing runs by itself: only an admin who opens the page makes a new answer.
--
-- ROLLBACK (the page then waits for the list again, by itself):
--   drop function if exists public.admin_stuck_saved();
--   drop function if exists public.admin_stuck_now(boolean);
--   drop table if exists app_private.stuck_saved;
--   notify pgrst, 'reload schema';

do $$ begin
  if to_regprocedure('public.admin_stuck_page(integer)') is null then raise exception 'Run 20261229110000 first'; end if;
end $$;

create table if not exists app_private.stuck_saved (
  only_one boolean primary key default true check (only_one),
  at timestamptz not null,
  people jsonb not null
);
alter table app_private.stuck_saved enable row level security;
revoke all on table app_private.stuck_saved from public, anon, authenticated, service_role;
comment on table app_private.stuck_saved is 'The last answer of public.admin_stuck_now: who is stuck, for Admin → Stuck people. One row, written over each time. Real people: read it only with public.admin_stuck_saved.';

create or replace function public.admin_stuck_now(p_fresh boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = '' set statement_timeout = '25s' as $$
declare
  -- An answer that somebody else asked for a moment ago is good enough, but never one from before a Refresh or a decision.
  v_since timestamptz := case when coalesce(p_fresh, false) then now() else now() - interval '20 seconds' end;
  v_at timestamptz;
  v_people jsonb;
begin
  if coalesce((select auth.role()), '') <> 'service_role' and not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  -- One at a time: the second one waits, and takes what the first one saved.
  perform pg_advisory_xact_lock(hashtextextended('app_private.stuck_saved', 0));
  select s.at, s.people into v_at, v_people from app_private.stuck_saved s where s.at >= v_since;
  if v_at is null then
    v_at := clock_timestamp();
    v_people := app_private.stuck_rows(45, null, 'page');
    insert into app_private.stuck_saved as s (at, people) values (v_at, v_people)
      on conflict (only_one) do update set at = excluded.at, people = excluded.people;
  end if;
  return jsonb_build_object('age_s', round(extract(epoch from clock_timestamp() - v_at)), 'people', v_people);
end;
$$;

create or replace function public.admin_stuck_saved() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_at timestamptz;
  v_people jsonb;
  v_changed uuid[];
  v_new jsonb := '[]'::jsonb;
begin
  if coalesce((select auth.role()), '') <> 'service_role' and not private.current_user_is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  select s.at, s.people into v_at, v_people from app_private.stuck_saved s where s.at > now() - interval '24 hours';
  if v_at is null then return null; end if;
  -- What was decided or sent since, the last one first. A no on the account itself has no time of its own: any
  -- change to it since counts, but only for who is in this copy. Others were turned down long ago.
  select array_agg(x.user_id order by x.at desc) into v_changed from (
    select y.user_id, max(y.at) as at from (
      select s.user_id, s.team_decided_at as at from public.pre_screenings s where s.team_decided_at >= v_at
      union all select u.id, u.updated_at from public.users u
                 where u.updated_at >= v_at and (u.loan_access_approved_at >= v_at or u.video_call_outcome_at >= v_at
                   or (u.loan_access_status::text = 'rejected' and v_people @> jsonb_build_array(jsonb_build_object('user_id', u.id))))
      union all select k.user_id, greatest(k.created_at, k.sent_at, k.reviewed_at) from public.proof_requests k
                 where k.created_at >= v_at or k.sent_at >= v_at or k.reviewed_at >= v_at
      union all select r.user_id, r.decided_at from public.loan_access_requests r where r.decided_at >= v_at
      union all select p.user_id, p.created_at from public.person_updates p where p.created_at >= v_at) y
     where y.user_id is not null group by y.user_id) x;
  -- 8 at most, so that this stays quick.
  if v_changed is not null then v_new := app_private.stuck_rows(45, v_changed[1:8], 'page'); end if;
  -- Somebody whose account is gone is not shown from the copy either.
  select coalesce(jsonb_agg(t.p order by t.n), '[]'::jsonb) into v_people
    from (select e.p, e.n from jsonb_array_elements(v_people) with ordinality e(p, n)
           where (e.p ->> 'user_id')::uuid <> all (coalesce(v_changed, '{}'::uuid[]))
             and exists (select 1 from public.users u where u.id = (e.p ->> 'user_id')::uuid)
          union all select e.p, 100000 + e.n from jsonb_array_elements(v_new) with ordinality e(p, n)) t;
  return jsonb_build_object('age_s', round(extract(epoch from clock_timestamp() - v_at)), 'people', v_people);
end;
$$;

revoke all on function public.admin_stuck_now(boolean), public.admin_stuck_saved() from public, anon;
grant execute on function public.admin_stuck_now(boolean), public.admin_stuck_saved() to authenticated, service_role;
comment on function public.admin_stuck_now(boolean) is 'A new answer of public.admin_stuck_page and how many seconds old it is, saved for public.admin_stuck_saved. For Admin → Stuck people. Admins and service role.';
comment on function public.admin_stuck_saved() is 'The last answer of public.admin_stuck_now, not older than a day, with who was decided on since read again; null = there is none. Shown until the new one is there. Admins and service role.';
notify pgrst, 'reload schema';
