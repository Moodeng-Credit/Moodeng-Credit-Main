// "Money in and out" (lib/moneyHistory + views/transactions/MoneyHistory): row labels, Manila dates, the 90-day
// window and "Show older", the wrong-network check (with mocked Alchemy answers) and the borrower words.
// Every address and hash here is made up.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearMoneyHistoryCache } from '@/hooks/useMoneyHistory';

import {
   checkNetwork,
   checkOtherNetworks,
   fetchAlchemyTransfers,
   type FetchTransfers,
   formatManila,
   hasOlder,
   type KnownItem,
   labelRow,
   loadLedger,
   loadOlder,
   type MoneyRow,
   OTHER_NETWORKS,
   parseMoneyHistoryContext,
   shouldAutoCheck,
   transferAmount,
   visibleRows,
   wrongNetworkVerdict
} from '@/lib/moneyHistory';
import MoneyHistory from '@/views/transactions/MoneyHistory';
import { MONEY_COPY } from '@/views/transactions/moneyHistoryCopy';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({ rpc: async () => ({ data: null, error: null }) }),
   isSupabaseBrowserConfigured: () => false
}));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn(), identify: vi.fn() } }));
vi.mock('@/components/support/MessengerChatButton', () => ({
   messengerSupportLinkProps: () => ({ href: '#messenger', onClick: () => undefined }),
   MessengerGlyph: () => null
}));

const ME = '0x000000000000000000000000000000000000b001';
const LENDER = '0x000000000000000000000000000000000000c001';
const VAULT = '0x000000000000000000000000000000000000f001';
const PDAX_ADDR = '0x000000000000000000000000000000000000e001';
const BANK_ADDR = '0x000000000000000000000000000000000000e002';
const STRANGER = '0x1234500000000000000000000000000000abcdef';

const row = (o: Partial<MoneyRow>): MoneyRow => ({
   id: 'h:log:1',
   hash: '0xaaa',
   direction: 'in',
   amount: 10,
   at: '2026-11-30T03:00:00Z',
   other: STRANGER,
   ...o
});

const KNOWN: KnownItem[] = [
   { k: 'loan', h: '0xfund' },
   { k: 'repay', h: '0xrepay' },
   { k: 'lender', a: LENDER },
   { k: 'vault', a: VAULT },
   { k: 'interest', h: '0xintback' },
   { k: 'deposit', h: '0xdep' },
   { k: 'cashout', h: '0xcash1', a: PDAX_ADDR, x: 'PDAX' },
   { k: 'cashout', h: '0xcash2', a: BANK_ADDR, x: 'GCash via Stableyard' },
   { k: 'cashout', h: '0xcash3', a: '0x000000000000000000000000000000000000e003', x: 'Bank QR via Stableyard' }
];

