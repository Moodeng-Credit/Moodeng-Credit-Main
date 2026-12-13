import { describe, expect, it } from 'vitest';

import { traceFundFlow, type UsdcTransfer } from '../../supabase/functions/_shared/fundFlowTrace';

// Addresses modeled on the 2026-08-15 incident (MoodengCreditFraudInvestigation.pdf).
const VINCENT = '0xb08e2d00000000000000000000000000000000cc3d';
const BRANDON = '0xe5d8a900000000000000000000000000000000005516'.slice(0, 42);
const LINKDROP = '0x1111111111111111111111111111111111111111';
const COINS_PH = '0x1792240eb745b7dbc638744e5191004a2361bb37';
const PERSONAL = '0x2222222222222222222222222222222222222222';

const USDC15 = 15_000000n; // 15 USDC at 6 decimals

describe('traceFundFlow — incident replay', () => {
   it('lands on the Coins.ph deposit and ignores the net-zero Linkdrop reversal', () => {
      const transfers: UsdcTransfer[] = [
         // 1. Brandon (lender) funds Vincent — inbound, not part of the outbound trace.
         { from: BRANDON, to: VINCENT, hash: '0x725b', value: USDC15, timestamp: '2026-08-15T12:24:51Z' },
         // 2. Vincent -> Linkdrop escrow (created)…
         { from: VINCENT, to: LINKDROP, hash: '0x3281', value: USDC15, timestamp: '2026-08-15T12:43:15Z' },
         // 3. …reversed ~2 min later back to Vincent (net zero).
         { from: LINKDROP, to: VINCENT, hash: '0xaf7e', value: USDC15, timestamp: '2026-08-15T12:45:01Z' },
         // 4. Vincent -> Coins.ph deposit — the real destination.
         { from: VINCENT, to: COINS_PH, hash: '0x494a', value: USDC15, timestamp: '2026-08-15T12:46:17Z' }
      ];

      const terminals = traceFundFlow({ rootWallet: VINCENT, transfers, internalAddresses: new Set() });

      expect(terminals).toHaveLength(1);
      expect(terminals[0].address).toBe(COINS_PH);
      expect(terminals[0].hopCount).toBe(1);
      expect(terminals[0].amountOut).toBe(USDC15);
      expect(terminals[0].txHashes).toEqual(['0x494a']);
      // The Linkdrop escrow must never surface as a destination.
      expect(terminals.some((t) => t.address === LINKDROP)).toBe(false);
   });

   it('walks THROUGH an internal intermediary wallet to the external off-ramp', () => {
      const transfers: UsdcTransfer[] = [
         { from: VINCENT, to: PERSONAL, hash: '0xaaa', value: USDC15, timestamp: '2026-08-15T13:00:00Z' },
         { from: PERSONAL, to: COINS_PH, hash: '0xbbb', value: USDC15, timestamp: '2026-08-15T13:05:00Z' }
      ];

      const terminals = traceFundFlow({
         rootWallet: VINCENT,
         transfers,
         internalAddresses: new Set([PERSONAL]),
         maxHops: 3
      });

      expect(terminals).toHaveLength(1);
      expect(terminals[0].address).toBe(COINS_PH);
      expect(terminals[0].hopCount).toBe(2);
   });

   it('returns no terminal when funds only bounce back to the borrower', () => {
      const transfers: UsdcTransfer[] = [
         { from: VINCENT, to: LINKDROP, hash: '0x1', value: USDC15, timestamp: '2026-08-15T12:43:15Z' },
         { from: LINKDROP, to: VINCENT, hash: '0x2', value: USDC15, timestamp: '2026-08-15T12:45:01Z' }
      ];
      const terminals = traceFundFlow({ rootWallet: VINCENT, transfers, internalAddresses: new Set() });
      expect(terminals).toHaveLength(0);
   });
});

