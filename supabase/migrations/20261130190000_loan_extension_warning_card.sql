-- "We added N days — one-time warning" card (George, 2026-11-30).
-- When the team gives a borrower extra days because they didn't tell us beforehand, the extension row is
-- flagged borrower_warning = true. Their dashboard then shows the new due date plus a warning that next
-- time they must tell us before the due date. Shown only while that loan is still unpaid.
-- Plain extensions (goodwill, outages) keep borrower_warning = false and show no card.

alter table public.loan_extensions
  add column if not exists borrower_warning boolean not null default false;

-- Never returns the internal reason text: only days, new due date and whether it was a warning.
create or replace function public.my_extension_warning()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select jsonb_build_object(
        'show', true,
        'days', e.days_extended,
        -- due_date is the borrower's calendar day at midnight UTC.
        'due_date', to_char(l.due_date at time zone 'UTC', 'YYYY-MM-DD')
      )
      from public.loan_extensions e
      join public.loans l on l.id = e.loan_id
      where l.borrower_user_id = auth.uid()
        and e.borrower_warning
        and l.loan_status = 'Lent'
        and l.repayment_status is distinct from 'Paid'
        and l.repaid_at is null
        and l.refunded_at is null
        and l.offplatform_settled_at is null
      order by e.created_at desc
      limit 1
    ),
    jsonb_build_object('show', false)
  );
$$;

revoke all on function public.my_extension_warning() from public, anon;
grant execute on function public.my_extension_warning() to authenticated;