describe('labelRow', () => {
   it('loan funding by hash (case-insensitive)', () => {
      expect(labelRow(row({ hash: '0xFUND', other: '0x9999900000000000000000000000000000000001' }), KNOWN)).toEqual({ kind: 'loan' });
   });
   it('a funding hash on a money-OUT row is not a loan', () => {
      expect(labelRow(row({ hash: '0xfund', direction: 'out' }), KNOWN).kind).toBe('other');
   });
   it('repayment by hash', () => {
      expect(labelRow(row({ hash: '0xrepay', direction: 'out' }), KNOWN)).toEqual({ kind: 'repay' });
   });
   it('lender / vault address: in = loan, out = loan payment', () => {
      expect(labelRow(row({ other: LENDER.toUpperCase().replace('0X', '0x') }), KNOWN)).toEqual({ kind: 'loan' });
      expect(labelRow(row({ other: LENDER, direction: 'out' }), KNOWN)).toEqual({ kind: 'repay' });
      expect(labelRow(row({ other: VAULT, direction: 'out' }), KNOWN)).toEqual({ kind: 'repay' });
   });
   it('interest given back and Stableyard deposits by hash', () => {
      expect(labelRow(row({ hash: '0xintback' }), KNOWN)).toEqual({ kind: 'interest' });
      expect(labelRow(row({ hash: '0xdep' }), KNOWN)).toEqual({ kind: 'deposit' });
   });
   it('recorded cash-outs: exchange vs Stableyard bank / QR', () => {
      expect(labelRow(row({ hash: '0xcash1', direction: 'out' }), KNOWN)).toEqual({ kind: 'exchange', name: 'PDAX' });
      expect(labelRow(row({ hash: '0xcash2', direction: 'out' }), KNOWN)).toEqual({ kind: 'cashout', name: 'GCash' });
      expect(labelRow(row({ hash: '0xcash3', direction: 'out' }), KNOWN)).toEqual({ kind: 'cashout', name: 'Bank QR' });
   });
   it('a later send to a recognised exchange address (no record of its own) still names the exchange', () => {
      expect(labelRow(row({ hash: '0xnew', direction: 'out', other: PDAX_ADDR }), KNOWN)).toEqual({ kind: 'exchange', name: 'PDAX' });
   });
   it('money IN from an exchange address we only know as a cash-out destination stays "another account"', () => {
      expect(labelRow(row({ hash: '0xnew', direction: 'in', other: PDAX_ADDR }), KNOWN).kind).toBe('other');
   });
   it('hash wins over address', () => {
      expect(labelRow(row({ hash: '0xcash1', direction: 'out', other: LENDER }), KNOWN)).toEqual({ kind: 'exchange', name: 'PDAX' });
   });
   it('unknown: another account + short address', () => {
      expect(labelRow(row({ hash: '0xzzz' }), KNOWN)).toEqual({ kind: 'other', short: '0x1234…cdef' });
      expect(labelRow(row({ hash: '0xzzz' }), [])).toEqual({ kind: 'other', short: '0x1234…cdef' });
   });
   it('words for every label', () => {
      const en = MONEY_COPY.en.label;
      const fil = MONEY_COPY.fil.label;
      expect(en({ kind: 'loan' })).toBe('Loan from a lender');
      expect(en({ kind: 'repay' })).toBe('Loan payment');
      expect(en({ kind: 'cashout', name: 'GCash' })).toBe('Cash-out to GCash');
      expect(en({ kind: 'exchange', name: 'PDAX' })).toBe('Sent to PDAX');
      expect(en({ kind: 'other', short: 'x' })).toBe('Another account');
      expect(fil({ kind: 'exchange', name: 'PDAX' })).toBe('Ipinadala sa PDAX');
      expect(fil({ kind: 'deposit' })).toBe('Perang idinagdag mo');
   });
});

describe('formatManila', () => {
   const now = new Date('2026-12-01T05:00:00Z');
   it('shows Manila time (UTC+8), not the device zone', () => {
      expect(formatManila('2026-11-30T06:05:00Z', 'en', now)).toBe('Nov 30, 2:05 PM');
   });
   it('crosses Manila midnight: 16:30 UTC is already the next day in Manila', () => {
      expect(formatManila('2026-11-30T16:30:00Z', 'en', now)).toBe('Dec 1, 12:30 AM');
      expect(formatManila('2026-11-30T15:59:00Z', 'en', now)).toBe('Nov 30, 11:59 PM');
   });
   it('adds the year when it is not this year in Manila (New Year in Manila comes 8 h early)', () => {
      expect(formatManila('2025-12-31T17:00:00Z', 'en', new Date('2026-01-05T00:00:00Z'))).toBe('Jan 1, 1:00 AM');
      expect(formatManila('2025-12-31T15:00:00Z', 'en', new Date('2026-01-05T00:00:00Z'))).toBe('Dec 31, 2025, 11:00 PM');
   });
   it('Filipino uses en-PH', () => {
      expect(formatManila('2026-11-30T06:05:00Z', 'fil', now)).toMatch(/^Nov 30, 2:05\s?(PM|pm)$/);
   });
   it('bad input = empty', () => {
      expect(formatManila('', 'en', now)).toBe('');
      expect(formatManila('nope', 'en', now)).toBe('');
   });
});

