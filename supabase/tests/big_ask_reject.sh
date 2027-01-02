#!/bin/bash
# Runs 20270103200000_big_ask_reject.sql, then 20270103223000_big_ask_reject_narrower.sql twice, on a throwaway local Postgres (PGHOST / PGPORT / PGUSER point at it).
# Made-up people and words only.
set -euo pipefail
cd "$(dirname "$0")/../.."
db=big_ask_$$
trap 'dropdb --if-exists "$db" 2>/dev/null' EXIT
quiet() { PGOPTIONS="-c client_min_messages=error" psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@" >/dev/null; }
createdb "$db"
quiet <<'SQL'
create schema vault; create schema net;
create table vault.decrypted_secrets (name text, decrypted_secret text);
insert into vault.decrypted_secrets values ('SUPABASE_PROJECT_URL', 'http://x'), ('SUPABASE_SECRET_KEY', 'k');
create table public.calls (body jsonb);
create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds int) returns bigint language sql as $$ insert into public.calls values (body); select 1::bigint $$;
create table public.telegram_bot_settings (key text primary key, value text, description text);
create table public.users (id uuid primary key, user_role text, loan_access_status text default 'none', market text, preferred_locale text, timezone text);
create table public.loans (borrower_user_id uuid, lender_user_id uuid);
create table public.pre_screenings (user_id uuid, team_decision text, sent_at timestamptz);
create table public.messenger_contacts (contact_id text primary key, user_id uuid);
create table public.messenger_contact_events (id bigserial, contact_id text, user_id uuid, kind text, occurred_at timestamptz default now(), payload jsonb);
SQL
quiet -f supabase/migrations/20270103200000_big_ask_reject.sql
quiet -f supabase/migrations/20270103200000_big_ask_reject.sql
quiet -f supabase/migrations/20270103223000_big_ask_reject_narrower.sql
quiet -f supabase/migrations/20270103223000_big_ask_reject_narrower.sql
quiet <<'SQL'
-- words
do $$
declare r record;
begin
  for r in select * from (values
    ('i need 100k for hospital. please help', 100000), ('Can i borrow 5000', 5000), ('pwede po ba umutang ng 5,000', 5000),
    ('pahiram po 10k', 10000), ('can I loan 3000?', 3000), ('I need a loan of ₱20,000', 20000), ('can i get 5k loan', 5000),
    ('I need to borrow 5000, I will pay on salary day', 5000), ('I want to apply for 10000 pesos', 10000),
    ('can i borrow 2000', null), ('hi is it possible to loan atleast 2k?', null), ('I borrowed 5000 before and paid', null),
    ('for me to reloan 10000', null), ('my salary is 15000', null), ('I need to pay 5000', null), ('my loan of 8000', null),
    ('i am not applying for 50k loan', null), ('I dont need 5000', null), ('$15 to borrow and $17.50', null),
    ('the balance is 8000', null), ('how much can i borrow?', null), ('I need 5 days', null), ('I need a loan, I earn 15000', null),
    ('MDNG-67E42A', null), ('i need it by 2027', null),
    ('can i borrow rp 500000', null), ('pinjam 500000 rupiah', null), ('can i borrow 2 juta', null), ('I need rp500000', null), ('can i borrow 500rb', null), ('can i borrow 2 jt', null),
    ('can i borrow 500000 rupiah', null), ('can i borrow IDR 500,000', null), ('can i borrow 5000 ribu', null)
  ) v(msg, want) loop
    if app_private.big_ask_amount(r.msg) is distinct from r.want::numeric then
      raise exception 'words: "%" gave %, want %', r.msg, app_private.big_ask_amount(r.msg), r.want;
    end if;
  end loop;
end $$;

-- people: only a1 (new) and a2 (linked through the contact, account made after writing; sign-up begun, not sent) are rejected.
-- b5 is in Indonesia, b6 has sent the sign-up.
insert into public.users (id, loan_access_status) values
  ('00000000-0000-0000-0000-0000000000a1', 'none'), ('00000000-0000-0000-0000-0000000000a2', 'none'),
  ('00000000-0000-0000-0000-0000000000b1', 'approved'), ('00000000-0000-0000-0000-0000000000b2', 'rejected'),
  ('00000000-0000-0000-0000-0000000000b3', 'none'), ('00000000-0000-0000-0000-0000000000b4', 'none'),
  ('00000000-0000-0000-0000-0000000000b6', 'none');
insert into public.users (id, market) values ('00000000-0000-0000-0000-0000000000b5', 'ID');
insert into public.users (id, preferred_locale, timezone) values ('00000000-0000-0000-0000-0000000000b7', 'id', null), ('00000000-0000-0000-0000-0000000000b8', 'en', 'Asia/Jakarta');
insert into public.loans values ('00000000-0000-0000-0000-0000000000b3', null);
insert into public.pre_screenings (user_id, team_decision, sent_at) values ('00000000-0000-0000-0000-0000000000b4', 'good', null),
  ('00000000-0000-0000-0000-0000000000b6', null, now()), ('00000000-0000-0000-0000-0000000000a2', null, null);
insert into public.messenger_contacts values ('c2', '00000000-0000-0000-0000-0000000000a2');
insert into public.messenger_contact_events (contact_id, user_id, kind, payload)
select c, u::uuid, 'message', jsonb_build_object('info', jsonb_build_object('message', jsonb_build_object('channel_data', jsonb_build_object('message', jsonb_build_object('text', 'can i borrow 5000')))))
from (values ('c1', '00000000-0000-0000-0000-0000000000a1'), ('c2', null), ('c3', '00000000-0000-0000-0000-0000000000b1'),
  ('c4', '00000000-0000-0000-0000-0000000000b2'), ('c5', '00000000-0000-0000-0000-0000000000b3'), ('c6', '00000000-0000-0000-0000-0000000000b4'),
  ('c7', '00000000-0000-0000-0000-0000000000b5'), ('c8', '00000000-0000-0000-0000-0000000000b6'),
  ('c9', '00000000-0000-0000-0000-0000000000b7'), ('c10', '00000000-0000-0000-0000-0000000000b8')) v(c, u);

do $$
begin
  if app_private.big_ask_sweep() ->> 'off' is distinct from 'true' then raise exception 'off must do nothing'; end if;
  update public.telegram_bot_settings set value = 'on' where key = 'big_ask_reject';
  if app_private.big_ask_sweep() ->> 'off' is distinct from 'true' then raise exception 'no start time must do nothing'; end if;
  update public.telegram_bot_settings set value = (now() + interval '1 hour')::text where key = 'big_ask_reject_since';
  if jsonb_array_length(app_private.big_ask_sweep() -> 'rejected') <> 0 then raise exception 'old messages must not count'; end if;
  update public.telegram_bot_settings set value = (now() - interval '1 hour')::text where key = 'big_ask_reject_since';
  if jsonb_array_length(app_private.big_ask_sweep() -> 'rejected') <> 2 then raise exception 'want two'; end if;
  if (select count(*) from public.calls where body ->> 'action' = 'reject_user' and right(body ->> 'user_id', 2) in ('a1', 'a2')) <> 2 then raise exception 'wrong calls'; end if;
  if jsonb_array_length(app_private.big_ask_sweep() -> 'rejected') <> 0 then raise exception 'asked twice'; end if;
end $$;
SQL
echo "big_ask_reject: all checks passed"
