-- The tables 20270102140000 reads and team_posts_close.test.sql does not make, with the columns it reads.
alter table public.telegram_bot_settings add column if not exists description text;
alter table public.team_post_rules add column if not exists area text;
alter table public.users add column if not exists is_test boolean, add column if not exists loan_access_approved_at timestamptz;
alter table public.loans add column if not exists is_test boolean, add column if not exists loan_amount numeric, add column if not exists total_repayment_amount numeric,
  add column if not exists repaid_amount numeric, add column if not exists repaid_at timestamptz;
alter table public.loan_extensions add column if not exists new_due_date timestamptz;
create table public.team_posts (user_id uuid, chat_id text, message_id bigint, title text, first_at timestamptz default now(), last_at timestamptz default now());
create table public.admin_users (user_id uuid, active boolean);
create table public.team_post_counts (hour timestamptz, chat_id text, level text, label text, n int, primary key (hour, chat_id, level, label));
create table public.loan_not_counted (loan_id uuid);
create table public.auto_repays (loan_id uuid, status text, amount numeric, updated_at timestamptz);
create table public.repay_payment_facts (loan_id uuid, closed_loan boolean, created_at timestamptz default now());
create table public.withdrawals (borrower_user_id uuid, amount numeric, created_at timestamptz);
create table public.affiliate_payments (owner_user_id uuid, amount numeric, sent_at timestamptz);
create table public.referral_codes (id uuid, payout_amount numeric);
create table public.referral_code_payouts (referral_code_id uuid, owner_user_id uuid, amount numeric, status text, paid_at timestamptz, paid_by text);
create table public.interest_refunds (user_id uuid, amount_usd numeric, status text, sent_at timestamptz, tx_hash text, voucher_claim_id uuid);
create table public.credit_facility_ledger (kind text, amount_usd numeric, occurred_at timestamptz);
create table public.loan_refunds (loan_id uuid, amount numeric, created_at timestamptz);
create table public.lender_covers (loan_id uuid, amount numeric, created_at timestamptz);
create table public.call_outcomes (id bigserial, loan_id uuid, user_id uuid, outcome text, promised_on date, created_at timestamptz default now());
create table public.reminder_answers (loan_id uuid, answer text, handled_at timestamptz, created_at timestamptz default now());
create table public.widget_messages (conversation_id int, sender text, created_at timestamptz, channel_delivered_at timestamptz);
alter table public.widget_conversations add column id int, add column channel text;
create table public.promises (loan_id uuid, user_id uuid, kind text, day date, words text, said_at timestamptz);
create function app_private.chat_promises_now() returns table (loan_id uuid, user_id uuid, kind text, day date, words text, said_at timestamptz) language sql stable as 'select * from public.promises';
create function public.team_post_fixed_chats() returns text[] language sql stable as $$ select '{}'::text[] $$;
create function public.team_post_buttons_ok(a text, b text[]) returns boolean language sql immutable as 'select true';