describe('parseMoneyHistoryContext', () => {
   it('anything but on:true is off', () => {
      expect(parseMoneyHistoryContext(null).on).toBe(false);
      expect(parseMoneyHistoryContext({ on: 'true' }).on).toBe(false);
      expect(parseMoneyHistoryContext({ on: false, address: ME }).address).toBe(null);
   });
   it('keeps known kinds, drops junk, lower-cases', () => {
      const c = parseMoneyHistoryContext({
         on: true,
         address: ME.toUpperCase().replace('0X', '0x'),
         known: [{ k: 'loan', h: '0xABC' }, { k: 'weird' }, null]
      });
      expect(c).toEqual({ on: true, address: ME, known: [{ k: 'loan', h: '0xabc', a: null, x: null }] });
   });
   it('a bad address is no address', () => {
      expect(parseMoneyHistoryContext({ on: true, address: 'not-an-address' }).address).toBe(null);
   });
});

// ---------------------------------------------------------------------------------------------------------------
// Ledger: a fake Alchemy that pages newest-first per direction.
// ---------------------------------------------------------------------------------------------------------------
const NOW = Date.parse('2026-12-01T05:00:00Z');
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
type T = {
   uniqueId: string;
   hash: string;
   from: string;
   to: string;
   value: number;
   metadata: { blockTimestamp: string };
   rawContract?: { address?: string };
};
const tx = (n: number, direction: 'in' | 'out', days: number, value = 5): T => ({
   uniqueId: `0x${direction}${n}:log:0`,
   hash: `0x${direction}${n}`,
   from: direction === 'in' ? STRANGER : ME,
   to: direction === 'in' ? ME : STRANGER,
   value,
   metadata: { blockTimestamp: daysAgo(days) }
});
function fakeBase(all: { in: T[]; out: T[] }, pageSize = 3) {
   const calls: string[] = [];
   const f: FetchTransfers = async ({ direction, pageKey }) => {
      calls.push(`${direction}:${pageKey ?? 0}`);
      const list = all[direction];
      const start = Number(pageKey ?? 0);
      const transfers = list.slice(start, start + pageSize);
      const next = start + pageSize < list.length ? String(start + pageSize) : null;
      return { transfers, pageKey: next };
   };
   return { f, calls };
}

describe('ledger: last 90 days, then Show older', () => {
   // 'in' newest first: 1, 10, 40, 80, 100, 200 days; 'out': 2, 95, 120 days. Page size 3 forces paging.
   const data = () => ({
      in: [tx(1, 'in', 1), tx(2, 'in', 10), tx(3, 'in', 40), tx(4, 'in', 80), tx(5, 'in', 100), tx(6, 'in', 200)],
      out: [tx(1, 'out', 2), tx(2, 'out', 95), tx(3, 'out', 120)]
   });

   it('first load shows exactly the last 90 days, merged newest first', async () => {
      const { f } = fakeBase(data());
      const l = await loadLedger(ME, f, NOW);
      expect(visibleRows(l).map((r) => r.hash)).toEqual(['0xin1', '0xout1', '0xin2', '0xin3', '0xin4']);
      expect(hasOlder(l)).toBe(true);
   });

   it('Show older adds the next N across both directions, in time order, without gaps', async () => {
      const { f } = fakeBase(data());
      let l = await loadLedger(ME, f, NOW);
      l = await loadOlder(l, f, 2);
      expect(visibleRows(l).map((r) => r.hash)).toEqual(['0xin1', '0xout1', '0xin2', '0xin3', '0xin4', '0xout2', '0xin5']);
      expect(hasOlder(l)).toBe(true);
      l = await loadOlder(l, f, 2);
      expect(
         visibleRows(l)
            .map((r) => r.hash)
            .slice(-2)
      ).toEqual(['0xout3', '0xin6']);
      expect(hasOlder(l)).toBe(false);
   });

   it('drops dust / zero (address-poisoning) transfers', async () => {
      const { f } = fakeBase({ in: [tx(1, 'in', 1, 0), tx(2, 'in', 2, 0.001), tx(3, 'in', 3, 1)], out: [] });
      const l = await loadLedger(ME, f, NOW);
      expect(visibleRows(l).map((r) => r.hash)).toEqual(['0xin3']);
   });

   it('several transfers in one transaction stay separate rows', async () => {
      const a = tx(1, 'in', 1);
      const b = { ...tx(1, 'in', 1, 2), uniqueId: '0xin1:log:7' };
      const { f } = fakeBase({ in: [a, b], out: [] });
      const l = await loadLedger(ME, f, NOW);
      expect(visibleRows(l)).toHaveLength(2);
   });

   it('auto wrong-network check only when nothing came in during the window', async () => {
      const none = await loadLedger(ME, fakeBase({ in: [tx(1, 'in', 120)], out: [tx(1, 'out', 3)] }).f, NOW);
      expect(shouldAutoCheck(none)).toBe(true);
      const some = await loadLedger(ME, fakeBase(data()).f, NOW);
      expect(shouldAutoCheck(some)).toBe(false);
   });

   it('a failing chain read rejects (the page shows "Try again", never an empty history)', async () => {
      const f: FetchTransfers = async () => {
         throw new Error('down');
      };
      await expect(loadLedger(ME, f, NOW)).rejects.toThrow('down');
   });
});

