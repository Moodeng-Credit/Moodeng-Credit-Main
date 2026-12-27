-- Whose move is a sent-in proof link: the app's or the team's? One read for the Admin page.
--
-- Since 2026-12-28 the app closes a clean link by itself (links_mark_themselves) and asks again by itself for something
-- missing (links_ask_missing). The Proof requests page and Home still showed those links as work for a person, with
-- buttons, because the browser cannot see what the database decided. This function says it.
--
-- It only reads. The rule stays in one place: mark, why and code are the words of app_private.link_mark, not a copy.
--   asks   = something is missing and the app may still ask by itself. The conditions are the ones links_ask_missing picks
--            a link with. Left out on purpose: the time of day, its 20-minute wait, and the day it gives them to answer
--            our AI's own questions first. At night, in the first minutes and while our question is on their screen it is
--            still the app's turn (the borrower's move, never a person's of the team). CHANGE BOTH TOGETHER.
--   closes = the link is clean and the switch links_mark_themselves is on.
-- mark is null when the link is not waiting for a look any more.
--
-- Undo: drop function public.admin_link_marks(); The pages then show every link as the team's, with its buttons, as before.

create or replace function public.admin_link_marks()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- The same defaults as the two jobs: closing is on unless it says off, asking is off unless it says on.
  v_close boolean := coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'links_mark_themselves'), 'on') <> 'off';
  v_ask boolean := coalesce((select lower(btrim(s.value)) from public.telegram_bot_settings s where s.key = 'links_ask_missing'), 'off') = 'on';
begin
  if not app_private.is_moodeng_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(
             jsonb_build_object(
               'id', x.id,
               'mark', x.m ->> 'mark',
               'why', x.m ->> 'why',
               'code', x.m ->> 'code',
               'app_asks', x.app_asks,
               'asks', v_ask and x.may_ask and x.m ->> 'mark' is not distinct from 'missing',
               'closes', v_close and x.m ->> 'mark' is not distinct from 'clean')
             order by x.submitted_at desc)
      from (
        select q.id, q.submitted_at, q.app_asks, app_private.link_mark(q.id) as m,
               q.submitted_at > now() - interval '14 days'
               and q.app_asks < 2 and q.app_ask_skip is distinct from q.submit_count
               and u.id is not null and u.loan_access_status is distinct from 'rejected' and u.blocked_for_good_at is null as may_ask
          from (select * from public.proof_requests p
                 where p.status = 'submitted' and p.submitted_at > now() - interval '60 days'
                 order by p.submitted_at desc
                 limit 300) q
          left join public.users u on u.id = q.user_id
      ) x
  ), '[]'::jsonb);
end;
$$;

comment on function public.admin_link_marks() is
  'Admins only. What link_mark says about each sent-in proof link, and whether the app closes it or asks again by itself.';

revoke all on function public.admin_link_marks() from public, anon;
grant execute on function public.admin_link_marks() to authenticated;
