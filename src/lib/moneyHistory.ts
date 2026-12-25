import { getDateFormatterLocale } from '@/utils/dateFormatters';

import type { LocaleCode } from '@/i18n/translations';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { BASE_ALCHEMY_ID } from '@/lib/web3/baseAlchemy';

// "Money in and out" (switch telegram_bot_settings.money_history, migration 20261201170000): every USDC transfer of
// a borrower's Moodeng account on Base, newest first, with a plain label for the other side when we know it.
//
// Data: read in the browser from Alchemy's transfers API (alchemy_getAssetTransfers) with the app's public Base key
// (src/lib/web3/baseAlchemy.ts) — the same key answers Ethereum / Arbitrum / Optimism / Polygon / BNB, which the
// wrong-network check uses. What we know about the other side (a lender, a vault, a recorded cash-out, a Stableyard
// deposit) comes from public.money_history_context(), which is also the switch.
//
// Everything below the fetchers is pure (tested in src/test/moneyHistory.test.ts).

export type Direction = 'in' | 'out';

export interface MoneyRow {
   /** Alchemy uniqueId (hash:log:N) — one transaction can carry several transfers. */
   id: string;
   hash: string;
   direction: Direction;
   amount: number;
   /** ISO block time. */
   at: string;
   /** The other side's address (lower case). */
   other: string;
}

export type KnownKind = 'loan' | 'repay' | 'lender' | 'vault' | 'interest' | 'cashout' | 'deposit';
export interface KnownItem {
   k: KnownKind;
   h?: string | null;
   a?: string | null;
   x?: string | null;
}

export interface MoneyHistoryContext {
   on: boolean;
   address: string | null;
   known: KnownItem[];
}

export const MONEY_HISTORY_OFF: MoneyHistoryContext = { on: false, address: null, known: [] };

const ADDRESS = /^0x[0-9a-f]{40}$/;
/** Native USDC on Base (same as wagmiConfig's BASE_USDC_ADDRESS; kept here so this module stays light). */
export const BASE_USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const DAY_MS = 86_400_000;
export const WINDOW_DAYS = 90;
export const OLDER_STEP = 20;
/** Transfers below a cent are dust / address-poisoning spam, not money anyone moved. */
export const MIN_AMOUNT = 0.005;

// ---------------------------------------------------------------------------------------------------------------
// Switch + known counterparties
// ---------------------------------------------------------------------------------------------------------------

export function parseMoneyHistoryContext(raw: unknown): MoneyHistoryContext {
   if (!raw || typeof raw !== 'object') return MONEY_HISTORY_OFF;
   const v = raw as Record<string, unknown>;
   if (v.on !== true) return MONEY_HISTORY_OFF;
   const address = typeof v.address === 'string' && ADDRESS.test(v.address.toLowerCase()) ? v.address.toLowerCase() : null;
   const kinds: KnownKind[] = ['loan', 'repay', 'lender', 'vault', 'interest', 'cashout', 'deposit'];
   const known = (Array.isArray(v.known) ? (v.known as Record<string, unknown>[]) : [])
      .filter((i) => i && kinds.includes(i.k as KnownKind))
      .map((i) => ({
         k: i.k as KnownKind,
         h: typeof i.h === 'string' ? i.h.toLowerCase() : null,
         a: typeof i.a === 'string' ? i.a.toLowerCase() : null,
         x: typeof i.x === 'string' ? i.x : null
      }));
   return { on: true, address, known };
}

/** The switch + what we know, for the signed-in borrower (p_user null) or, for an admin, someone else. */
export async function fetchMoneyHistoryContext(userId?: string | null): Promise<MoneyHistoryContext> {
   const { data, error } = await getSupabaseBrowserClient().rpc(
      'money_history_context' as never,
      (userId ? { p_user: userId } : {}) as never
   );
   if (error) return MONEY_HISTORY_OFF;
   return parseMoneyHistoryContext(data);
}

// ---------------------------------------------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------------------------------------------

