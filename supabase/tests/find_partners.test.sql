-- Tests for 20261229150000_find_partners.sql. Run supabase/tests/find_partners.sh. Everybody here is made up.
\if :{?stand_ins}
set client_min_messages = warning;
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop;
end $$;
create schema app_private; create schema auth; create schema cron;
grant usage on schema public, auth to anon, authenticated;
create function auth.uid() returns uuid language sql stable as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
create function cron.schedule(text, text, text) returns bigint language sql as $$ select 1::bigint $$;
create table public.users (id uuid primary key, username text, email text, facebook_profile_url text);
create table app_private.admins (user_id uuid);
create function app_private.is_moodeng_admin() returns boolean language sql stable security definer as $$
  select exists (select 1 from app_private.admins where user_id = auth.uid()) $$;
create table app_private.followup_helpers (user_id uuid primary key);
create table public.referral_codes (id uuid primary key default gen_random_uuid(), code text, owner_user_id uuid, is_active boolean default true);
create table public.referral_code_payouts (code text);
create table public.creator_applications (id uuid primary key default gen_random_uuid(), email text, app_number text default 'MD-1', status text default 'unverified',
  facebook_url text, tiktok_url text, youtube_url text, instagram_url text, referral_code text, decided_at timestamptz,
  created_at timestamptz default now());
revoke all on public.creator_applications from anon, authenticated;
\endif

\if :{?run_tests}
create table public.t_out (n serial, what text, ok boolean);
create function public.t(p_what text, p_ok boolean) returns void language sql security definer as $$
  insert into public.t_out (what, ok) values (p_what, coalesce(p_ok, false)) $$;
