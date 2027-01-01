-- Facebook ads page: "Time of day" (George, 2027-01-01).
--
-- WHY: counted by the hour they first opened our site, people who come in the evening got our yes about three times as
-- often as people who come overnight or in the morning. George: "I want this in the Facebook ads thing ... on the
-- dashboard ... use the cookies to trace ... constantly update it." The same day he moved the start of the ads from
-- midnight to 6 pm, and wants to see whether that helps.
--
-- WHAT: the report the page already loads (app_private.ads_report) gets two more keys. Nothing else in it changes.
--   clock       one short row per person of the chosen days:
--               [hour 0-23, the day the account was made, source, step, said no, late]
--               hour = when they FIRST OPENED OUR SITE, Philippine time: users.signup_touched_at, which the first page
--               keeps in the first-visit cookie (md_first_touch). Where that is missing, or makes no sense (after the
--               account, or more than 30 days before it), the time the account was made.
--               source and step are the report's own (who is counted, and how far they got): one rule, one place.
--               No name and no id is in it.
--   clockMarks  changes to when the ads run: [{day, words}], oldest first. From the setting spend_clock_marks in
--               telegram_bot_settings, a JSON list written by hand for now. A bad value reads as no marks.
-- The page counts the rows itself (src/app/admin/ads/spendClockModel.ts), so it follows its two switches without a new read.
--
-- ads_report is patched IN PLACE, on what is live: two places, each refused when the live text is not the expected one.
-- ROLLBACK: create app_private.ads_report again without the three lines marked 20270102150000; drop function
-- app_private.spend_clock_marks(); delete from public.telegram_bot_settings where key = 'spend_clock_marks'.
-- A later change that writes ads_report again must keep the lines marked 20270102150000.

create or replace function app_private.spend_clock_marks()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v jsonb;
begin
  begin
    v := (select nullif(btrim(s.value), '')::jsonb from public.telegram_bot_settings s where s.key = 'spend_clock_marks');
  exception when others then
    v := null;
  end;
  return coalesce((select jsonb_agg(jsonb_build_object('day', x ->> 'day', 'words', left(btrim(x ->> 'words'), 120)) order by x ->> 'day')
                     from jsonb_array_elements(case when jsonb_typeof(v) = 'array' then v else '[]'::jsonb end) x
                    where jsonb_typeof(x) = 'object' and (x ->> 'day') ~ '^\d{4}-\d{2}-\d{2}$' and btrim(coalesce(x ->> 'words', '')) <> ''),
                  '[]'::jsonb);
end;
$fn$;
revoke all on function app_private.spend_clock_marks() from public, anon, authenticated;

do $piece$
declare
  d text := pg_get_functiondef('app_private.ads_report(date, date)'::regprocedure);
  a constant text := E'    select u.id, u.created_at, (u.created_at at time zone ''Asia/Bangkok'')::date as day, u.messenger_psid, c.held, c.held_at,\n';
  b constant text := E'    -- Who got a loan, and where each of them came from. Newest first.\n    ''borrowers'',';
  times constant integer[] := array[(length(d) - length(replace(d, a, ''))) / length(a), (length(d) - length(replace(d, b, ''))) / length(b)];
begin
  if position('20270102150000' in d) > 0 then return; end if;
  if times <> array[1, 1] then raise exception 'ads_report is not the text this change was written for (%)', times; end if;
  d := replace(d, a, a
    || E'           -- 20270102150000: when they first opened our site (the first-visit cookie), else when the account was made\n'
    || E'           case when u.signup_touched_at <= u.created_at + interval ''5 minutes'' and u.signup_touched_at > u.created_at - interval ''30 days''\n'
    || E'                then u.signup_touched_at else u.created_at end as clicked_at,\n');
  d := replace(d, b,
       E'    -- 20270102150000: "Time of day": one short row per person (hour in the Philippines, day, source, step, said no, late)\n'
    || E'    ''clock'', coalesce((select jsonb_agg(jsonb_build_array(extract(hour from p.clicked_at at time zone ''Asia/Manila'')::int, p.day, p.source, p.step,\n'
    || E'                         p.said_no, coalesce(p.late, false)) order by p.created_at) from p), ''[]''::jsonb),\n'
    || E'    ''clockMarks'', app_private.spend_clock_marks(),\n'
    || b);
  execute d;
end $piece$;

insert into public.telegram_bot_settings (key, value, description)
values ('spend_clock_marks', '[{"day":"2027-01-01","words":"Ads start at 6 pm, not at midnight"}]',
        'Facebook ads page, Time of day: changes to when the ads run, a JSON list of {day, words}, oldest first')
on conflict (key) do nothing;