export type MoneyLabel =
   | { kind: 'loan' }
   | { kind: 'repay' }
   | { kind: 'interest' }
   | { kind: 'deposit' }
   | { kind: 'cashout'; name: string }
   | { kind: 'exchange'; name: string }
   | { kind: 'other'; short: string };

export const shortAddress = (a: string) => (a && a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a || '');

const cashoutLabel = (exchange: string | null | undefined): MoneyLabel | null => {
   const x = (exchange ?? '').trim();
   if (!x) return null;
   const viaStableyard = /\s+via\s+stableyard$/i;
   if (viaStableyard.test(x)) return { kind: 'cashout', name: x.replace(viaStableyard, '').trim() || 'bank' };
   return { kind: 'exchange', name: x };
};

/**
 * Who is on the other side of a transfer, from what the server knows. The transaction hash wins (it IS that loan /
 * cash-out); then the other side's address (a lender, a vault, an exchange deposit address used in a recorded
 * cash-out); otherwise "another account" + short address.
 */
export function labelRow(row: MoneyRow, known: KnownItem[]): MoneyLabel {
   const hash = row.hash.toLowerCase();
   const other = row.other.toLowerCase();
   const byHash = known.filter((k) => k.h && k.h === hash);
   for (const k of byHash) {
      if (row.direction === 'in' && k.k === 'loan') return { kind: 'loan' };
      if (row.direction === 'in' && k.k === 'interest') return { kind: 'interest' };
      if (row.direction === 'in' && k.k === 'deposit') return { kind: 'deposit' };
      if (row.direction === 'out' && k.k === 'repay') return { kind: 'repay' };
      if (row.direction === 'out' && k.k === 'cashout') {
         const l = cashoutLabel(k.x);
         if (l) return l;
      }
   }
   if (other) {
      const byAddress = known.filter((k) => k.a && k.a === other);
      if (byAddress.some((k) => k.k === 'lender' || k.k === 'vault')) return row.direction === 'in' ? { kind: 'loan' } : { kind: 'repay' };
      if (row.direction === 'out') {
         for (const k of byAddress) {
            if (k.k !== 'cashout') continue;
            const l = cashoutLabel(k.x);
            if (l) return l;
         }
      }
   }
   return { kind: 'other', short: shortAddress(other) };
}

// ---------------------------------------------------------------------------------------------------------------
// Dates (always Manila)
// ---------------------------------------------------------------------------------------------------------------

/** "Dec 1, 2:05 PM" in Manila time ("Dec 1, 2025, 2:05 PM" when not this year in Manila). '' for a bad date. */
export function formatManila(iso: string, locale: LocaleCode = 'en', now: Date = new Date()): string {
   const d = new Date(iso);
   if (!iso || Number.isNaN(d.getTime())) return '';
   const tag = locale === 'fil' ? 'en-PH' : getDateFormatterLocale(locale);
   const year = (x: Date) => new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', year: 'numeric' }).format(x);
   return new Intl.DateTimeFormat(tag, {
      timeZone: 'Asia/Manila',
      month: 'short',
      day: 'numeric',
      ...(year(d) !== year(now) ? { year: 'numeric' as const } : {}),
      hour: 'numeric',
      minute: '2-digit'
   }).format(d);
}

export const formatUsd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** "$12.00" for USDC, "$12.00 USDT" for USDT. */
export const findingAmount = (f: { amount: number; symbol: 'USDC' | 'USDT' }) =>
   f.symbol === 'USDT' ? `${formatUsd(f.amount)} USDT` : formatUsd(f.amount);

export const basescanTx = (hash: string) => `https://basescan.org/tx/${hash}`;

// ---------------------------------------------------------------------------------------------------------------
// Alchemy transfers
// ---------------------------------------------------------------------------------------------------------------

type AlchemyTransfer = {
   uniqueId?: string;
   hash?: string;
   from?: string | null;
   to?: string | null;
   value?: number | null;
   rawContract?: { value?: string | null; address?: string | null; decimal?: string | null };
   metadata?: { blockTimestamp?: string };
};

export const alchemyUrl = (network: string) => `https://${network}.g.alchemy.com/v2/${BASE_ALCHEMY_ID}`;

