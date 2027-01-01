// Repay from abroad: the reading. Binance's own public pages (no login, no key) for the sellers and their terms, a public
// rate table for the bank rate, and our own rows for who is abroad with an open loan. The thinking is in payAbroad.ts.
//
// Nothing about a borrower leaves us: Binance is asked only for a currency's list and for one offer by its number, the rate
// table for all rates at once. The amount is compared here.
//
// These are the addresses Binance's own website reads, not a promised API: they can change without notice. Every failure is an
// answer the page can show ("Binance did not answer"), never a guess.
import { borrowerOwes } from './feeDiscountAmount.ts';
import { withFeeDiscounts } from './feeDiscountRows.ts';
import { type Choice, choose, type Offer, readOffers, readTerms, type Side, usdtToBuy } from './payAbroad.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
type Fetch = typeof fetch;

const LIST = 'https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search';
const ONE = 'https://p2p.binance.com/bapi/c2c/v2/public/c2c/adv/selected-adv/';
const RATES = 'https://open.er-api.com/v6/latest/USD';
const WAIT_MS = 9000;
const LIST_KEPT_MS = 2 * 60_000;
const TERMS_KEPT_MS = 30 * 60_000;
const RATES_KEPT_MS = 60 * 60_000;
/** Pages of 20 read from the list, and offers whose terms are read in one go. */
const PAGES = 4;
const TERMS_AT_ONCE = 24;
const HEADERS = { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' };

/**
 * Where the borrower is → the money they have. The same list as app_private.pay_currency_here
 * (20261224000000_pay_currency_by_country.sql); src/test/payAbroad.test.ts fails when they differ.
 */
export const CURRENCY_OF_COUNTRY: Record<string, string> = {
   JP: 'JPY',
   KR: 'KRW',
   TW: 'TWD',
   HK: 'HKD',
   MO: 'MOP',
   CN: 'CNY',
   SG: 'SGD',
   MY: 'MYR',
   TH: 'THB',
   SA: 'SAR',
   AE: 'AED',
   QA: 'QAR',
   KW: 'KWD',
   BH: 'BHD',
   OM: 'OMR',
   IL: 'ILS',
   US: 'USD',
   CA: 'CAD',
   GB: 'GBP',
   AU: 'AUD',
   NZ: 'NZD',
   IT: 'EUR',
   ES: 'EUR',
   FR: 'EUR',
   DE: 'EUR',
   IE: 'EUR',
   NL: 'EUR',
   BE: 'EUR',
   AT: 'EUR',
   PT: 'EUR',
   GR: 'EUR',
   FI: 'EUR',
   LU: 'EUR',
   MT: 'EUR',
   CY: 'EUR'
};

const lists = new Map<string, { at: number; offers: Offer[] }>();
const termsKept = new Map<string, { at: number; terms: string }>();
let ratesKept: { at: number; rates: Record<string, number> } | null = null;

const getJson = async (fetchImpl: Fetch, url: string, init?: RequestInit): Promise<unknown | null> => {
   try {
      const res = await fetchImpl(url, { ...init, headers: HEADERS, signal: AbortSignal.timeout(WAIT_MS) });
      if (!res.ok) return null;
      return await res.json();
   } catch {
      return null;
   }
};

/** All offers for one currency; null = Binance did not answer. Paying in, the borrower's side BUYS USDT. */
const loadOffers = async (fiat: string, side: Side, fetchImpl: Fetch, now: number): Promise<Offer[] | null> => {
   const key = `${fiat}:${side}`;
   const hit = lists.get(key);
   if (hit && now - hit.at < LIST_KEPT_MS) return hit.offers;
   const offers: Offer[] = [];
   for (let page = 1; page <= PAGES; page++) {
      const json = await getJson(fetchImpl, LIST, {
         method: 'POST',
         body: JSON.stringify({
            fiat,
            page,
            rows: 20,
            tradeType: side === 'pay_in' ? 'BUY' : 'SELL',
            asset: 'USDT',
            countries: [],
            payTypes: [],
            publisherType: null
         })
      });
      if (json === null) {
         if (page === 1) return null;
         break;
      }
      const got = readOffers(json);
      offers.push(...got);
      if (got.length < 20) break;
   }
   lists.set(key, { at: now, offers });
   return offers;
};

const loadTerms = async (advNo: string, fetchImpl: Fetch, now: number): Promise<string | null> => {
   const hit = termsKept.get(advNo);
   if (hit && now - hit.at < TERMS_KEPT_MS) return hit.terms;
   const terms = readTerms(await getJson(fetchImpl, ONE + encodeURIComponent(advNo)));
   if (terms !== null) termsKept.set(advNo, { at: now, terms });
   return terms;
};

/** Local money for one dollar at the bank's middle rate; null = no rate for it, or the table did not answer. */
export const bankRate = async (fiat: string, fetchImpl: Fetch = fetch, now = Date.now()): Promise<number | null> => {
   if (fiat === 'USD') return 1;
   if (!ratesKept || now - ratesKept.at >= RATES_KEPT_MS) {
      const json = (await getJson(fetchImpl, RATES)) as { result?: string; rates?: Record<string, number> } | null;
      if (json?.result === 'success' && json.rates && typeof json.rates === 'object') ratesKept = { at: now, rates: json.rates };
   }
   const rate = ratesKept?.rates?.[fiat];
   return typeof rate === 'number' && rate > 0 ? rate : null;
};

export type Found =
   | { ok: true; fiat: string; side: Side; usdt: number; bankRate: number; choices: Choice[]; listed: number }
   | { ok: false; why: 'bad_currency' | 'bad_amount' | 'no_rate' | 'binance_down' };

/**
 * The sellers for one order. `owedUsd` = what must reach the wallet (paying in: the debt, and the fee and spare are added
 * here); cashing out, `owedUsd` is the USDT they sell. Terms are read for the offers that fit; one that could not be read
 * stays "not read", which payAbroad.ts counts as refusing.
 */
export const findSellers = async (
   q: { fiat: string; owedUsd: number; side?: Side },
   fetchImpl: Fetch = fetch,
   now = Date.now()
): Promise<Found> => {
   const fiat = String(q.fiat ?? '')
      .trim()
      .toUpperCase();
   const side: Side = q.side === 'cash_out' ? 'cash_out' : 'pay_in';
   if (!/^[A-Z]{3}$/.test(fiat)) return { ok: false, why: 'bad_currency' };
   if (!(q.owedUsd >= 1 && q.owedUsd <= 2000)) return { ok: false, why: 'bad_amount' };
   const usdt = side === 'pay_in' ? usdtToBuy(q.owedUsd) : Math.round(q.owedUsd * 100) / 100;
   const [rate, offers] = await Promise.all([bankRate(fiat, fetchImpl, now), loadOffers(fiat, side, fetchImpl, now)]);
   if (offers === null) return { ok: false, why: 'binance_down' };
   if (rate === null) return { ok: false, why: 'no_rate' };
   const fitting = choose(offers, usdt, rate, side).slice(0, TERMS_AT_ONCE);
   const terms = await Promise.all(fitting.map((c) => loadTerms(c.advNo, fetchImpl, now)));
   const withTerms = offers.map((o) => {
      const i = fitting.findIndex((c) => c.advNo === o.advNo);
      return i < 0 ? o : { ...o, terms: terms[i] };
   });
   const keep = new Set(fitting.map((c) => c.advNo));
   return {
      ok: true,
      fiat,
      side,
      usdt,
      bankRate: rate,
      choices: choose(withTerms, usdt, rate, side).filter((c) => keep.has(c.advNo)),
      listed: offers.length
   };
};

/**
 * The loans auto-pay closes by itself once the USDC is in the borrower's wallet: the same conditions as runAutoRepay
 * (autoRepayRun.ts). The switch is on (or "test" and a test account), the wallet is their own Instant Wallet and the one
 * on the loan, the loan is not on hold and not Indonesia's, and auto-pay was set up for it (a grant that is still valid, or
 * a payment already waiting for its day). For every other loan the borrower has one tap left: Repay. Never throws: a
 * loan we could not check counts as "does not close by itself", so nobody is told less than they have to do.
 */
export const closingByThemselves = async (svc: Svc, loanIds: string[], now = Date.now()): Promise<Set<string>> => {
   const out = new Set<string>();
   const ids = [...new Set(loanIds)];
   if (!ids.length) return out;
   try {
      const [{ data: setting }, { data: loans }, { data: grants }, { data: waiting }] = await Promise.all([
         svc.from('telegram_bot_settings').select('value').eq('key', 'auto_repay').maybeSingle(),
         svc.from('loans').select('id, borrower_user_id, borrower_wallet, market, on_hold_since').in('id', ids),
         svc
            .from('auto_repay_grants')
            .select('loan_id')
            .in('loan_id', ids)
            .eq('status', 'active')
            .gt('valid_until', new Date(now).toISOString()),
         svc.from('auto_repays').select('loan_id').in('loan_id', ids).eq('status', 'waiting')
      ]);
      const mode = String(setting?.value ?? '').toLowerCase();
      if (mode !== 'on' && mode !== 'test') return out;
      const setUp = new Set(
         [...((grants ?? []) as Array<{ loan_id: string }>), ...((waiting ?? []) as Array<{ loan_id: string }>)].map((r) => r.loan_id)
      );
      const rows = ((loans ?? []) as Array<Record<string, unknown>>).filter(
         (l) => l.borrower_user_id && l.borrower_wallet && l.market !== 'ID' && !l.on_hold_since && setUp.has(String(l.id))
      );
      if (!rows.length) return out;
      const { data: users } = await svc
         .from('users')
         .select('id, wallet_provider, wallet_address, is_test')
         .in('id', [...new Set(rows.map((l) => String(l.borrower_user_id)))]);
      const who = new Map<string, Record<string, unknown>>(((users ?? []) as Array<Record<string, unknown>>).map((u) => [String(u.id), u]));
      for (const l of rows) {
         const u = who.get(String(l.borrower_user_id));
         if (!u || u.wallet_provider !== 'openfort') continue;
         if (String(u.wallet_address ?? '').toLowerCase() !== String(l.borrower_wallet).toLowerCase()) continue;
         if (mode === 'on' || u.is_test === true) out.add(String(l.id));
      }
   } catch (err) {
      console.warn('payAbroad closes by itself', err instanceof Error ? err.message : err);
   }
   return out;
};

export type PersonAbroad = {
   userId: string;
   name: string;
   facebookName: string | null;
   country: string;
   currency: string;
   loanId: string;
   loanUsd: number;
   owedUsd: number;
   dueDate: string | null;
   /** Their Moodeng wallet on Base: where the USDC must arrive for the loan to close. */
   wallet: string | null;
   /** Auto-pay closes this loan by itself when the USDC lands; false = they still have to tap Repay. */
   closes: boolean;
};

/**
 * Borrowers with an open loan whose newest real sign-in of the last 30 days is in a country whose money we know: the people
 * who may not be able to pay through GCash or PDAX. The loan due first comes first. Indonesia's own track is left out.
 */
export const peopleAbroad = async (svc: Svc, now = Date.now()): Promise<PersonAbroad[]> => {
   const { data: loans, error } = await svc
      .from('loans')
      .select(
         'id, borrower_user_id, loan_amount, total_repayment_amount, repaid_amount, repayment_status, due_date, market, is_test, borrower_wallet'
      )
      .eq('loan_status', 'Lent')
      .neq('repayment_status', 'Paid')
      .not('funded_at', 'is', null)
      .is('refunded_at', null)
      .not('borrower_user_id', 'is', null)
      .order('due_date', { ascending: true })
      .limit(1000);
   if (error) throw new Error(error.message ?? 'loans could not be read');
   const open = ((await withFeeDiscounts(svc, loans ?? [])) as Array<Record<string, unknown>>).filter(
      (l) => l.market !== 'ID' && l.is_test !== true
   );
   const ids = [...new Set(open.map((l) => String(l.borrower_user_id)))];
   if (!ids.length) return [];
   const since = new Date(now - 30 * 24 * 3600_000).toISOString();
   const [{ data: seen }, { data: users }] = await Promise.all([
      svc
         .from('auth_ip_log')
         .select('user_id, country_iso, last_seen_at')
         .in('user_id', ids)
         .eq('is_hosting', false)
         .not('country_iso', 'is', null)
         .gt('last_seen_at', since)
         .order('last_seen_at', { ascending: false })
         .limit(5000),
      svc.from('users').select('id, display_name, username, facebook_name, market').in('id', ids)
   ]);
   const where = new Map<string, string>();
   for (const row of (seen ?? []) as Array<{ user_id: string; country_iso: string }>)
      if (!where.has(row.user_id)) where.set(row.user_id, String(row.country_iso).toUpperCase());
   const who = new Map<string, Record<string, unknown>>(((users ?? []) as Array<Record<string, unknown>>).map((u) => [String(u.id), u]));
   const out: PersonAbroad[] = [];
   for (const loan of open) {
      const userId = String(loan.borrower_user_id);
      const country = where.get(userId);
      const currency = country ? CURRENCY_OF_COUNTRY[country] : undefined;
      const user = who.get(userId);
      if (!country || !currency || !user || user.market === 'ID') continue;
      const owedUsd = Math.round(borrowerOwes(loan as Parameters<typeof borrowerOwes>[0]) * 100) / 100;
      if (!(owedUsd > 0)) continue;
      out.push({
         userId,
         name: String(user.display_name || user.username || 'No name'),
         facebookName: typeof user.facebook_name === 'string' && user.facebook_name.trim() ? user.facebook_name.trim() : null,
         country,
         currency,
         loanId: String(loan.id),
         loanUsd: Number(loan.loan_amount) || 0,
         owedUsd,
         dueDate: typeof loan.due_date === 'string' ? loan.due_date : null,
         wallet: typeof loan.borrower_wallet === 'string' && /^0x[0-9a-fA-F]{40}$/.test(loan.borrower_wallet) ? loan.borrower_wallet : null,
         closes: false
      });
   }
   const closes = await closingByThemselves(
      svc,
      out.map((p) => p.loanId),
      now
   );
   return out.map((p) => ({ ...p, closes: closes.has(p.loanId) }));
};
