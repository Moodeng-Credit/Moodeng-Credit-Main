-- Wrong-network recovery covers World Chain too (PDAX lists it next to Base; 2026-12-03). The Openfort factory +
-- account code are deployed there by our gas wallet (_shared/wrongNetwork.ts ensureOpenfortContracts).
alter table public.wrong_network_funds drop constraint if exists wrong_network_funds_chain_check;
alter table public.wrong_network_funds add constraint wrong_network_funds_chain_check
  check (chain = any (array['ethereum', 'polygon', 'arbitrum', 'optimism', 'avalanche', 'worldchain']));
