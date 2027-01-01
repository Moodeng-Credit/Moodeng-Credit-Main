// Repay from abroad: what Binance itself says about an order, read with a READ-ONLY key (George, 2027-01-01: "I don't
// want to do these taps", "maximize the automatic").
//
// Binance has one thing to read for P2P, the owner's own trade history (GET /sapi/v1/c2c/orderMatch/listUserOrderHistory).
// It says which orders exist and how each stands: open, marked paid, released, cancelled, in appeal. That is enough to take
// two taps off the team's page: "I tapped it in Binance" and "The USDT arrived". It does NOT say the seller's name or
// account number, so the order's screenshot stays; and nothing can be bought, confirmed or cancelled with it, by design
// of Binance and of the key (reading only).
//
// Pure: which Binance order is ours, and what it means for our order. The reading is payAbroadBinanceRun.ts.
import type { OrderState, Problem } from './payAbroadOrders.ts';

export type BinanceOrder = {
   orderNumber: string;
   advNo: string;
   tradeType: string;
   asset: string;
   fiat: string;
   /** USDT. */
   amount: number;
   /** Local money. */
   totalPrice: number;
   orderStatus: string;
   createTime: number;
   seller: string;
};

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const num = (v: unknown) => {
   const n = typeof v === 'number' ? v : Number.parseFloat(text(v));
   return Number.isFinite(n) ? n : Number.NaN;
};

/** Binance's answer → the orders in it. Anything that is not a whole order is left out, never guessed. */
export const readBinanceOrders = (raw: unknown): BinanceOrder[] => {
   const data = (raw as { data?: unknown } | null)?.data;
   if (!Array.isArray(data)) return [];
   const out: BinanceOrder[] = [];
   for (const item of data as Array<Record<string, unknown>>) {
      const order: BinanceOrder = {
         orderNumber: text(item?.orderNumber),
         advNo: text(item?.advNo),
         tradeType: text(item?.tradeType).toUpperCase(),
         asset: text(item?.asset).toUpperCase(),
         fiat: text(item?.fiat).toUpperCase(),
         amount: num(item?.amount),
         totalPrice: num(item?.totalPrice),
         orderStatus: text(item?.orderStatus).toUpperCase(),
         createTime: num(item?.createTime),
         seller: text(item?.counterPartNickName)
      };
      if (!/^\d{6,40}$/.test(order.orderNumber) || !order.advNo || !order.orderStatus) continue;
      if (!Number.isFinite(order.amount) || !Number.isFinite(order.totalPrice) || !Number.isFinite(order.createTime)) continue;
      out.push(order);
   }
   return out;
};

export type Ours = {
   status: OrderState;
   problem?: string | null;
   fiat: string;
   adv_no: string;
   local_amount: number | string;
   usdt: number | string;
   created_at: string;
   binance_order_no?: string | null;
};

/**
 * Which Binance order is this order of ours? One we already know by its number; else a BUY of USDT from the SAME ad, in the
 * same money, for the amount the team was told to type (within 1%), made after our order was. `taken` = Binance orders that
 * are another order's already. Two that fit = the newest. None = null: we never guess across ads or amounts.
 */
export const matchBinance = (ours: Ours, list: BinanceOrder[], taken: Set<string>): BinanceOrder | null => {
   if (ours.binance_order_no) return list.find((b) => b.orderNumber === ours.binance_order_no) ?? null;
   const local = Number(ours.local_amount);
   const since = Date.parse(ours.created_at) - 60_000;
   const fits = list.filter(
      (b) =>
         !taken.has(b.orderNumber) &&
         b.tradeType === 'BUY' &&
         b.asset === 'USDT' &&
         b.advNo === ours.adv_no &&
         b.fiat === ours.fiat &&
         b.createTime >= since &&
         local > 0 &&
         Math.abs(b.totalPrice - local) <= local * 0.01
   );
   return fits.sort((a, b) => b.createTime - a.createTime)[0] ?? null;
};

export type Step =
   | { to: 'told_seller' | 'arrived' | 'expired' }
   | { to: 'problem'; problem: Problem; paidThenCancelled?: boolean }
   /** A seller picked, bought from and dropped again (they said no to a friend's payment): the order waits for the next try. */
   | { to: 'forget' };

/**
 * What Binance's state means for our order. null = nothing to do.
 *   released (COMPLETED)      → the USDT is ours: "arrived", whatever step our own taps were at. Less USDT than the order
 *                               needs = a problem with the amount, and nothing is paid out.
 *   marked paid (BUYER_PAYED) → "told the seller", once the borrower's receipt is in.
 *   cancelled                 → before anybody paid: the card closes, so nobody sends money into a dead order. After the
 *                               borrower said "I sent it": a problem a person must look at right now.
 *   in appeal                 → a problem: the seller has not released.
 */
export const stepFor = (ours: Pick<Ours, 'status' | 'problem' | 'usdt'>, b: BinanceOrder): Step | null => {
   const s = ours.status;
   const live = s === 'picked' || s === 'open' || s === 'sent' || s === 'told_seller' || s === 'problem';
   if (!live) return null;
   if (b.orderStatus === 'COMPLETED') {
      if (b.amount + 0.011 < Number(ours.usdt))
         return s === 'problem' && ours.problem === 'amount' ? null : { to: 'problem', problem: 'amount' };
      return { to: 'arrived' };
   }
   if (b.orderStatus === 'BUYER_PAYED' || b.orderStatus === 'DISTRIBUTING') return s === 'sent' ? { to: 'told_seller' } : null;
   if (b.orderStatus === 'CANCELLED' || b.orderStatus === 'CANCELLED_BY_SYSTEM') {
      if (s === 'picked') return { to: 'forget' };
      if (s === 'open') return { to: 'expired' };
      return s === 'problem' ? null : { to: 'problem', problem: 'seller_waits', paidThenCancelled: true };
   }
   if (b.orderStatus === 'IN_APPEAL') return s === 'sent' || s === 'told_seller' ? { to: 'problem', problem: 'seller_waits' } : null;
   return null;
};

/** The request Binance signs: its query string (the signature is HMAC-SHA256 of exactly this, added by the caller). Pure. */
export const historyQuery = (sinceMs: number, nowMs: number, tradeType: 'BUY' | 'SELL' = 'BUY'): string =>
   // Binance gives 30 days at most; an order of ours lives hours. BUY = a borrower paying in, SELL = a borrower cashing out.
   `tradeType=${tradeType}&startTimestamp=${Math.max(sinceMs, nowMs - 29 * 24 * 3600_000)}&endTimestamp=${nowMs + 60_000}&page=1&rows=100&recvWindow=10000&timestamp=${nowMs}`;

/** Why Binance refused, in the team's words. Pure. */
export const binanceWhy = (status: number, code: unknown): string => {
   if (code === -2014 || code === -2015) return 'Binance refused the key. Check that it is typed right and that reading is enabled.';
   if (code === -1021) return 'The clock of the request was off. It is tried again.';
   if (status === 451 || status === 403) return 'Binance does not answer from where our server is.';
   if (status === 429 || status === 418) return 'Binance asked us to slow down. It is tried again in a minute.';
   return `Binance answered ${status}.`;
};
