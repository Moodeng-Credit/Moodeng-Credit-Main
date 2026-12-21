-- /follow-up opened by an admin: everyone's updates, with who made each one.
--
-- Adds one read-only function. No table, no data and no existing function changes: a helper's own page, her pay
-- and the ?as=<username> view stay as they are.
--
--   public.team_followup_updates()  → admin only; anyone else gets {"allowed": false} and nothing more.
--     log     the 100 newest contacts by anyone, each with "by" (who) and "mine".
--     people  { <row key>: that person's newest contact by anyone, tries, and newest note with who wrote it }.
--             The key is the same opaque key as on the board rows.
--
-- Needs 20261220030000_followup_board.sql first. Run alone, stop here.
-- Rollback: drop function public.team_followup_updates(); drop function app_private.followup_person_label(text, text);

-- "Kaye" from "Kaye June Calacat"; the username when the first word is only initials or there is no name.
create or replace function app_private.followup_person_label(p_display text, p_username text)
returns text
language sql
immutable
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(
    case when length(regexp_replace(split_part(btrim(p_display), ' ', 1), '[^[:alpha:]]', '', 'g')) >= 3
         then split_part(btrim(p_display), ' ', 1) end,
    nullif(btrim(p_username), ''),
    'Team')
$$;
revoke all on function app_private.followup_person_label(text, text) from public, anon, authenticated;

create or replace function public.team_followup_updates()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null or not app_private.is_moodeng_admin() then
    return jsonb_build_object('allowed', false);
  end if;
  return (
    with contacts as (
      select c.*,
             app_private.followup_person_label(h.display_name, h.username) as by_name,
             coalesce(c.helper_user_id = v_me, false) as mine
      from app_private.followup_contacts c
      left join public.users h on h.id = c.helper_user_id
    ),
    latest as (
      select distinct on (borrower_user_id) *
      from contacts
      order by borrower_user_id, created_at desc, id desc
    ),
    recent as (
      -- Two contacts on one Manila day are one try, whoever made them.
      select borrower_user_id, count(*)::integer as n30,
             count(distinct (created_at at time zone 'Asia/Manila')::date)::integer as tries
      from contacts
      where created_at >= now() - interval '30 days'
      group by borrower_user_id
    ),
    notes as (
      select distinct on (borrower_user_id) borrower_user_id, note, created_at, by_name, mine
      from contacts
      where nullif(btrim(coalesce(note, '')), '') is not null
      order by borrower_user_id, created_at desc, id desc
    )
    select jsonb_build_object(
      'allowed', true,
      'people', (
        select coalesce(jsonb_object_agg(md5(l.borrower_user_id::text || 'followup'), jsonb_build_object(
          'last_contact_at', l.created_at,
          'last_channel', l.channel,
          'last_result', l.result,
          'last_promise_date', l.promise_date,
          'last_contact_id', l.id,
          'last_by', l.by_name,
          'last_mine', l.mine,
          'contacts', coalesce(r.n30, 0),
          'tries', coalesce(r.tries, 0),
          'contacted_today', (l.created_at at time zone 'Asia/Manila')::date = (now() at time zone 'Asia/Manila')::date,
          'note', n.note,
          'note_at', n.created_at,
          'note_by', n.by_name,
          'note_mine', n.mine
        )), '{}'::jsonb)
        from latest l
        left join recent r using (borrower_user_id)
        left join notes n using (borrower_user_id)
      ),
      'log', (
        select coalesce(jsonb_agg(x.j order by x.created_at desc, x.id desc), '[]'::jsonb)
        from (
          select c.id, c.created_at, jsonb_build_object(
            'id', c.id,
            'name', coalesce(nullif(btrim(u.display_name), ''), nullif(btrim(u.username), ''), 'Friend'),
            'by', c.by_name,
            'mine', c.mine,
            'channel', c.channel,
            'list', c.list,
            'result', c.result,
            'promise_date', c.promise_date,
            'note', c.note,
            'created_at', c.created_at,
            -- Same rule as the helper's own log (app_private.followup_board_for).
            'repaid_after', c.list in ('overdue', 'soon') and exists (
              select 1 from public.loans l
              where l.borrower_user_id = c.borrower_user_id
                and l.repayment_status::text = 'Paid'
                and l.refunded_at is null
                and not coalesce(l.is_test, false)
                and l.market is distinct from 'ID'
                and coalesce(l.funded_at, l.created_at) <= c.created_at
                and l.repaid_at > c.created_at
                and l.repaid_at <= c.created_at + interval '10 days')
          ) as j
          from contacts c
          join public.users u on u.id = c.borrower_user_id
          order by c.created_at desc, c.id desc
          limit 100
        ) x
      )
    )
  );
end;
$$;
revoke all on function public.team_followup_updates() from public, anon;
grant execute on function public.team_followup_updates() to authenticated;