// ---------------------------------------------------------------------------------------------------------------
// Wrong network, with mocked Alchemy JSON-RPC answers (through the real fetcher).
// ---------------------------------------------------------------------------------------------------------------
type Answer = { status?: number; body: unknown } | 'throw';
const realFetch = globalThis.fetch;
let rpcLog: { network: string; params: Record<string, unknown> }[] = [];
function mockAlchemy(answer: (network: string, params: Record<string, unknown>) => Answer) {
   rpcLog = [];
   globalThis.fetch = (async (url: string, init?: RequestInit) => {
      const network = /https:\/\/([a-z-]+)\.g\.alchemy\.com/.exec(String(url))?.[1] ?? '?';
      const params = (JSON.parse(String(init?.body ?? '{}')).params?.[0] ?? {}) as Record<string, unknown>;
      rpcLog.push({ network, params });
      const a = answer(network, params);
      if (a === 'throw') throw new TypeError('Failed to fetch');
      return new Response(JSON.stringify(a.body), { status: a.status ?? 200, headers: { 'content-type': 'application/json' } });
   }) as typeof fetch;
}
const empty = { body: { jsonrpc: '2.0', id: 1, result: { transfers: [] } } };
const found = (o: Record<string, unknown>) => ({ body: { jsonrpc: '2.0', id: 1, result: { transfers: [o] } } });

