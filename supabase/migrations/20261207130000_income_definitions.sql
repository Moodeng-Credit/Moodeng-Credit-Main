-- Income definitions for every AI that reads borrower money (owner, 2026-12-07: "Yes, all AIs"). Today the readers
-- say "no income proof" / "looks good" as one yes/no and mix gross with net. With the setting on, each of their
-- system prompts ends with the shared definitions (supabase/functions/_shared/docMeaning.ts INCOME_DEFINITIONS,
-- applied by _shared/incomeDefinitions.ts): stated / gross / net pay, deductions vs debt, a paper that SAYS the pay
-- vs one where money LANDS, and what complete income proof needs.
--
--   telegram_bot_settings 'income_definitions'   'off' (default) | 'on'. Only exactly 'on' is on; anything else,
--                                                 missing or unreadable = off. Off = every prompt byte-identical
--                                                 to before. Read by the edge functions only (service role).
--
-- Seeds the setting only: no table, no function, no grant. Nothing about scores, pass marks, limits or automatic
-- approve / reject changes. Safe to run twice (an existing value, e.g. 'on', is kept).
--
-- ROLLBACK:
--   delete from public.telegram_bot_settings where key = 'income_definitions';
-- Tests: supabase/tests/income_definitions.test.sql.

insert into public.telegram_bot_settings (key, value) values ('income_definitions', 'off')
on conflict (key) do nothing;
