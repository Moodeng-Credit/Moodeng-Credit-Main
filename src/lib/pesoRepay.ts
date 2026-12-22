import { getSupabaseBrowserClient } from '@/lib/supabase/client';

/**
 * Repay in pesos through the follow-up helper (migration 20261222020000_peso_repay.sql, switch peso_repay, off).
 *   Borrower: "Pay with GCash or bank" on the Repay screen → sends pesos to her approved details → "I've sent it".
 *   Helper (/follow-up): "Pesos in" → Got it / Not there → sends USDC to their loan wallet ("Repay for them") →
 *   saves the transfer hash. The loan is paid only when that USDC is paid into the loan, as always.
 * Nothing here marks a loan paid.
 */

export type PesoRepayStatus = 'sent' | 'received' | 'not_received' | 'usdc_sent';

export interface PesoPayee {
   method: 'gcash' | 'bank';
   provider: string;
   account_name: string;
   account_number: string;
}

export interface PesoRepayOpen {
   loan_id: string;
   amount_php: number;
   status: PesoRepayStatus;
   sent_at: string;
}

/** Off can still carry `open`: what they already sent stays on their screen while new payments are paused. */
export type PesoRepayOptions =
   { enabled: false; open?: PesoRepayOpen[] } | { enabled: true; rate: number; payee: PesoPayee; open: PesoRepayOpen[] };

export interface PesoRepayRow {
   id: number;
   /** The board's card key for that person. */
   key: string;
   name: string;
   amount_php: number;
   owed_usd: number;
   /** The USDC to send for it: the pesos at the rate, never more than they owed. */
   usd: number;
   rate: number;
   reference: string | null;
   status: PesoRepayStatus;
   sent_at: string;
   checked_at: string | null;
   usdc_tx: string | null;
}

/** paused = no new payments; she only finishes the open rows (no "Repay for them" on other cards). */
export type MyPesoRepays = { enabled: false } | { enabled: true; paused: boolean; rows: PesoRepayRow[] };

export interface RepayTarget {
   wallet: string;
   /** The payment due now (all of it for someone late or due soon). */
   owed: number;
   total_left: number;
   /** Auto-pay is set up for the loan: USDC sent to the wallet is paid in by itself. */
   auto_pay: boolean;
}

const STATUSES: readonly PesoRepayStatus[] = ['sent', 'received', 'not_received', 'usdc_sent'];
const obj = (v: unknown): Record<string, unknown> =>
   v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const num = (v: unknown): number => {
   const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
   return Number.isFinite(n) ? n : 0;
};
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const status = (v: unknown): PesoRepayStatus => (STATUSES.includes(v as PesoRepayStatus) ? (v as PesoRepayStatus) : 'sent');

/** Pesos for a dollar amount at her rate, rounded up to the whole peso (never less than they owe). */
export const pesosFor = (usd: number, rate: number): number => (usd > 0 && rate > 0 ? Math.ceil(Math.round(usd * rate * 100) / 100) : 0);

export const formatPesos = (php: number): string => `₱${Math.round(php).toLocaleString('en-PH')}`;

/** A Base transfer hash (0x + 64 hex). */
export const isTxHash = (v: string): boolean => /^0x[0-9a-fA-F]{64}$/.test(v.trim());

export function parsePesoRepayOptions(data: unknown): PesoRepayOptions {
   const o = obj(data);
   const p = obj(o.payee);
   const rate = num(o.rate);
   const open = (Array.isArray(o.open) ? o.open : []).map((r) => {
      const x = obj(r);
      return {
         loan_id: String(x.loan_id ?? ''),
         amount_php: num(x.amount_php),
         status: status(x.status),
         sent_at: String(x.sent_at ?? '')
      };
   });
   if (o.enabled !== true || rate <= 0 || !str(p.account_number) || !str(p.account_name))
      return { enabled: false, ...(open.length ? { open } : {}) };
   return {
      enabled: true,
      rate,
      payee: {
         method: p.method === 'bank' ? 'bank' : 'gcash',
         provider: str(p.provider) ?? (p.method === 'bank' ? 'Bank' : 'GCash'),
         account_name: String(p.account_name),
         account_number: String(p.account_number)
      },
      open
   };
}

export function parseMyPesoRepays(data: unknown): MyPesoRepays {
   const o = obj(data);
   if (o.enabled !== true) return { enabled: false };
   return {
      enabled: true,
      paused: o.paused === true,
      rows: (Array.isArray(o.rows) ? o.rows : []).map((r) => {
         const x = obj(r);
         return {
            id: num(x.id),
            key: String(x.key ?? ''),
            name: str(x.name) ?? 'Borrower',
            amount_php: num(x.amount_php),
            owed_usd: num(x.owed_usd),
            usd: num(x.usd),
            rate: num(x.rate),
            reference: str(x.reference),
            status: status(x.status),
            sent_at: String(x.sent_at ?? ''),
            checked_at: str(x.checked_at),
            usdc_tx: str(x.usdc_tx)
         };
      })
   };
}

