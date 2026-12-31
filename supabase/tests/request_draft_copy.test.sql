-- Checks for 20261231080000_request_draft_server_copy (run by request_draft_copy.sh). Made-up people and numbers only.
\if :{?before}
-- Drafts from before the migration, and what each owner saw then.
update public.telegram_bot_settings set value = 'on' where key = 'request_status_card';
create function public.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
insert into public.users (id, market) select public.u(n), 'PH' from generate_series(21, 26) n;
insert into public.loan_request_drafts (user_id, amount, repay, reason, due_date, stopped_at, updated_at, sent_at) values
  (public.u(21), 30, 34, 'Internet', '2027-01-10', 'papers', now() - interval '1 day', null), (public.u(22), 30, 34, 'Internet', '2027-01-10', 'video_answers', now() - interval '1 day', null),
  (public.u(23), 30, 34, 'Internet', '2027-01-10', 'left_for_id_check', now() - interval '1 day', null), (public.u(24), 30, 34, 'Internet', '2027-01-10', 'papers', now() - interval '8 days', null),
  (public.u(25), 30, 34, 'Internet', '2027-01-10', 'papers', now() - interval '1 day', now()), (public.u(26), null, null, 'Internet', null, 'terms', now(), null);
create table public.seen (n int, v jsonb);
do $$ begin for i in 21..26 loop perform set_config('request.jwt.claim.sub', public.u(i)::text, true); insert into public.seen values (i, public.my_request_status()); end loop; end $$;
\endif
\if :{?run_tests}
\set ON_ERROR_STOP 1
create function pg_temp.is_(p_got text, p_want text, p_what text) returns text language plpgsql as $$
begin if p_got is distinct from p_want then raise exception 'FAILED: % (got %, want %)', p_what, p_got, p_want; end if; return 'ok - ' || p_what; end $$;
create function pg_temp.me(n int) returns jsonb language plpgsql as $$
declare v jsonb; begin perform set_config('request.jwt.claim.sub', public.u(n)::text, false); set local role authenticated; v := public.my_request_status(); reset role; return v; end $$;
create function pg_temp.keys(v jsonb) returns text language sql as $$ select concat_ws(' ', v ->> 'stage', v ->> 'amount', v ->> 'stopped_at', 'card=' || (v ->> 'card'), 'parts=' || coalesce(v ->> 'pay_in_parts', '-'), coalesce(v ->> 'steps_done', '-'), coalesce(v -> 'referral' ->> 'code', '-')) $$;

-- existing drafts
select pg_temp.is_((select string_agg(s.n || '', ',' order by s.n) from public.seen s where s.v is distinct from pg_temp.me(s.n) - '{card,pay_in_parts,steps_done,referral}'::text[]), '23', 'every draft gives its owner the same answer as before, but the one that stopped elsewhere');
select pg_temp.is_(pg_temp.keys(pg_temp.me(21)), 'draft 30 papers card=true parts=- - -', 'on the papers: the card, and nothing known of the three');
select pg_temp.is_(pg_temp.keys(pg_temp.me(23)), 'draft 30 left_for_id_check card=false parts=- - -', 'at the ID check: to compare with, no card');
select pg_temp.is_(concat_ws(' ', coalesce(pg_temp.me(24) ->> 'stage', 'none'), coalesce(pg_temp.me(25) ->> 'stage', 'none'), coalesce(pg_temp.me(26) ->> 'stage', 'none')), 'none none none', 'too old, sent, or no amount: nothing');

