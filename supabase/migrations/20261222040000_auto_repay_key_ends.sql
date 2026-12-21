-- Auto-pay keys that run out before the loan is paid (2026-12-22, George: "notify when the key is about to run out").
--
-- The auto-pay key on a borrower's wallet has an end date (due day + 45 days when it was set up). A key set up for
-- an earlier loan can end before the next loan's due day, and a late loan can outlive its key. After that day the
-- payer can't take anything, and before this change only an already EXPIRED key was set up again.
--
-- 1. auto_repay_pending_grants(): a loan counts as set up only while its key lasts to due day + 3 days and at least
--    7 more days. Otherwise the app renews it the next time the borrower opens Moodeng (no tap, as with the first
--    setup; src/lib/web3/openfort/autoRepaySession.ts uses the same rule). At most one try a day per loan.
-- 2. private.auto_repay_key_warn(), every day 10:00 Manila: one team line (the auto-pay chat) listing open loans
--    whose key won't last, once when found and once more when 2 days or less are left. Nothing to the borrower.
--
-- Needs 20261202013000_auto_repay.sql and 20261202051000_auto_repay_at_request.sql. Safe to run twice.
-- Undo: select cron.unschedule('auto-repay-key-warn'); drop function private.auto_repay_key_warn();
--       drop table private.auto_repay_key_warnings; re-run auto_repay_pending_grants from 20261202051000.

create table if not exists private.auto_repay_key_warnings (
   loan_id uuid not null,
   key_ends timestamptz not null,
   stage text not null check (stage in ('found', 'last_days')),
   warned_at timestamptz not null default now(),
   primary key (loan_id, key_ends, stage)
);
alter table private.auto_repay_key_warnings enable row level security;
revoke all on private.auto_repay_key_warnings from public, anon, authenticated;

-- Must the key last longer than this? Same rule in the app (autoRepaySessionPlan).
create or replace function private.auto_repay_key_needed_until(p_due timestamptz)
returns timestamptz language sql stable set search_path = ''
as $$
   select greatest(coalesce(p_due, now()) + interval '3 days', now() + interval '7 days');
$$;
revoke all on function private.auto_repay_key_needed_until(timestamptz) from public, anon, authenticated;

create or replace function public.auto_repay_pending_grants()
returns table (loan_id uuid, vault_address text, owed numeric, valid_until timestamptz, call_limit integer, session_address text)
language sql stable security definer set search_path = ''
as $$
   select l.id, coalesce(l.vault_address, '0x1a59968e6B5E1c458B2Df429d2c111ed21E01443'),
          round(l.total_repayment_amount - coalesce(l.repaid_amount, 0), 6),
          greatest(coalesce(l.due_date, now()) + interval '45 days', now() + interval '14 days'),
          coalesce(jsonb_array_length(case when jsonb_typeof(l.repayment_schedule) = 'array' then l.repayment_schedule end), 1) + 3,
          (select value from public.telegram_bot_settings where key = 'auto_repay_session_address')
     from public.loans l
     join public.users u on u.id = l.borrower_user_id
    where l.borrower_user_id = auth.uid()
      and private.auto_repay_on_for(auth.uid())
      and u.wallet_provider = 'openfort'
      and lower(u.wallet_address) = lower(l.borrower_wallet)
      and (
         -- funded from the vault, still owing
         (l.vault_address is not null and l.funded_at is not null)
         -- or an open request that the vault will fund (Philippines; Indonesia repays through Walt)
         or (l.funded_at is null and l.loan_status = 'Requested' and u.market is distinct from 'ID')
      )
      and l.repaid_at is null and l.refunded_at is null and l.offplatform_settled_at is null
      and l.total_repayment_amount - coalesce(l.repaid_amount, 0) > 0
      and (select value from public.telegram_bot_settings where key = 'auto_repay_session_address') ~ '^0x[0-9a-fA-F]{40}$'
      -- set up = a key that lasts long enough; a key saved in the last day is left alone (one try a day)
      and not exists (select 1 from public.auto_repay_grants g
                       where g.loan_id = l.id and g.status = 'active' and g.valid_until > now()
                         and (g.valid_until >= private.auto_repay_key_needed_until(l.due_date)
                              or g.created_at > now() - interval '24 hours'))
      and (select count(*) from public.auto_repay_grants g
            where g.loan_id = l.id and g.status = 'failed' and g.created_at > now() - interval '24 hours') < 3
   union all
   -- The no-money probe (20261202030000).
   select '00000000-0000-0000-0000-000000000000'::uuid, '0x1a59968e6B5E1c458B2Df429d2c111ed21E01443', 0::numeric,
          now() + interval '2 days', 3,
          (select value from public.telegram_bot_settings where key = 'auto_repay_session_address')
    where auth.uid() is not null
      and auth.uid()::text = any (string_to_array(replace(coalesce(
             (select value from public.telegram_bot_settings where key = 'auto_repay_probe'), ''), ' ', ''), ','))
      and exists (select 1 from public.users u where u.id = auth.uid() and u.wallet_provider = 'openfort')
      and (select value from public.telegram_bot_settings where key = 'auto_repay_session_address') ~ '^0x[0-9a-fA-F]{40}$'
      and not coalesce((select (s.value::jsonb ->> 'user') = auth.uid()::text and (s.value::jsonb ->> 'ok') = 'true'
                          from public.telegram_bot_settings s where s.key = 'auto_repay_probe_result'), false);
