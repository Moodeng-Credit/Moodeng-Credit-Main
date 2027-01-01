// Repay from abroad: the prices of the day (George, 2027-01-01: "can you do a daily snapshot ... to compare?"). Once a
// morning fx-daily asks Binance P2P what a small payment costs in pesos, and in the money of every country a borrower with
// an open loan is in, and saves it (repay_price_snapshots). Over the days that shows what this way of paying really costs
// next to the others.
//
// PDAX and GCrypto publish no price: PDAX's website has none, its app shows prices only after sign-in, its API refuses, and
// GCrypto lives inside the GCash app. Their rows (venue pdax / gcrypto) are written by hand when somebody reads one.
//
// NEVER into fx_daily_snapshots: the middle of that table is the peso rate borrowers are shown (public.get_usd_php_rate).
import { findSellers, type Found, peopleAbroad } from './payAbroadRun.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

/** The size of the payment the day's prices are read for, in dollars: about one repayment. */
export const DAILY_USD = 20;

export type P2pDay = {
   fiat: string;
   venue: 'binance_p2p';
   /** Local money for one dollar at the market's middle rate. */
   market_rate: number;
   /** The cheapest seller the team may use (terms do not refuse another person's payment); null = none today. */
   buy_price: number | null;
   /** The cheapest seller of all that fit, usable or not: what the market itself asks. */
   buy_any: number | null;
   /** What the best usable buyer pays when a borrower cashes out; null = not read, or none. */
   sell_price: number | null;
   usable: number;
   fitting: number;
   apps: string[];
};

/** One currency's row from what was read. Null = Binance did not answer or there is no market rate. Pure. */
export const p2pRow = (buy: Found | null, sell: Found | null = null): P2pDay | null => {
   if (!buy?.ok) return null;
   const may = buy.choices.filter((c) => c.rule === 'silent');
   const maySell = sell?.ok ? sell.choices.filter((c) => c.rule === 'silent') : [];
   return {
      fiat: buy.fiat,
      venue: 'binance_p2p',
      market_rate: buy.bankRate,
      buy_price: may[0]?.price ?? null,
      buy_any: buy.choices[0]?.price ?? null,
      sell_price: maySell[0]?.price ?? null,
      usable: may.length,
      fitting: buy.choices.length,
      apps: [...new Set(may.flatMap((c) => c.apps))].slice(0, 8)
   };
};

const over = (price: number, market: number) => `${price >= market ? '+' : '−'}${Math.abs((price / market - 1) * 100).toFixed(1)}%`;
const shown = (n: number) => (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(2) : n.toFixed(3));

/** The lines for the team's morning note. Nothing read = no lines. Pure. */
export const p2pNote = (rows: P2pDay[]): string[] => {
   if (!rows.length) return [];
   return [
      '',
      `Binance P2P, a $${DAILY_USD} payment (against the market rate):`,
      ...rows.map((r) => {
         if (r.buy_price === null)
            return `${r.fiat}: no seller we can use today${r.fitting ? ` (${r.fitting} refuse another person's payment)` : ''}`;
         const sell = r.sell_price === null ? '' : `, sell at ${shown(r.sell_price)} (${over(r.sell_price, r.market_rate)})`;
         return `${r.fiat}: buy at ${shown(r.buy_price)} (${over(r.buy_price, r.market_rate)})${sell} · ${r.usable} usable`;
      })
   ];
};

/**
 * The day's rows: pesos both ways, and buying in the money of every country a borrower with an open loan is in. One after
 * the other, so Binance's pages are not asked all at once; a currency that fails is left out. Never throws.
 */
export const p2pDay = async (svc: Svc): Promise<P2pDay[]> => {
   const fiats: string[] = [];
   try {
      for (const p of await peopleAbroad(svc)) if (p.currency !== 'PHP' && !fiats.includes(p.currency)) fiats.push(p.currency);
   } catch (err) {
      console.warn('payAbroad daily people', err instanceof Error ? err.message : err);
   }
   const rows: P2pDay[] = [];
   const read = async (fiat: string, side: 'pay_in' | 'cash_out'): Promise<Found | null> => {
      try {
         return await findSellers({ fiat, owedUsd: DAILY_USD, side });
      } catch (err) {
         console.warn(`payAbroad daily ${fiat} ${side}`, err instanceof Error ? err.message : err);
         return null;
      }
   };
   const php = p2pRow(await read('PHP', 'pay_in'), await read('PHP', 'cash_out'));
   if (php) rows.push(php);
   for (const fiat of fiats.slice(0, 8)) {
      const row = p2pRow(await read(fiat, 'pay_in'));
      if (row) rows.push(row);
   }
   return rows;
};