// 2026-12-13: the walk followed a repayment into the lender's wallet and on into the next borrower's cash-out.
// Made-up addresses.
describe('traceFundFlow: only the borrower\'s own wallets are walked through', () => {
   const A = '0xaaaa000000000000000000000000000000000001'; // borrower A
   const A2 = '0xaaaa000000000000000000000000000000000002'; // A's other wallet
   const B = '0xbbbb000000000000000000000000000000000001'; // borrower B
   const LENDER = '0xcccc000000000000000000000000000000000001';
   const A_EXCHANGE = '0xeeee00000000000000000000000000000000000a';
   const B_EXCHANGE = '0xeeee00000000000000000000000000000000000b';
   const transfers: UsdcTransfer[] = [
      { from: LENDER, to: B, hash: '0xb1', value: USDC15, timestamp: '2026-10-29T12:11:00Z' }, // B is funded
      { from: B, to: B_EXCHANGE, hash: '0xb2', value: USDC15, timestamp: '2026-10-29T12:57:00Z' }, // B cashes out
      { from: LENDER, to: A, hash: '0xa1', value: USDC15, timestamp: '2026-11-11T07:44:00Z' }, // A is funded
      { from: A, to: A_EXCHANGE, hash: '0xa2', value: USDC15, timestamp: '2026-11-11T08:00:00Z' }, // A cashes out
      { from: A, to: LENDER, hash: '0xa3', value: 2n * USDC15, timestamp: '2026-12-01T09:00:00Z' }, // A repays (two loans' worth, so it is not read as a bounce)
      { from: LENDER, to: B, hash: '0xb3', value: USDC15, timestamp: '2026-12-02T09:00:00Z' } // the lender funds B again
   ];

   it('with every known wallet "ours" (the old list), the dates alone stop the link to B\'s EARLIER cash-out, not to a later one', () => {
      const wide = new Set([A, B, LENDER]);
      expect(traceFundFlow({ rootWallet: A, transfers, internalAddresses: wide }).map((t) => t.address)).toEqual([A_EXCHANGE]);
      const later: UsdcTransfer[] = [...transfers, { from: B, to: B_EXCHANGE, hash: '0xb4', value: USDC15, timestamp: '2026-12-02T10:00:00Z' }];
      expect(traceFundFlow({ rootWallet: A, transfers: later, internalAddresses: wide }).map((t) => t.address)).toContain(B_EXCHANGE);
      // The lender wallet as a stop is what ends it.
      expect(traceFundFlow({ rootWallet: A, transfers: later, internalAddresses: new Set(), stopAddresses: new Set([LENDER]) }).map((t) => t.address)).toEqual([A_EXCHANGE]);
   });

   it('a repayment to the lender ends the path: A\'s loan lands only at A\'s own exchange address', () => {
      const out = traceFundFlow({ rootWallet: A, transfers, internalAddresses: new Set(), stopAddresses: new Set([LENDER]), since: '2026-11-11T06:44:00Z' });
      expect(out.map((t) => t.address)).toEqual([A_EXCHANGE]);
      expect(out[0].hopCount).toBe(1);
   });

   it('money sent straight to another borrower\'s wallet IS a destination, and is not followed further', () => {
      const direct: UsdcTransfer[] = [...transfers, { from: A, to: B, hash: '0xa4', value: USDC15, timestamp: '2026-11-12T08:00:00Z' }];
      const out = traceFundFlow({ rootWallet: A, transfers: direct, internalAddresses: new Set(), stopAddresses: new Set([LENDER]) });
      expect(out.map((t) => t.address).sort()).toEqual([B, A_EXCHANGE].sort());
   });

   it('their own second wallet is walked through, but only for money that left after it arrived', () => {
      const own: UsdcTransfer[] = [
         { from: A2, to: B_EXCHANGE, hash: '0x01', value: USDC15, timestamp: '2026-11-01T00:00:00Z' }, // old, before the loan
         { from: A, to: A2, hash: '0x02', value: USDC15, timestamp: '2026-11-11T08:00:00Z' },
         { from: A2, to: A_EXCHANGE, hash: '0x03', value: USDC15, timestamp: '2026-11-11T09:00:00Z' }
      ];
      const out = traceFundFlow({ rootWallet: A, transfers: own, internalAddresses: new Set([A2]), stopAddresses: new Set([LENDER]) });
      expect(out.map((t) => [t.address, t.hopCount])).toEqual([[A_EXCHANGE, 2]]);
   });

   it('nothing from before the loan was funded counts', () => {
      const early: UsdcTransfer[] = [
         { from: A, to: B_EXCHANGE, hash: '0x10', value: USDC15, timestamp: '2026-10-01T00:00:00Z' },
         { from: A, to: A_EXCHANGE, hash: '0x11', value: USDC15, timestamp: '2026-11-11T08:00:00Z' }
      ];
      const out = traceFundFlow({ rootWallet: A, transfers: early, internalAddresses: new Set(), since: '2026-11-11T06:44:00Z' });
      expect(out.map((t) => t.address)).toEqual([A_EXCHANGE]);
   });
});
