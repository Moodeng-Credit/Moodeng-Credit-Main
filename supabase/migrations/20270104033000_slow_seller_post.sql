-- Repay in cash: the post "the seller has not released yet" (payAbroadOrdersRun.ts, nudgeSlowSellers) gets its own name and
-- mark in the team's group. Nothing else changes. Safe to run twice.
-- Rollback: delete from public.team_post_rules where pattern = '^🐢 Seller has not released yet · ';
insert into public.team_post_rules (position, pattern, level, label, urgent, active, area, note)
select 149, '^🐢 Seller has not released yet · ', 'act', 'seller is slow to release', true, true, 'money_in',
       'payAbroadOrdersRun.ts. The borrower paid and the seller holds the USDT: paste the ready message in the order chat, never cancel'
 where not exists (select 1 from public.team_post_rules t where t.pattern = '^🐢 Seller has not released yet · ');
