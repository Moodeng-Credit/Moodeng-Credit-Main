-- What only the dry run reads, and two made-up people for it. Run by what_telegram_did_not_tell.sh.
create table net.http_request_queue (id bigint);
create table cron.job (jobname text, schedule text);
create function app_private.loan_next_due_on(p uuid) returns date language sql as $$ select due_date::date from public.loans where id = p $$;
create function app_private.stuck_people_rows(p int) returns jsonb language sql as $$ select '[{"user_id": "00000000-0000-4000-8000-000000000002", "stage": "form"}]'::jsonb $$;
create table public.widget_messages (conversation_id int, sender text, created_at timestamptz);
alter table public.widget_conversations add column id int, add column channel text;
truncate public.loans, public.messenger_contacts, public.widget_conversations cascade;
insert into public.telegram_bot_settings (key, value) values ('kyc_alert_chat_id', '-7000002'), ('lender_group_chat_id', '-7000003'), ('area_money_in_chat_id', '-7000001'), ('team_post_plan', '{"on": true, "areas": ["money_in"]}');
update public.users set loan_access_approved_at = now() - interval '5 days' where id = '00000000-0000-4000-8000-000000000002';
insert into public.loans (id, borrower_user_id, loan_status, repayment_status, due_date) values ('20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'Lent', 'Unpaid', now() - interval '3 days');
insert into public.promises values ('20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'will_pay', now()::date - 2, '', now() - interval '4 days');
insert into public.messenger_contacts (contact_id, user_id) values ('c1', '00000000-0000-4000-8000-000000000001');
insert into public.widget_conversations (id, messenger_contact_id, channel) values (1, 'c1', 'messenger');
insert into public.widget_messages values (1, 'visitor', now() - interval '1 hour'), (1, 'visitor', now());