/** Amount of one transfer in whole tokens: Alchemy's value, else the raw amount over the token's decimals. */
export function transferAmount(t: AlchemyTransfer): number {
   if (typeof t.value === 'number' && Number.isFinite(t.value)) return t.value;
   const raw = t.rawContract?.value;
   const dec = t.rawContract?.decimal;
   if (!raw || !dec) return 0;
   try {
      const decimals = Number(BigInt(dec));
      const units = BigInt(raw);
      const scale = 10n ** BigInt(decimals);
      return Number(units / scale) + Number(units % scale) / Number(scale);
   } catch {
      return 0;
   }
}

export interface TransferPage {
   transfers: AlchemyTransfer[];
   pageKey: string | null;
}

export type FetchTransfers = (args: {
   network: string;
   address: string;
   direction: Direction;
   contracts: string[];
   pageKey?: string | null;
   maxCount: number;
}) => Promise<TransferPage>;

/** One page of alchemy_getAssetTransfers, newest first. Throws on any failure (callers decide what that means). */
export const fetchAlchemyTransfers: FetchTransfers = async ({ network, address, direction, contracts, pageKey, maxCount }) => {
   const res = await fetch(alchemyUrl(network), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
         id: 1,
         jsonrpc: '2.0',
         method: 'alchemy_getAssetTransfers',
         params: [
            {
               fromBlock: '0x0',
               toBlock: 'latest',
               [direction === 'in' ? 'toAddress' : 'fromAddress']: address,
               contractAddresses: contracts,
               category: ['erc20'],
               withMetadata: true,
               excludeZeroValue: true,
               order: 'desc',
               maxCount: `0x${maxCount.toString(16)}`,
               ...(pageKey ? { pageKey } : {})
            }
         ]
      })
   });
   if (!res.ok) throw new Error(`transfers ${res.status}`);
   const body = (await res.json()) as { result?: { transfers?: AlchemyTransfer[]; pageKey?: string }; error?: { message?: string } };
   if (body.error || !body.result) throw new Error(body.error?.message || 'transfers failed');
   return { transfers: body.result.transfers ?? [], pageKey: body.result.pageKey ?? null };
};

const toRow = (t: AlchemyTransfer, direction: Direction): MoneyRow | null => {
   const amount = transferAmount(t);
   const at = t.metadata?.blockTimestamp ?? '';
   if (!t.hash || !(amount >= MIN_AMOUNT) || !at) return null;
   return {
      id: t.uniqueId || `${t.hash}:${direction}`,
      hash: t.hash,
      direction,
      amount,
      at,
      other: ((direction === 'in' ? t.from : t.to) ?? '').toLowerCase()
   };
};

// ---------------------------------------------------------------------------------------------------------------
// The Base ledger: two newest-first streams (in / out), merged by time, shown down to a cutoff.
// ---------------------------------------------------------------------------------------------------------------

interface Stream {
   rows: MoneyRow[];
   pageKey: string | null;
   done: boolean;
}

export interface Ledger {
   address: string;
   in: Stream;
   out: Stream;
   /** Rows at or after this time (ms) are shown. */
   cutoff: number;
}

const PAGE = 50;
const MAX_FETCHES = 12;
const ts = (r: MoneyRow) => Date.parse(r.at);
const oldest = (s: Stream) => (s.rows.length ? ts(s.rows[s.rows.length - 1]) : Number.POSITIVE_INFINITY);

async function more(ledger: Ledger, direction: Direction, fetchPage: FetchTransfers): Promise<void> {
   const s = ledger[direction];
   if (s.done) return;
   const page = await fetchPage({
      network: 'base-mainnet',
      address: ledger.address,
      direction,
      contracts: [BASE_USDC],
      pageKey: s.pageKey,
      maxCount: PAGE
   });
   const seen = new Set(s.rows.map((r) => r.id));
   for (const t of page.transfers) {
      const row = toRow(t, direction);
      if (row && !seen.has(row.id)) {
         s.rows.push(row);
         seen.add(row.id);
      }
   }
   s.pageKey = page.pageKey;
   s.done = !page.pageKey || page.transfers.length === 0;
}

