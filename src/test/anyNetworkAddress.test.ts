import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { anyNetworkFromResponse, pickAnyNetworkAddress } from '@/lib/anyNetworkAddress';

const WALLET = '0x53e2BC987a6A754DF541e0FDADf4Efd7D8dB9d33';
const ONE = '0x7A3cE51f9b0D2a4C68e1F35b7d90Ac2E4f6B3884';
const evm = (chain_id: number, address = ONE) => ({ chain_id, chain_family: 'evm', address });
const SOLANA = { chain_id: 10103, chain_family: 'solana', address: '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusV4FHjXc' };
const FULL = [evm(1), SOLANA, evm(137), evm(42161), evm(56), evm(8453)];

describe('pickAnyNetworkAddress (the one address Repay shows)', () => {
   it('is the address that takes Base, with the networks that share it, Base first', () => {
      expect(pickAnyNetworkAddress(FULL)).toEqual({ address: ONE, networks: ['Base', 'Ethereum', 'Polygon', 'Arbitrum', 'BNB'] });
   });

   it('is nothing without Base on it, or when Base stands alone', () => {
      expect(pickAnyNetworkAddress([evm(1), evm(137)])).toBeNull();
      expect(pickAnyNetworkAddress([evm(8453)])).toBeNull();
      expect(pickAnyNetworkAddress([evm(8453), evm(1, '0x1111111111111111111111111111111111111111')])).toBeNull();
      expect(pickAnyNetworkAddress([{ chain_id: 8453, address: 'not-an-address' }, evm(1)])).toBeNull();
      expect(pickAnyNetworkAddress([])).toBeNull();
      expect(pickAnyNetworkAddress(null)).toBeNull();
   });

   it('leaves a network on another address off the list', () => {
      const rows = [evm(8453), evm(1), evm(137, '0x2222222222222222222222222222222222222222')];
      expect(pickAnyNetworkAddress(rows)?.networks).toEqual(['Base', 'Ethereum']);
   });
});

describe('anyNetworkFromResponse (what Repay does with the server answer)', () => {
   const ok = { enabled: true, anyNetwork: true, settlementWallet: WALLET.toLowerCase(), addresses: FULL };

   it('uses the address when the switch covers them and it settles into the wallet Repay watches', () => {
      expect(anyNetworkFromResponse(ok, WALLET)?.address).toBe(ONE);
   });

   it('falls back to today’s flow for anything else', () => {
      expect(anyNetworkFromResponse(null, WALLET)).toBeNull();
      expect(anyNetworkFromResponse({ ...ok, enabled: false }, WALLET)).toBeNull();
      // an admin sees the Test lab card without the Repay switch: not enough for Repay
      expect(anyNetworkFromResponse({ ...ok, anyNetwork: undefined }, WALLET)).toBeNull();
      expect(anyNetworkFromResponse({ ...ok, anyNetwork: false }, WALLET)).toBeNull();
      expect(anyNetworkFromResponse({ ...ok, settlementWallet: '0x9999999999999999999999999999999999999999' }, WALLET)).toBeNull();
      expect(anyNetworkFromResponse({ ...ok, settlementWallet: null }, WALLET)).toBeNull();
      expect(anyNetworkFromResponse(ok, '')).toBeNull();
      expect(anyNetworkFromResponse({ ...ok, addresses: [evm(1), evm(137)] }, WALLET)).toBeNull();
      // never the wallet's own address dressed up as "any network"
      expect(anyNetworkFromResponse({ ...ok, addresses: [evm(8453, WALLET), evm(1, WALLET)] }, WALLET)).toBeNull();
   });
});

describe('Repay wiring', () => {
   const repay = readFileSync(resolve(__dirname, '../views/repay/Repay.tsx'), 'utf8');
   const fn = readFileSync(resolve(__dirname, '../../supabase/functions/stableyard-deposit-address/index.ts'), 'utf8');

   it('copies the pay-in address but still watches the wallet for the money', () => {
      expect(repay).toContain('await navigator.clipboard.writeText(payInAddress)');
      expect(repay).toContain("args: repayWalletAddress ? [repayWalletAddress as `0x${string}`] : undefined");
      expect(repay).toContain('args: repayWalletAddress ? { to: repayWalletAddress as `0x${string}` } : undefined');
   });

   it('skips the Base games only when the address is on, and waits while still asking', () => {
      expect(repay).toMatch(/renderCopyCard=\{\(card\) =>\s*anyNetworkOn \? \(\s*card\s*\) : anyNetwork\.status === 'loading'/);
      expect(repay).toContain('<BaseLessonGate key={activeSource.id} where="repay"');
   });

   it('the server answers the Repay ask only through the per-user switch, before making anything', () => {
      const ask = fn.indexOf('body?.anyNetwork === true && !anyNetwork');
      const make = fn.lastIndexOf('const account = await ensureAccount(admin, userId, wallet)');
      expect(ask).toBeGreaterThan(0);
      expect(make).toBeGreaterThan(ask);
      expect(fn).toContain('anyNetworkCovers(parseAnyNetworkSwitch(');
   });
});
