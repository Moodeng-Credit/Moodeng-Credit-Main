-- "Your request" card (George, 2026-12-21: "once they submit something, one of the issue is they don't know what's
-- going on… if it's missing things, it should say it's still missing details, and they can click on it").
--
-- With papers_rule on, a request waits in the form until every paper is read, so closing the form left nothing on
-- the board: no card, no progress. The unsent request is already kept for the team (public.loan_request_drafts).
-- public.my_request_status() gives the borrower their OWN one back, or their live request, in the few words the card
-- needs. The papers themselves still come from public.my_papers / public.my_info_needed.
--
-- Nothing here writes, and no loans row is made earlier than before: the board, the holds, the team's Telegram post
-- and the 24 h papers clock are all untouched.
--
-- Switch: telegram_bot_settings.request_status_card = 'off' (default) | 'on'. Off = the app is as before.
-- ROLLBACK: drop function public.my_request_status(), app_private.request_status_card_on();
--   delete from public.telegram_bot_settings where key = 'request_status_card';

insert into public.telegram_bot_settings (key, value) values ('request_status_card', 'off')
on conflict (key) do nothing;

create or replace function app_private.request_status_card_on()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select lower(btrim(replace(s.value, '"', ''))) = 'on'
                     from public.telegram_bot_settings s where s.key = 'request_status_card'), false);
$$;
revoke all on function app_private.request_status_card_on() from public, anon, authenticated;

-- The signed-in person's one request in motion. {"on": false} = the card does not exist for them (switch off, signed out,
-- a test account, Indonesia). {"on": true, "stage": null} = nothing in motion.
--   stage 'sent'   their newest request still waiting for a moo-lender (not expired, its due day not over).
--                  hold = null | info | amount | call | missed_call | checking. Never the raw on_hold_reason. A request the
--                  team hid quietly ('team_hidden', or 'risk_stop' from PR 2163) has no card: it keeps the plain "Your Loan Request" bar it has today,
--                  so we never tell its borrower that moo-lenders can see it.
--   stage 'draft'  stopped on the papers step or the video questions in the last 7 days, and no request sent since.
create or replace function public.my_request_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_access text;
  l public.loans;
  d public.loan_request_drafts;
begin
  if v_uid is null or not app_private.request_status_card_on() then return jsonb_build_object('on', false); end if;
  select u.loan_access_status::text into v_access from public.users u
    where u.id = v_uid and not coalesce(u.is_test, false) and u.market is distinct from 'ID';
  if not found then return jsonb_build_object('on', false); end if;
  if v_access = 'rejected' then return jsonb_build_object('on', true, 'stage', null); end if;

  select x.* into l from public.loans x
    where x.borrower_user_id = v_uid and x.loan_status = 'Requested' and x.funded_at is null
      and not coalesce(x.is_test, false)
      and x.created_at > now() - interval '7 days'
    order by x.created_at desc limit 1;
  if l.id is not null then
    -- Hidden by the team, being paid out, not going to moo-lenders, or its due day is over: its own card on the board as before.
    if (l.on_hold_since is not null and l.on_hold_reason in ('team_hidden', 'risk_stop', 'not_sent', 'id_payout_in_progress'))
       or app_private.loan_past_due_at(l) <= now() then
      return jsonb_build_object('on', true, 'stage', null);
    end if;
    return jsonb_build_object('on', true, 'stage', 'sent', 'loan_id', l.id, 'amount', l.loan_amount, 'repay', l.total_repayment_amount,
      'reason', l.reason, 'at', l.created_at,
      'hold', case
        when l.on_hold_since is null then null
        when l.on_hold_reason = 'awaiting_proof' then 'info'
        when l.on_hold_reason = 'over_cap' then 'amount'
        when l.on_hold_reason = 'awaiting_call' then 'call'
        when l.on_hold_reason = 'no_show' then 'missed_call'
        else 'checking' end);
  end if;

  select x.* into d from public.loan_request_drafts x
    where x.user_id = v_uid and x.sent_at is null and x.stopped_at in ('papers', 'video_answers')
      and x.updated_at > now() - interval '7 days' and x.amount > 0
      and not exists (select 1 from public.loans n where n.borrower_user_id = v_uid and n.created_at >= x.updated_at);
  if d.user_id is not null then
    return jsonb_build_object('on', true, 'stage', 'draft', 'amount', d.amount, 'repay', d.repay, 'reason', d.reason,
      'at', d.updated_at, 'due_date', d.due_date, 'stopped_at', d.stopped_at);
  end if;
  return jsonb_build_object('on', true, 'stage', null);
end;
$$;
revoke all on function public.my_request_status() from public, anon;
grant execute on function public.my_request_status() to authenticated;
comment on function public.my_request_status() is
  'The borrower''s own "Your request" card: their unsent request or the one waiting for a moo-lender. Switch request_status_card.';