export function parseRepayTarget(data: unknown): RepayTarget {
   const o = obj(data);
   const wallet = str(o.wallet);
   if (!wallet || !/^0x[0-9a-fA-F]{40}$/.test(wallet)) throw new Error('No wallet');
   return { wallet, owed: num(o.owed), total_left: num(o.total_left), auto_pay: o.auto_pay === true };
}

/** The newest request for this loan, if any (open, or settled in the last 3 days). */
export const openFor = (options: PesoRepayOptions, loanId: string): PesoRepayOpen | null =>
   options.open?.find((r) => r.loan_id === loanId) ?? null;

/** What the borrower reads about their request. */
export const borrowerStatusLine = (state: PesoRepayStatus): string =>
   state === 'sent'
      ? 'Sent. We confirm within 24 hours.'
      : state === 'received'
        ? 'We got your pesos. Paying your loan now.'
        : state === 'usdc_sent'
          ? 'Done. Your payment is on its way to your loan.'
          : "We couldn't find your payment. Chat with us.";

/** Hours since a time, rounded down (0 for a bad date). */
export const hoursSince = (iso: string, now = Date.now()): number => {
   const t = Date.parse(iso);
   return Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / 3_600_000)) : 0;
};

export async function fetchPesoRepayOptions(): Promise<PesoRepayOptions> {
   const { data, error } = await getSupabaseBrowserClient().rpc('peso_repay_options' as never);
   if (error) return { enabled: false };
   return parsePesoRepayOptions(data);
}

export async function sendPesoRepay(loanId: string, amountPhp: number, reference: string | null): Promise<void> {
   const { error } = await getSupabaseBrowserClient().rpc(
      'peso_repay_sent' as never,
      { p_loan_id: loanId, p_amount_php: amountPhp, p_reference: reference?.trim() || null } as never
   );
   if (error) throw error;
}

export async function fetchMyPesoRepays(): Promise<MyPesoRepays> {
   const { data, error } = await getSupabaseBrowserClient().rpc('my_peso_repays' as never);
   if (error) return { enabled: false };
   return parseMyPesoRepays(data);
}

export async function fetchRepayTarget(key: string): Promise<RepayTarget> {
   const { data, error } = await getSupabaseBrowserClient().rpc('followup_repay_target' as never, { p_key: key } as never);
   if (error) throw error;
   return parseRepayTarget(data);
}

export async function markPesoRepay(id: number, next: 'received' | 'not_received' | 'usdc_sent', tx?: string): Promise<void> {
   const { error } = await getSupabaseBrowserClient().rpc(
      'mark_peso_repay' as never,
      { p_id: id, p_status: next, p_tx: tx?.trim() || null } as never
   );
   if (error) throw error;
}

// Made-up data for /follow-up-preview?pesos=1 and /repay-preview?peso=1 (dev only).
export const PESO_SAMPLE_PAYEE: PesoPayee = {
   method: 'gcash',
   provider: 'GCash',
   account_name: 'Sample Helper',
   account_number: '0917 000 0000'
};
export const PESO_SAMPLE_OPTIONS: PesoRepayOptions = { enabled: true, rate: 58.5, payee: PESO_SAMPLE_PAYEE, open: [] };
export const pesoSampleRows = (now = Date.now()): PesoRepayRow[] => [
   {
      id: 1,
      key: 'sample-ana',
      name: 'Ana Reyes',
      amount_php: 966,
      owed_usd: 16.5,
      usd: 16.5,
      rate: 58.5,
      reference: '1029 3847 5561',
      status: 'sent',
      sent_at: new Date(now - 3 * 3_600_000).toISOString(),
      checked_at: null,
      usdc_tx: null
   },
   {
      id: 2,
      key: 'sample-ben',
      name: 'Ben Cruz',
      amount_php: 1287,
      owed_usd: 22,
      usd: 22,
      rate: 58.5,
      reference: null,
      status: 'received',
      sent_at: new Date(now - 20 * 3_600_000).toISOString(),
      checked_at: new Date(now - 18 * 3_600_000).toISOString(),
      usdc_tx: null
   }
];
export const PESO_SAMPLE_TARGET: RepayTarget = {
   wallet: '0x1111222233334444555566667777888899990000',
   owed: 22,
   total_left: 22,
   auto_pay: true
};