create function public.be(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', case when p is null then '' else jsonb_build_object('sub', p)::text end, false) $$;
create function public.fails(p_sql text, p_state text) returns boolean language plpgsql as $$
begin execute p_sql; return false; exception when others then return sqlstate = p_state; end $$;
grant execute on all functions in schema public to anon, authenticated;
-- The line above is only for the helpers: the real grants are put back and checked right here.
revoke all on function public.admin_recruit_board() from public, anon;
\set kim '''00000000-0000-0000-0000-000000000001'''
\set bo '''00000000-0000-0000-0000-000000000002'''
\set boss '''00000000-0000-0000-0000-000000000003'''
insert into public.users values (:kim, 'kim', 'kim@example.test', null), (:bo, 'bo', 'bo@example.test', 'https://m.facebook.com/Member.Page?ref=x'), (:boss, 'boss', 'boss@example.test', null);
insert into app_private.admins values (:boss);

-- Links
select t('one key for one page: ' || a, app_private.recruit_link(a) ->> 'key' = b) from (values
  ('https://m.facebook.com/Some.Page/?ref=1', 'facebook.com/some.page'), ('facebook.com/some.page', 'facebook.com/some.page'),
  ('https://www.facebook.com/profile.php?id=100012345', 'facebook.com/100012345'), ('https://facebook.com/people/Ana-B/100012345/', 'facebook.com/100012345'),
  ('https://www.facebook.com/p/VA-Life-100012345/', 'facebook.com/100012345'), ('https://www.facebook.com/groups/VA.Tips', 'facebook.com/groups/va.tips'),
  ('https://www.tiktok.com/@Ipon.Tips?lang=en', 'tiktok.com/@ipon.tips'), ('https://instagram.com/Ipon_Tips/', 'instagram.com/ipon_tips'),
  ('https://youtube.com/@BudgetPH/videos', 'youtube.com/@budgetph'), ('https://www.youtube.com/channel/UCabC1', 'youtube.com/channel/UCabC1')) v(a, b);
select t('not a page: ' || a, app_private.recruit_link(a) is null) from (values
  ('https://www.facebook.com/share/1abc/'), ('https://www.facebook.com/page/posts/123'), ('https://vm.tiktok.com/abc'), ('https://www.tiktok.com/@a.b/video/12'),
  ('https://www.youtube.com/watch?v=1'), ('https://facebook.com.evil.test/ana'), ('https://evil.test/facebook.com/ana'), ('javascript:alert(1)'),
  ('https://www.instagram.com/p/abc'), ('ftp://facebook.com/ana'), ('hello there'), (''), ('https://facebook.com/a"onclick'), ('https://user@evil.test/ana')) v(a);

-- Closed until everything is there
set role authenticated;
select be(:kim); select t('nobody: closed', my_recruit_board() = '{"allowed": false}');
select t('nobody: cannot add', fails($q$select recruit_add('{}')$q$, '42501'));
select t('tables are shut', fails('select * from app_private.recruit_prospects', '42501'));
reset role;
insert into app_private.recruiters (user_id, shown_name) values (:kim, 'Kim');
set role authenticated;
select t('no contract yet: waiting', my_recruit_board() = '{"allowed": false, "waiting": true}');
reset role;
insert into app_private.recruiter_contracts (title, body, company_signer) values ('Contract', repeat('Made up words. ', 20), 'Some Boss');
set role authenticated;
select t('contract first, nothing else', my_recruit_board() ->> 'contract_needed' = 'true' and not my_recruit_board() ? 'people');
select t('unsigned: cannot add', fails($q$select recruit_add('{}')$q$, '42501'));
select t('one word is no name', fails(format('select sign_recruiter_contract(1, %L, %L)', my_recruit_board() -> 'contract' ->> 'sha256', 'Kim'), '22023'));
select t('another text is refused', fails($q$select sign_recruiter_contract(1, 'abc', 'Kim Cruz')$q$, 'P0002'));
select t('signs', sign_recruiter_contract(1, my_recruit_board() -> 'contract' ->> 'sha256', ' Kim  Cruz ') ->> 'signed_name' = 'Kim Cruz');
select t('open', my_recruit_board() ->> 'me' = 'Kim' and my_recruit_board() -> 'people' = '[]');
reset role;

-- One person, one job
insert into app_private.followup_helpers values (:kim);
set role authenticated;
select t('holds borrower contacts: closed', my_recruit_board() = '{"allowed": false, "waiting": true}');
select t('and cannot add', fails($q$select recruit_add('{}')$q$, '42501'));
reset role;
update app_private.recruiters set also_follow_up = true;
select t('both, when allowed by hand', app_private.recruit_access(:kim) = 'ok');
update app_private.recruiters set also_follow_up = false; delete from app_private.followup_helpers;
insert into public.referral_codes (code, owner_user_id) values ('KIM', :kim);
select t('owns a partner code: closed', app_private.recruit_access(:kim) = 'two_jobs');
update public.referral_codes set is_active = false;
select t('a code that is off does not count', app_private.recruit_access(:kim) = 'ok');

-- Adding
insert into app_private.recruit_texts (kind, label, body) values ('first', 'First', 'Hi {{name}}, I am {{me}}. {{line}} Write back?'),
  ('follow_up', 'Again', 'Hi {{name}}, me again, {{me}}.'), ('details', 'Form', 'Here it is: {{form}}');
create function public.add(p_link text, p_name text default 'Ipon Page', p_why text default 'Weekly budget videos', p_checked boolean default true) returns text language sql as $$
  select coalesce(r ->> 'why', 'ok') from recruit_add(jsonb_build_object('link', p_link, 'name', p_name, 'why', p_why, 'checked', p_checked, 'followers', '10k_50k')) r $$;
grant execute on function public.add(text, text, text, boolean) to authenticated;
create function public.pid(p_key text) returns uuid language sql security definer as $$ select id from app_private.recruit_prospects where link_key = p_key $$;
create function public.txt(p_kind text) returns bigint language sql security definer as $$ select id from app_private.recruit_texts where kind = p_kind $$;
set role authenticated;
select t('added', add('https://facebook.com/ipon.page') = 'ok');
select t('twice is refused', add('https://m.facebook.com/Ipon.Page/') = 'listed');
select t('checks first', add('https://facebook.com/other.page', p_checked => false) = 'checks');
select t('loan app page refused', add('https://facebook.com/other.page', 'Legit Pautang Online') = 'words');
select t('betting in the link refused', add('https://facebook.com/scatter.wins') = 'words');
select t('link check: betting', recruit_check_link('https://facebook.com/scatter.wins') ->> 'why' = 'words');
select t('link check: free', recruit_check_link('tiktok.com/@free.one') = '{"ok": true, "platform": "tiktok"}');
select t('a member''s page looks like any other', recruit_check_link('https://facebook.com/member.page') ->> 'ok' = 'true' and add('https://facebook.com/member.page', 'Member Page') = 'ok');
select t('and the board says nothing about it', my_recruit_board()::text !~* 'member"|email');

-- Writing
select t('a personal line is needed', recruit_sent(pid('facebook.com/ipon.page'), txt('first'), ' ') ->> 'why' = 'line');
select t('no money in the line: ' || l, recruit_sent(pid('facebook.com/ipon.page'), txt('first'), l) ->> 'why' = 'line_words')
  from unnest(array['You can earn $5 for each one', 'We pay 300 pesos a friend', 'I am Moodeng, hello there', 'Get a 10% share with us']) l;
select t('no follow-up before the first', recruit_sent(pid('facebook.com/ipon.page'), txt('follow_up')) ->> 'why' = 'not_now');
select t('sent', recruit_sent(pid('facebook.com/ipon.page'), txt('first'), 'I liked your video about the 52 weeks.') ->> 'ok' = 'true');
select t('not twice', recruit_sent(pid('facebook.com/ipon.page'), txt('first'), 'I liked your video about the 52 weeks.') ->> 'why' = 'not_now');
select t('follow-up only after four days', recruit_sent(pid('facebook.com/ipon.page'), txt('follow_up')) ->> 'why' = 'not_now');
select t('counted', my_recruit_board() ->> 'first_today' = '1');
reset role;
select t('the text is kept as sent', text_sent = 'Hi Ipon Page, I am Kim. I liked your video about the 52 weeks. Write back?') from app_private.recruit_history where what = 'first';
update app_private.recruiters set daily_cap = 1;
set role authenticated;
select t('the cap holds', recruit_sent(pid('facebook.com/member.page'), txt('first'), 'I liked your last three posts.') ->> 'why' = 'cap');
reset role; update app_private.recruiters set daily_cap = 10; update app_private.recruit_prospects set next_on = current_date - 1 where link_key = 'facebook.com/ipon.page';
set role authenticated;
select t('follow-up', recruit_sent(pid('facebook.com/ipon.page'), txt('follow_up')) ->> 'ok' = 'true');
select t('only one follow-up', recruit_sent(pid('facebook.com/ipon.page'), txt('follow_up')) ->> 'why' = 'not_now');
select t('a warning', recruit_warned('facebook') ->> 'ok' = 'true');
select t('stops that site today', recruit_sent(pid('facebook.com/member.page'), txt('first'), 'I liked your last three posts.') ->> 'why' = 'stopped');
select t('hand over needs a reply', recruit_move(pid('facebook.com/ipon.page'), 'handed_over') ->> 'why' = 'not_now');
select t('replied', recruit_move(pid('facebook.com/ipon.page'), 'replied') ->> 'ok' = 'true');
select t('handed over', recruit_move(pid('facebook.com/ipon.page'), 'handed_over') ->> 'ok' = 'true');
select t('unknown step refused', recruit_move(pid('facebook.com/ipon.page'), 'approved') ->> 'why' = 'not_now');

-- Somebody else's person
reset role; insert into app_private.recruiters (user_id, shown_name) values (:bo, 'Bo');
insert into app_private.recruiter_signatures (user_id, version, signed_name, body, body_sha256) values (:bo, 1, 'Bo Reyes', 'x', 'x');
set role authenticated; select be(:bo);
select t('another recruiter sees nobody', my_recruit_board() -> 'people' = '[]');
select t('and cannot touch them', recruit_move(pid('facebook.com/ipon.page'), 'not_a_fit') ->> 'why' = 'gone');
select t('admin only', fails('select admin_recruit_board()', '42501') and fails('select admin_recruit_stop(gen_random_uuid())', '42501'));
reset role;

-- Applying
insert into public.creator_applications (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'ipon@example.test'), ('00000000-0000-0000-0000-0000000000a2', 'x@example.test');
create function public.pref(p_key text) returns text language sql security definer as $$ select ref from app_private.recruit_prospects where link_key = p_key $$;
select be(null); set role anon;
select creator_apply_source('00000000-0000-0000-0000-0000000000a1', pref('facebook.com/ipon.page'));
select creator_apply_source('00000000-0000-0000-0000-0000000000a2', 'nothing');
select t('a visitor cannot open the board', fails('select admin_recruit_board()', '42501'));
reset role;
select t('linked', (select source_ref from creator_applications where email = 'ipon@example.test') = pref('facebook.com/ipon.page'));
select t('an unknown ref does nothing', (select source_ref from creator_applications where email = 'x@example.test') is null);
select t('not applied until the email code', app_private.recruit_state(pid('facebook.com/ipon.page')) = 'handed_over');
update public.creator_applications set status = 'pending' where email = 'ipon@example.test';
select be(:kim); set role authenticated;
select t('applied shows by itself', (select p ->> 'stage' from jsonb_array_elements(my_recruit_board() -> 'people') p where p ->> 'name' = 'Ipon Page') = 'applied');
select t('now only the team decides', recruit_move(pid('facebook.com/ipon.page'), 'not_a_fit') ->> 'why' = 'not_now');
select be(:boss);
select t('the team sees the applicant', admin_recruit_board() -> 'people' @> '[{"name": "Ipon Page", "stage": "applied", "by": "Kim", "member": false, "app_number": "MD-1"}]');
select t('the team sees the warning', admin_recruit_board() -> 'warnings' @> '[{"platform": "facebook", "by": "Kim"}]');
select t('cannot stop an applicant here', fails(format('select admin_recruit_stop(%L)', pid('facebook.com/ipon.page')), 'P0001'));
reset role;
update app_private.recruit_prospects set stage = 'replied' where link_key = 'facebook.com/member.page';
set role authenticated;
select t('the team sees it is a member', admin_recruit_board() -> 'people' @> '[{"name": "Member Page", "member": true}]');
reset role;
update public.creator_applications set status = 'approved', referral_code = 'IPON', decided_at = now() where email = 'ipon@example.test';
insert into public.referral_code_payouts values ('IPON');
set role authenticated;
select t('counts', admin_recruit_board() -> 'counts' @> '{"added": 2, "wrote": 1, "replied": 1, "handed_over": 1, "approved": 1, "active": 1}');
select be(:kim);
select t('the recruiter sees approved, never active', (select p ->> 'stage' from jsonb_array_elements(my_recruit_board() -> 'people') p where p ->> 'name' = 'Ipon Page') = 'approved');

-- Forgetting
select t('do not write', recruit_move(pid('facebook.com/member.page'), 'do_not_write') ->> 'ok' = 'true');
select t('never again', add('https://facebook.com/member.page') = 'do_not_write');
select t('added again', add('https://tiktok.com/@old.one', 'Old One') = 'ok' and add('https://tiktok.com/@new.one', 'New One') = 'ok' and add('https://tiktok.com/@quiet.one', 'Quiet One') = 'ok');
reset role;
select t('no words and no link are left', not exists (select 1 from app_private.recruit_prospects where link_key = 'facebook.com/member.page')
  and not exists (select 1 from app_private.recruit_do_not_contact where link_hash like '%member%'));
update app_private.recruit_prospects set changed_at = now() - interval '91 days' where link_key in ('tiktok.com/@old.one', 'facebook.com/ipon.page');
update app_private.recruit_prospects set stage = 'contacted', followed_up_at = now() - interval '15 days' where link_key = 'tiktok.com/@quiet.one';
select app_private.recruit_clean();
select t('90 days: forgotten', pid('tiktok.com/@old.one') is null);
select t('who applied stays', pid('facebook.com/ipon.page') is not null);
select t('new one stays', pid('tiktok.com/@new.one') is not null);
select t('no answer is closed', (select stage from app_private.recruit_prospects where link_key = 'tiktok.com/@quiet.one') = 'no_reply');
set role authenticated;
select t('a late answer opens it again', recruit_move(pid('tiktok.com/@quiet.one'), 'replied') ->> 'ok' = 'true');
reset role;
delete from app_private.recruiters where user_id = :kim;
set role authenticated;
select t('row gone: closed at once', my_recruit_board() = '{"allowed": false}' and fails($q$select recruit_add('{}')$q$, '42501'));
reset role;
select 'FAILED: ' || what from t_out where not ok;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from t_out;
do $$ begin if exists (select 1 from t_out where not ok) then raise exception 'tests failed'; end if; end $$;
\endif