-- saving
select pg_temp.is_((select count(*)::text from pg_proc where proname = 'save_loan_request_draft'), '1', 'one function, so five inputs are never two things');
create function pg_temp.five(n int, p_amount numeric, p_step text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', public.u(n)::text, false); set local role authenticated; perform public.save_loan_request_draft(p_amount => p_amount, p_repay => p_amount + 4, p_reason => 'Rent', p_due_date => '2027-01-12', p_stopped_at => p_step); reset role; end $$;
create function pg_temp.eight(n int, p_amount numeric, p_step text, p_parts boolean, p_code text, p_steps jsonb) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', public.u(n)::text, false); set local role authenticated; perform public.save_loan_request_draft(p_amount, p_amount + 4, 'Rent', '2027-01-12', p_step, p_parts, p_code, p_steps); reset role; end $$;
insert into public.users (id, market) select public.u(n), 'PH' from generate_series(31, 34) n;
insert into public.referral_codes (id, code) values (public.u(901), 'SAMPLE'), (public.u(902), 'OTHER');
update public.users set redeemed_referral_code_id = public.u(901) where id = public.u(31);
select pg_temp.eight(31, 80, 'papers', true, ' sample ', '{"contacts": true, "about_you": false, "wallet": true, "video_call": "yes"}') \g /dev/null
select pg_temp.is_(pg_temp.keys(pg_temp.me(31)), 'draft 80 papers card=true parts=true {"contacts": true, "about_you": false} SAMPLE', 'the three come back; other keys and other words are dropped');
select pg_temp.is_(pg_temp.me(31) ->> 'referral', format('{"id": "%s", "code": "SAMPLE", "boost_amount": 0}', public.u(901)), 'the referral as the form gives it');
select pg_temp.five(31, 80, 'video_answers') \g /dev/null
select pg_temp.is_(pg_temp.keys(pg_temp.me(31)), 'draft 80 video_answers card=true parts=true {"contacts": true, "about_you": false} SAMPLE', 'an old page wipes nothing');
select pg_temp.eight(31, 80, 'papers', null, null, '{"video_call": true}') \g /dev/null
select pg_temp.is_(pg_temp.keys(pg_temp.me(31)), 'draft 80 papers card=true parts=true {"contacts": true, "about_you": false, "video_call": true} SAMPLE', 'one more step is added to the others');
select pg_temp.five(31, 90, 'papers') \g /dev/null
select pg_temp.is_(pg_temp.keys(pg_temp.me(31)), 'draft 90 papers card=true parts=- {"contacts": true, "about_you": false, "video_call": true} SAMPLE', 'another amount from an old page: parts are not known any more');
select pg_temp.eight(31, 90, 'papers', false, null, null) \g /dev/null
select pg_temp.is_(pg_temp.me(31) ->> 'pay_in_parts', 'false', '"all at once" is an answer too');

-- the referral is what the account says
update public.referral_codes set is_active = false where code = 'SAMPLE';
select pg_temp.is_(pg_temp.me(31) -> 'referral' ->> 'code', 'SAMPLE', 'switched off after they used it: still theirs, as in the form');
select pg_temp.eight(31, 90, 'papers', null, 'OTHER', null) \g /dev/null
select pg_temp.is_(coalesce(pg_temp.me(31) ->> 'referral', 'null'), 'null', 'a code that is not on their account: null');
select pg_temp.eight(32, 90, 'papers', null, 'SAMPLE', null) \g /dev/null
select pg_temp.is_(coalesce(pg_temp.me(32) ->> 'referral', 'null'), 'null', 'nor on somebody else''s');
select pg_temp.eight(32, 90, 'papers', null, repeat('A', 41), null) \g /dev/null
select pg_temp.is_((select referral_code from public.loan_request_drafts where user_id = public.u(32)), 'SAMPLE', 'too long is no code: what was there stays');

-- sent, or a week without a word
select pg_temp.eight(33, 80, 'papers', true, 'SAMPLE', '{"contacts": true}') \g /dev/null
insert into public.loans (borrower_user_id, loan_amount) values (public.u(33), 80);
select pg_temp.is_(pg_temp.me(33) ->> 'stage', 'sent', 'sent');
delete from public.loans where borrower_user_id = public.u(33);
select pg_temp.five(33, 80, 'papers') \g /dev/null
select pg_temp.is_((select concat_ws(' ', coalesce(pay_in_parts::text, '-'), coalesce(referral_code, '-'), coalesce(steps_done::text, '-')) from public.loan_request_drafts where user_id = public.u(33)), '- - -', 'the next one starts without the three');
select pg_temp.eight(33, 80, 'papers', true, 'SAMPLE', '{"contacts": true}') \g /dev/null
update public.loan_request_drafts set updated_at = now() - interval '8 days' where user_id = public.u(33);
select pg_temp.eight(33, 80, 'papers', null, null, '{"about_you": true}') \g /dev/null
select pg_temp.is_((select concat_ws(' ', coalesce(pay_in_parts::text, '-'), coalesce(referral_code, '-'), steps_done::text) from public.loan_request_drafts where user_id = public.u(33)), '- - {"about_you": true}', 'and so does one after a week');

-- who
select pg_temp.is_(coalesce(pg_temp.me(34) ->> 'stage', 'none'), 'none', 'another person sees nothing of it');
do $$ declare n int; begin perform set_config('request.jwt.claim.sub', public.u(34)::text, false); set local role authenticated; select count(*) into n from public.loan_request_drafts; reset role; if n <> 0 then raise exception 'FAILED: reads the table'; end if; end $$;
select pg_temp.is_(concat_ws(' ', has_function_privilege('anon', 'public.save_loan_request_draft(numeric,numeric,text,text,text,boolean,text,jsonb)', 'execute'), has_function_privilege('authenticated', 'public.save_loan_request_draft(numeric,numeric,text,text,text,boolean,text,jsonb)', 'execute'),
  has_function_privilege('authenticated', 'app_private.draft_referral(uuid,text)', 'execute')), 'f t f', 'only signed in, and only through the two doors');
\endif