describe('wrong-network check', () => {
   afterEach(() => {
      globalThis.fetch = realFetch;
   });

   it('asks each of the five networks for money RECEIVED by this address, filtered to canonical USDC/USDT', async () => {
      mockAlchemy(() => empty);
      const checks = await checkOtherNetworks(ME, fetchAlchemyTransfers, NOW);
      expect(rpcLog.map((r) => r.network).sort()).toEqual(['arb-mainnet', 'bnb-mainnet', 'eth-mainnet', 'opt-mainnet', 'polygon-mainnet']);
      for (const r of rpcLog) {
         expect(r.params.toAddress).toBe(ME);
         expect(r.params.fromAddress).toBeUndefined();
         const net = OTHER_NETWORKS.find((n) => n.network === r.network)!;
         expect(r.params.contractAddresses).toEqual(net.tokens.map((t) => t.address));
      }
      expect(wrongNetworkVerdict(checks)).toEqual({ kind: 'none' });
   });

   it('finds USDC that landed on Polygon (and USDT on BNB with 18 decimals via rawContract)', async () => {
      mockAlchemy((network) => {
         if (network === 'polygon-mainnet')
            return found({
               hash: '0xpoly',
               value: 25,
               rawContract: { address: '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359' },
               metadata: { blockTimestamp: daysAgo(2) }
            });
         if (network === 'bnb-mainnet')
            return found({
               hash: '0xbnb',
               value: null,
               rawContract: {
                  address: '0x55d398326f99059ff775485246999027b3197955',
                  value: '0x' + (12n * 10n ** 18n + 5n * 10n ** 17n).toString(16),
                  decimal: '0x12'
               },
               metadata: { blockTimestamp: daysAgo(5) }
            });
         return empty;
      });
      const v = wrongNetworkVerdict(await checkOtherNetworks(ME, fetchAlchemyTransfers, NOW));
      expect(v.kind).toBe('found');
      if (v.kind !== 'found') return;
      expect(v.items.map((i) => [i.name, i.amount, i.symbol])).toEqual([
         ['Polygon', 25, 'USDC'],
         ['BNB Chain', 12.5, 'USDT']
      ]);
   });

   it('ignores look-alike tokens, dust and anything older than 90 days', async () => {
      mockAlchemy((network) =>
         network === 'eth-mainnet'
            ? {
                 body: {
                    result: {
                       transfers: [
                          {
                             hash: '0xfake',
                             value: 500,
                             rawContract: { address: '0x00000000000000000000000000000000000fa4e1' },
                             metadata: { blockTimestamp: daysAgo(1) }
                          },
                          {
                             hash: '0xdust',
                             value: 0.001,
                             rawContract: { address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48' },
                             metadata: { blockTimestamp: daysAgo(1) }
                          },
                          {
                             hash: '0xold',
                             value: 40,
                             rawContract: { address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48' },
                             metadata: { blockTimestamp: daysAgo(91) }
                          }
                       ]
                    }
                 }
              }
            : empty
      );
      expect(wrongNetworkVerdict(await checkOtherNetworks(ME, fetchAlchemyTransfers, NOW))).toEqual({ kind: 'none' });
   });

   it('a network that fails is "could not check", never "nothing there"', async () => {
      mockAlchemy((network) => (network === 'arb-mainnet' ? 'throw' : network === 'opt-mainnet' ? { status: 429, body: {} } : empty));
      const checks = await checkOtherNetworks(ME, fetchAlchemyTransfers, NOW);
      expect(
         checks
            .filter((c) => !c.ok)
            .map((c) => c.name)
            .sort()
      ).toEqual(['Arbitrum', 'Optimism']);
      expect(wrongNetworkVerdict(checks)).toEqual({ kind: 'unknown' });
   });

   it('a JSON-RPC error answer counts as a failure too', async () => {
      mockAlchemy(() => ({ body: { jsonrpc: '2.0', id: 1, error: { code: -32600, message: 'unsupported' } } }));
      const c = await checkNetwork(OTHER_NETWORKS[4], ME, fetchAlchemyTransfers, NOW);
      expect(c.ok).toBe(false);
   });

   it('a find wins even when another network failed; newest per network', async () => {
      mockAlchemy((network) =>
         network === 'eth-mainnet'
            ? 'throw'
            : network === 'arb-mainnet'
              ? {
                   body: {
                      result: {
                         transfers: [
                            {
                               hash: '0xa1',
                               value: 7,
                               rawContract: { address: '0xaf88d065e77c8cc2239327c5edb3a432268e5831' },
                               metadata: { blockTimestamp: daysAgo(1) }
                            },
                            {
                               hash: '0xa2',
                               value: 3,
                               rawContract: { address: '0xff970a61a04b1ca14834a43f5de4533ebddb5cc8' },
                               metadata: { blockTimestamp: daysAgo(4) }
                            }
                         ]
                      }
                   }
                }
              : empty
      );
      const v = wrongNetworkVerdict(await checkOtherNetworks(ME, fetchAlchemyTransfers, NOW));
      expect(v).toMatchObject({ kind: 'found', items: [{ name: 'Arbitrum', amount: 7, hash: '0xa1' }] });
   });

   it('transferAmount falls back to the raw amount over decimals', () => {
      expect(transferAmount({ value: null, rawContract: { value: '0x4c4b40', decimal: '0x6' } })).toBe(5);
      expect(transferAmount({ value: null, rawContract: {} })).toBe(0);
   });
});

// ---------------------------------------------------------------------------------------------------------------
// The view: what the borrower sees for each answer (mocked Alchemy).
// ---------------------------------------------------------------------------------------------------------------
describe('MoneyHistory view', () => {
   let container: HTMLDivElement;
   let root: Root;
   beforeEach(() => {
      clearMoneyHistoryCache();
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      container.remove();
      globalThis.fetch = realFetch;
   });
   const settle = async (ms = 50) => {
      await act(async () => {
         await new Promise((r) => setTimeout(r, ms));
      });
   };
   const ctx = { on: true, address: ME, known: KNOWN };
   const baseIn = (network: string, params: Record<string, unknown>, transfers: unknown[]) =>
      network === 'base-mainnet' && params.toAddress ? { body: { result: { transfers } } } : null;

   it('rows: label, Manila time, amount sign, Basescan link; no wrong-network card when money came in', async () => {
      mockAlchemy((network, params) => {
         if (network !== 'base-mainnet') return empty;
         if (params.toAddress)
            return {
               body: {
                  result: {
                     transfers: [
                        {
                           uniqueId: '0xfund:log:1',
                           hash: '0xfund',
                           from: LENDER,
                           to: ME,
                           value: 40,
                           metadata: { blockTimestamp: new Date(Date.now() - 3_600_000).toISOString() }
                        }
                     ]
                  }
               }
            };
         return {
            body: {
               result: {
                  transfers: [
                     {
                        uniqueId: '0xcash2:log:1',
                        hash: '0xcash2',
                        from: ME,
                        to: BANK_ADDR,
                        value: 15.5,
                        metadata: { blockTimestamp: new Date(Date.now() - 1_800_000).toISOString() }
                     }
                  ]
               }
            }
         };
      });
      await act(async () => root.render(h(MoneyHistory, { context: ctx, lang: 'en' })));
      await settle();
      const rows = [...container.querySelectorAll('[data-testid="money-row"]')];
      expect(rows.map((r) => r.querySelector('p')?.textContent)).toEqual(['Cash-out to GCash', 'Loan from a lender']);
      expect(rows[0].textContent).toContain('−$15.50');
      expect(rows[1].textContent).toContain('+$40.00');
      expect(rows[0].querySelector('a')?.getAttribute('href')).toBe('https://basescan.org/tx/0xcash2');
      expect(container.querySelector('[data-testid="wrong-network-card"]')).toBeNull();
      // No other network asked: money came in, and nobody tapped.
      expect(rpcLog.every((r) => r.network === 'base-mainnet')).toBe(true);
   });

   it('nothing came in on Base + USDC on Arbitrum → the card shows on its own with the Messenger button', async () => {
      mockAlchemy((network, params) => {
         if (network === 'arb-mainnet')
            return found({
               hash: '0xarb',
               value: 20,
               rawContract: { address: '0xaf88d065e77c8cc2239327c5edb3a432268e5831' },
               metadata: { blockTimestamp: new Date(Date.now() - 86_400_000).toISOString() }
            });
         return baseIn(network, params, []) ?? empty;
      });
      await act(async () => root.render(h(MoneyHistory, { context: ctx, lang: 'en' })));
      await settle(80);
      const card = container.querySelector('[data-testid="wrong-network-card"]');
      expect(card?.getAttribute('data-verdict')).toBe('found');
      expect(card?.textContent).toContain('We see $20.00 arrived on Arbitrum, not Base.');
      expect(card?.textContent).toContain("Moodeng only uses Base. Message us and we'll help.");
      expect(card?.querySelector('a')?.getAttribute('href')).toBe('#messenger');
      expect(card?.textContent).not.toMatch(/recover|refund|get it back|guarantee/i);
   });

   it('nothing anywhere: no card on its own; "I sent money and it\'s not here" → the plain answer', async () => {
      mockAlchemy(() => empty);
      await act(async () => root.render(h(MoneyHistory, { context: ctx, lang: 'en' })));
      await settle(80);
      expect(container.querySelector('[data-testid="wrong-network-card"]')).toBeNull();
      expect(container.textContent).toContain('No money in or out in the last 90 days.');
      await act(async () => (container.querySelector('[data-testid="not-here"]') as HTMLButtonElement).click());
      await settle(80);
      const card = container.querySelector('[data-testid="wrong-network-card"]');
      expect(card?.getAttribute('data-verdict')).toBe('none');
      expect(card?.textContent).toContain("We don't see it on other networks either.");
   });

   it('tap while one network is down → "couldn\'t check", in Filipino too', async () => {
      mockAlchemy((network) => (network === 'bnb-mainnet' ? 'throw' : empty));
      await act(async () => root.render(h(MoneyHistory, { context: ctx, lang: 'fil' })));
      await settle(80);
      // The automatic check found nothing (and one network failed): it stays quiet.
      expect(container.querySelector('[data-testid="wrong-network-card"]')).toBeNull();
      await act(async () => (container.querySelector('[data-testid="not-here"]') as HTMLButtonElement).click());
      await settle(80);
      const card = container.querySelector('[data-testid="wrong-network-card"]');
      expect(card?.getAttribute('data-verdict')).toBe('unknown');
      expect(card?.textContent).toContain(MONEY_COPY.fil.unknown);
   });

   it('Base down → "Try again", not an empty list', async () => {
      mockAlchemy((network) => (network === 'base-mainnet' ? { status: 503, body: {} } : empty));
      await act(async () => root.render(h(MoneyHistory, { context: ctx, lang: 'en' })));
      await settle();
      expect(container.textContent).toContain("Can't load this right now.");
      expect(container.textContent).not.toContain('No money in or out');
   });

   it('no Moodeng account address yet → one plain line, no chain reads', async () => {
      mockAlchemy(() => empty);
      await act(async () => root.render(h(MoneyHistory, { context: { ...ctx, address: null }, lang: 'en' })));
      await settle();
      expect(container.textContent).toBe('Your Moodeng account is not set up yet.');
      expect(rpcLog).toHaveLength(0);
   });
});

describe('borrower words', () => {
   it('never say "wallet" (EN + Filipino, every line and label, aria labels included)', () => {
      for (const lang of ['en', 'fil'] as const) {
         const c = MONEY_COPY[lang];
         const lines: string[] = [];
         for (const v of Object.values(c)) if (typeof v === 'string') lines.push(v);
         lines.push(c.found('$1.00', 'Polygon'));
         for (const l of [
            { kind: 'loan' },
            { kind: 'repay' },
            { kind: 'interest' },
            { kind: 'deposit' },
            { kind: 'cashout', name: 'X' },
            { kind: 'exchange', name: 'X' },
            { kind: 'other', short: 'x' }
         ] as const)
            lines.push(c.label(l));
         expect(lines.length).toBeGreaterThan(20);
         for (const line of lines) expect(line).not.toMatch(/wallet|pitaka/i);
      }
   });
   it('the rendered view says no "wallet" either', async () => {
      const container = document.createElement('div');
      const root = createRoot(container);
      mockAlchemy(() => empty);
      clearMoneyHistoryCache();
      await act(async () => root.render(h(MoneyHistory, { context: { on: true, address: ME, known: [] }, lang: 'fil' })));
      await act(async () => {
         await new Promise((r) => setTimeout(r, 80));
      });
      expect(container.innerHTML).not.toMatch(/wallet/i);
      await act(async () => root.unmount());
      globalThis.fetch = realFetch;
   });
});