/** Fetch until every stream is finished or already reaches back past `untilMs`. */
async function fillTo(ledger: Ledger, untilMs: number, fetchPage: FetchTransfers): Promise<void> {
   for (let i = 0; i < MAX_FETCHES; i++) {
      const need = (['in', 'out'] as const).filter((d) => !ledger[d].done && oldest(ledger[d]) >= untilMs);
      if (!need.length) return;
      await Promise.all(need.map((d) => more(ledger, d, fetchPage)));
   }
}

/** First load: the last 90 days. */
export async function loadLedger(address: string, fetchPage: FetchTransfers = fetchAlchemyTransfers, now = Date.now()): Promise<Ledger> {
   const ledger: Ledger = {
      address: address.toLowerCase(),
      in: { rows: [], pageKey: null, done: false },
      out: { rows: [], pageKey: null, done: false },
      cutoff: now - WINDOW_DAYS * DAY_MS
   };
   await fillTo(ledger, ledger.cutoff, fetchPage);
   return ledger;
}

/** "Show older": the next OLDER_STEP transfers before the cutoff (fewer when that is all there is). */
export async function loadOlder(ledger: Ledger, fetchPage: FetchTransfers = fetchAlchemyTransfers, step = OLDER_STEP): Promise<Ledger> {
   const next: Ledger = { ...ledger, in: { ...ledger.in, rows: [...ledger.in.rows] }, out: { ...ledger.out, rows: [...ledger.out.rows] } };
   let target = Number.NEGATIVE_INFINITY;
   for (let i = 0; i < MAX_FETCHES; i++) {
      const older = allRows(next).filter((r) => ts(r) < next.cutoff);
      target = older.length >= step ? ts(older[step - 1]) : Number.NEGATIVE_INFINITY;
      // A stream that has not reached back to the target may still hold transfers between the cutoff and it.
      const need = (['in', 'out'] as const).filter((d) => !next[d].done && oldest(next[d]) >= target);
      if (!need.length) break;
      await Promise.all(need.map((d) => more(next, d, fetchPage)));
   }
   next.cutoff = Number.isFinite(target) ? target : 0;
   return next;
}

const allRows = (ledger: Ledger): MoneyRow[] =>
   [...ledger.in.rows, ...ledger.out.rows].sort((a, b) => ts(b) - ts(a) || a.id.localeCompare(b.id));

/** What to show now, newest first. */
export const visibleRows = (ledger: Ledger): MoneyRow[] => allRows(ledger).filter((r) => ts(r) >= ledger.cutoff);

/** Is there anything (possibly) older than what is shown? */
export const hasOlder = (ledger: Ledger): boolean =>
   !ledger.in.done || !ledger.out.done || allRows(ledger).some((r) => ts(r) < ledger.cutoff);

// ---------------------------------------------------------------------------------------------------------------
// Wrong network: the same address on the other networks the cash-in / ramp providers use.
// ---------------------------------------------------------------------------------------------------------------

export interface OtherNetwork {
   network: string;
   name: string;
   tokens: { address: string; symbol: 'USDC' | 'USDT' }[];
}

