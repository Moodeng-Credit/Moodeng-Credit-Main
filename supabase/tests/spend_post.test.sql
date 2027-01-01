-- Tests for 20270102170000_spend_post.sql, on the stand-ins of spend_clock.test.sql. Made-up people only. Run by spend_post.sh.
create function pg_temp.is(got text, want text, what text) returns void language plpgsql as $f$
begin
  if got is distinct from want then raise exception 'FAILED %: got %, wanted %', what, coalesce(got, 'null'), coalesce(want, 'null'); end if;
  raise notice 'ok: %', what;
end $f$;
select pg_temp.is((select count(*)::text from regexp_matches(pg_get_functiondef('app_private.ads_report(date, date)'::regprocedure), '20270102170000', 'g')), '2', 'ads_report patched in its two places, once, also after two runs');
select pg_temp.is((select count(*)::text from regexp_matches(pg_get_functiondef('app_private.ads_report(date, date)'::regprocedure), '20270102150000', 'g')), '2', 'the lines of the change before are still there');
insert into public.ad_items (id, name, campaign_id, campaign) values ('ad1', 'Poster one', 'c1', 'Winter campaign'), ('ad2', 'Poster two', 'c1', 'Winter campaign');
insert into public.users (created_at, signup_touched_at, source, step, signup_campaign) values
  ('2027-01-02 11:31:00+00', '2027-01-02 11:30:00+00', 'ad', 4, 'c1'),
  -- a tag we do not know
  ('2027-01-02 12:00:00+00', null, 'ad', 1, 'c9'),
  -- came from Facebook without our tag: never a campaign, also when the column holds one
  ('2027-01-02 13:00:00+00', null, 'facebook', 1, 'c1');
select pg_temp.is((app_private.ads_report(null, null) -> 'clock')::text,
  '[[19, "2027-01-02", "ad", 4, false, false, "Winter campaign"], [20, "2027-01-02", "ad", 1, false, false, null], [21, "2027-01-02", "facebook", 1, false, false, null]]',
  'the 7th value: the campaign of an account with our ad tag, else null');
select pg_temp.is(jsonb_typeof(public.spend_post_data() -> 'today'), 'object', 'spend_post_data gives today');
select pg_temp.is((public.spend_post_data() -> 'all' -> 'people')::text, '3', 'and everything since the first ad');
select pg_temp.is(has_function_privilege('anon', 'public.spend_post_data()', 'execute')::text, 'false', 'not for visitors');
select pg_temp.is(has_function_privilege('authenticated', 'public.spend_post_data()', 'execute')::text, 'false', 'not for signed-in people');
select pg_temp.is(has_function_privilege('service_role', 'public.spend_post_data()', 'execute')::text, 'true', 'for the reader');
