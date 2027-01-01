-- Facebook ads: what the Discord channel "Facebook ads" is told (George, 2027-01-01).
--
-- George: "go to discord and create facebook ads as a channel and then it can update on the success of each ad."
-- The hourly reader of Meta (supabase/functions/meta-ads) keeps ONE post a day in that channel and edits it after every
-- read (_shared/spendPost.ts, spendPostRun.ts). This is the database side of it.
--
-- 1. public.spend_post_data()   for the reader only (service role): today's report and the report since the first ad,
--                               both from app_private.ads_report, so the post and the Admin page can never disagree.
-- 2. app_private.ads_report     each row of `clock` gets a 7th value: the NAME of the campaign when the account carries
--                               our ad tag (source 'ad'), else null. With it the post says per campaign how many accounts
--                               came, got our yes and got a loan. The page reads the first six values and is not changed.
--                               Patched IN PLACE on what is live (on top of 20270102150000), refused when the text is
--                               not the expected one.
-- The channel's address is the secret DISCORD_FACEBOOK_ADS_WEBHOOK_URL of the functions. Without it nothing is posted.
--
-- ROLLBACK: drop function public.spend_post_data(); the 7th value does no harm when left (to take it out: create
-- app_private.ads_report again without the lines marked 20270102170000).
-- A later change that writes ads_report again must keep the lines marked 20270102150000 and 20270102170000.

do $piece$
declare
  d text := pg_get_functiondef('app_private.ads_report(date, date)'::regprocedure);
  a constant text := E'                then u.signup_touched_at else u.created_at end as clicked_at,\n';
  b constant text := E'                         p.said_no, coalesce(p.late, false)) order by p.created_at) from p), ''[]''::jsonb),\n';
  times constant integer[] := array[(length(d) - length(replace(d, a, ''))) / length(a), (length(d) - length(replace(d, b, ''))) / length(b)];
begin
  if position('20270102170000' in d) > 0 then return; end if;
  if times <> array[1, 1] then raise exception 'ads_report is not the text this change was written for (%)', times; end if;
  d := replace(d, a, a
    || E'           -- 20270102170000: the name of the campaign their ad tag belongs to\n'
    || E'           (select i.campaign from public.ad_items i where i.campaign_id = u.signup_campaign order by i.updated_at desc nulls last limit 1) as tag_campaign,\n');
  d := replace(d, b,
       E'                         -- 20270102170000: and the campaign, for accounts with our ad tag\n'
    || E'                         p.said_no, coalesce(p.late, false), case when p.source = ''ad'' then p.tag_campaign end) order by p.created_at) from p), ''[]''::jsonb),\n');
  execute d;
end $piece$;

create or replace function public.spend_post_data()
returns jsonb
language sql
stable
security definer
set search_path to ''
set statement_timeout to '25s'
as $fn$
  select jsonb_build_object('today', app_private.ads_report(d.day, d.day), 'all', app_private.ads_report(null, null))
    from (select (now() at time zone 'Asia/Bangkok')::date as day) d;
$fn$;
revoke all on function public.spend_post_data() from public, anon, authenticated;
grant execute on function public.spend_post_data() to service_role;
comment on function public.spend_post_data() is
  'For the reader of Meta only: today''s ads report and the one since the first ad, for the Discord channel "Facebook ads". 20270102170000';

notify pgrst, 'reload schema';