// Canonical token contracts (checked with alchemy_getTokenMetadata, 2026-12-01). Filtering by contract, never by
// symbol, so look-alike spam tokens never count. BNB's USDC / USDT use 18 decimals (Alchemy's value accounts for it).
export const OTHER_NETWORKS: OtherNetwork[] = [
   {
      network: 'eth-mainnet',
      name: 'Ethereum',
      tokens: [
         { address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', symbol: 'USDC' },
         { address: '0xdac17f958d2ee523a2206206994597c13d831ec7', symbol: 'USDT' }
      ]
   },
   {
      network: 'arb-mainnet',
      name: 'Arbitrum',
      tokens: [
         { address: '0xaf88d065e77c8cc2239327c5edb3a432268e5831', symbol: 'USDC' },
         { address: '0xff970a61a04b1ca14834a43f5de4533ebddb5cc8', symbol: 'USDC' },
         { address: '0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9', symbol: 'USDT' }
      ]
   },
   {
      network: 'opt-mainnet',
      name: 'Optimism',
      tokens: [
         { address: '0x0b2c639c533813f4aa9d7837caf62653d097ff85', symbol: 'USDC' },
         { address: '0x7f5c764cbc14f9669b88837ca1490cca17c31607', symbol: 'USDC' },
         { address: '0x94b008aa00579c1307b0ef2c499ad98a8ce58e58', symbol: 'USDT' }
      ]
   },
   {
      network: 'polygon-mainnet',
      name: 'Polygon',
      tokens: [
         { address: '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359', symbol: 'USDC' },
         { address: '0x2791bca1f2de4661ed88a30c99a7a9449aa84174', symbol: 'USDC' },
         { address: '0xc2132d05d31c914a87c6611c10748aeb04b58e8f', symbol: 'USDT' }
      ]
   },
   {
      network: 'bnb-mainnet',
      name: 'BNB Chain',
      tokens: [
         { address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', symbol: 'USDC' },
         { address: '0x55d398326f99059ff775485246999027b3197955', symbol: 'USDT' }
      ]
   }
];

export interface NetworkFinding {
   name: string;
   amount: number;
   symbol: 'USDC' | 'USDT';
   at: string;
   hash: string;
}

export type NetworkCheck =
   { network: string; name: string; ok: true; found: NetworkFinding[] } | { network: string; name: string; ok: false };

/** Money RECEIVED on one other network in the last 90 days (USDC / USDT only). */
export async function checkNetwork(
   net: OtherNetwork,
   address: string,
   fetchPage: FetchTransfers = fetchAlchemyTransfers,
   now = Date.now()
): Promise<NetworkCheck> {
   try {
      const page = await fetchPage({
         network: net.network,
         address: address.toLowerCase(),
         direction: 'in',
         contracts: net.tokens.map((t) => t.address),
         maxCount: 10
      });
      const cutoff = now - WINDOW_DAYS * DAY_MS;
      const found: NetworkFinding[] = [];
      for (const t of page.transfers) {
         const token = net.tokens.find((k) => k.address === (t.rawContract?.address ?? '').toLowerCase());
         const amount = transferAmount(t);
         const at = t.metadata?.blockTimestamp ?? '';
         if (!token || !(amount >= MIN_AMOUNT) || !at || Date.parse(at) < cutoff || !t.hash) continue;
         found.push({ name: net.name, amount, symbol: token.symbol, at, hash: t.hash });
      }
      return { network: net.network, name: net.name, ok: true, found };
   } catch {
      return { network: net.network, name: net.name, ok: false };
   }
}

export async function checkOtherNetworks(
   address: string,
   fetchPage: FetchTransfers = fetchAlchemyTransfers,
   now = Date.now()
): Promise<NetworkCheck[]> {
   return Promise.all(OTHER_NETWORKS.map((n) => checkNetwork(n, address, fetchPage, now)));
}

export type WrongNetworkVerdict =
   | { kind: 'found'; items: NetworkFinding[] }
   /** Every network answered and none had money in the last 90 days. */
   | { kind: 'none' }
   /** Nothing found, but at least one network could not be checked: never read that as "nothing there". */
   | { kind: 'unknown' };

export function wrongNetworkVerdict(checks: NetworkCheck[]): WrongNetworkVerdict {
   const items = checks.flatMap((c) => (c.ok ? c.found : [])).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
   if (items.length) {
      // One line per network: the newest arrival on it.
      const perNetwork = new Map<string, NetworkFinding>();
      for (const i of items) if (!perNetwork.has(i.name)) perNetwork.set(i.name, i);
      return { kind: 'found', items: [...perNetwork.values()] };
   }
   return checks.every((c) => c.ok) ? { kind: 'none' } : { kind: 'unknown' };
}

/** Run the check on its own (without a tap) only when no money came in on Base in the last 90 days. */
export const shouldAutoCheck = (ledger: Ledger): boolean => !visibleRows(ledger).some((r) => r.direction === 'in');