$$;
revoke all on function public.auto_repay_pending_grants() from public, anon;
grant execute on function public.auto_repay_pending_grants() to authenticated;

-- Open loans whose newest key ends too early. Returns how many lines were posted (0 = nothing new).
create or replace function private.auto_repay_key_warn(p_send boolean default true)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
   v_chat text;
   v_token text;
   v_lines text[] := '{}';
   r record;
begin
   if coalesce(lower(btrim((select value from public.telegram_bot_settings where key = 'auto_repay'))), 'off') not in ('test', 'on') then
      return 0;
   end if;
   for r in
      with k as (
         select distinct on (g.loan_id) g.loan_id, g.valid_until
           from public.auto_repay_grants g
          where g.status = 'active' and g.valid_until > now()
          order by g.loan_id, g.valid_until desc
      )
      select l.id, l.due_date, k.valid_until as key_ends,
             round(l.total_repayment_amount - coalesce(l.repaid_amount, 0), 2) as owed,
             case when k.valid_until <= now() + interval '2 days' then 'last_days' else 'found' end as stage,
             coalesce(nullif(btrim(u.display_name), ''), nullif(btrim(u.facebook_name), ''), left(u.id::text, 8))
               || coalesce(' @' || nullif(btrim(u.username), ''), '') as who
        from public.loans l
        join k on k.loan_id = l.id
        join public.users u on u.id = l.borrower_user_id
       where l.funded_at is not null and l.repaid_at is null and l.refunded_at is null and l.offplatform_settled_at is null
         and l.on_hold_since is null
         and l.total_repayment_amount - coalesce(l.repaid_amount, 0) > 0
         and private.auto_repay_on_for(l.borrower_user_id)
         and k.valid_until < private.auto_repay_key_needed_until(l.due_date)
       order by k.valid_until
   loop
      insert into private.auto_repay_key_warnings (loan_id, key_ends, stage)
      values (r.id, r.key_ends, r.stage)
      on conflict do nothing;
      if found then
         v_lines := v_lines || ('• ' || r.who || ': $' || trim(to_char(r.owed, 'FM999990.00')) || ' left'
            || case when r.due_date is null then ''
                    when r.due_date::date < (now() at time zone 'Asia/Manila')::date then ', was due ' || to_char(r.due_date, 'FMDD Mon')
                    else ', due ' || to_char(r.due_date, 'FMDD Mon') end
            || ', key ends ' || to_char(r.key_ends at time zone 'Asia/Manila', 'FMDD Mon')
            || case when r.stage = 'last_days' then ' ⚠️' else '' end);
      end if;
   end loop;

   if cardinality(v_lines) = 0 or not p_send then
      return cardinality(v_lines);
   end if;
   v_chat := coalesce(nullif(btrim((select value from public.telegram_bot_settings where key = 'auto_repay_chat_id')), ''),
                      nullif(btrim((select value from public.telegram_bot_settings where key = 'cashout_alert_chat_id')), ''),
                      '-5512581390');
   v_token := public.get_telegram_api_token();
   if coalesce(v_token, '') = '' then
      return cardinality(v_lines);
   end if;
   perform net.http_post(
      url := 'https://api.telegram.org/bot' || v_token || '/sendMessage',
      headers := jsonb_build_object('Content-Type', 'application/json'),
      body := jsonb_build_object(
         'chat_id', v_chat,
         'disable_web_page_preview', true,
         'text', '🔑 Auto-pay key runs out before they pay (' || cardinality(v_lines) || E'):\n'
            || array_to_string(v_lines, E'\n')
            || E'\nAfter that day auto-pay can''t take their payment. It renews by itself when they open Moodeng once: ask them to.'));
   return cardinality(v_lines);
end;
$$;
revoke all on function private.auto_repay_key_warn(boolean) from public, anon, authenticated;

select cron.unschedule('auto-repay-key-warn') where exists (select 1 from cron.job where jobname = 'auto-repay-key-warn');
select cron.schedule('auto-repay-key-warn', '0 2 * * *', $$select private.auto_repay_key_warn()$$);
