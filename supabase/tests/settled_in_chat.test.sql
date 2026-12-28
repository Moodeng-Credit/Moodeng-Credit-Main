-- Checks for 20261228190000_settled_in_chat (run by settled_in_chat.sh). Made-up people and papers only.
create function pg_temp.check(what text, got text, want text) returns text language sql as $$
  select case when got is not distinct from want then 'ok    ' else 'WRONG ' end || what || case when got is not distinct from want then '' else ': got ' || coalesce(got, 'null') || ', want ' || coalesce(want, 'null') end $$;
insert into public.users (id, preferred_locale, market, messenger_psid) values ('00000000-0000-0000-0000-0000000000a1', 'en', 'PH', 'psid1');
insert into public.income_documents (id, user_id) values ('00000000-0000-0000-0002-0000000000a1', '00000000-0000-0000-0000-0000000000a1');
create function pg_temp.ask(p text) returns void language sql as $$ update public.income_documents set questions = p::jsonb where id = '00000000-0000-0000-0002-0000000000a1';
  update public.income_documents set questions_asked_at = now() - interval '1 hour' where id = '00000000-0000-0000-0002-0000000000a1' $$;
create function pg_temp.open() returns text language sql as $$ select string_agg(q ->> 'id', ',') from jsonb_array_elements(public.paper_questions_to_tell(true) -> 'items' -> 0 -> 'open') q $$;
create function pg_temp.settle(p_qid text, p_user text default '00000000-0000-0000-0000-0000000000a1', p_words text default 'That is clear now') returns text language sql as $$
  select public.paper_question_settled('00000000-0000-0000-0002-0000000000a1', p_user::uuid, p_qid, p_words, now())::text $$;
select pg_temp.ask('[{"id": "p6", "en": "Send the other payments", "kind": "file"}, {"id": "q1", "en": "Who sent it?"}]');
select pg_temp.check('both are open, and the message knows which', pg_temp.open(), 'p6,q1');
select pg_temp.check('not on this paper: not saved', pg_temp.settle('zz'), 'false');
select pg_temp.check('somebody else''s paper: not saved', pg_temp.settle('p6', '00000000-0000-0000-0000-0000000000a2'), 'false');
select pg_temp.check('no words: not saved', pg_temp.settle('p6', p_words => ' '), 'false');
select pg_temp.check('nothing changed so far', pg_temp.open(), 'p6,q1');
select pg_temp.check('we said it is clear', pg_temp.settle('p6'), 'true');
select pg_temp.check('twice: still true', pg_temp.settle('p6'), 'true');
select pg_temp.check('kept once', (select jsonb_array_length(questions_settled)::text from public.income_documents where id = '00000000-0000-0000-0002-0000000000a1'), '1');
select pg_temp.check('the other one is still asked', pg_temp.open(), 'q1');
select pg_temp.check('it is not an answer', (select coalesce(answers, '[]'::jsonb)::text from public.income_documents where id = '00000000-0000-0000-0002-0000000000a1'), '[]');
select pg_temp.check('nothing is decided by it', (select decision from public.income_documents where id = '00000000-0000-0000-0002-0000000000a1'), null);
select pg_temp.settle('q1') \g /dev/null
select pg_temp.check('all settled: nobody to tell', jsonb_array_length(public.paper_questions_to_tell(true) -> 'items')::text, '0');
select pg_temp.ask('[{"id": "p6", "en": "Send the other payments", "kind": "file"}, {"id": "q1", "en": "Which bank is it?"}]');
select pg_temp.check('another question with the same id is asked', pg_temp.open(), 'q1');
select pg_temp.check('borrowers can''t call it', has_function_privilege('authenticated', 'public.paper_question_settled(uuid, uuid, text, text, timestamptz)', 'execute')::text, 'false');
