// Repay from abroad, the order: what goes between the team member who bought on Binance and the borrower who pays the seller.
// Before this, it went by hand through a chat: the seller's name and number typed over, the amount typed over, the receipt
// sent back as a photo, and every one of those could go wrong. Now the order is one row (pay_abroad_orders):
//
//   picked       the team chose a seller on Admin → Repay from abroad; the numbers are saved
//   open         the team bought, the seller said yes to a friend paying, and the seller's name and number are in:
//                the borrower's card shows them, with a clock
//   sent         the borrower sent the money and added the receipt: the team is told, with the picture
//   told_seller  the team tapped "Transferred, notify seller" in Binance
//   arrived      the USDT is in the team's Binance: now it goes on to the borrower's wallet
//   problem      something is wrong after "I sent it" (the seller waits, the amount, the receipt): the borrower is told
//   done         the loan is paid (auto-pay closed it)
//   cancelled / expired   nothing more happens; the seller's details are wiped
//
// Nothing here buys, confirms or sends anything on Binance: those taps are the team member's, in their own Binance. This
// file is pure: the moves an order may make, what the borrower is shown, and the reading of an order screenshot.
import { type Hours, hoursFor } from './payAbroadPlace.ts';

export const LIVE = ['picked', 'open', 'sent', 'told_seller', 'arrived', 'problem'] as const;
export const STATES = [...LIVE, 'done', 'cancelled', 'expired'] as const;
export type OrderState = (typeof STATES)[number];

/**
 * THE READY CHECK. The seller gives about 15 minutes from the moment the team buys. A borrower who is at work then loses
 * the order, and an order that runs out counts against the team's Binance account. So the team buys only after the
 * borrower tapped "I'm ready now", and that tap counts for this many minutes.
 */
export const READY_MINUTES = 20;

/**
 * WHEN SOMETHING IS WRONG after "I sent it". The borrower is told what is going on and never to pay again:
 *   seller_waits  the seller has not confirmed the money yet
 *   amount        what arrived is not the amount of the order
 *   receipt       the receipt cannot be read: they add a clearer one
 */
export const PROBLEMS = ['seller_waits', 'amount', 'receipt'] as const;
export type Problem = (typeof PROBLEMS)[number];
export const problemOf = (v: unknown): Problem | null => PROBLEMS.find((p) => p === v) ?? null;

/** Minutes kept back from the seller's limit: the borrower's clock ends before the seller's does. */
export const CLOCK_SPARE_MIN = 2;
/** A seller's details older than this on a closed order are wiped by the sweep. */
export const WIPE_AFTER_HOURS = 24;

const MOVES: Record<OrderState, OrderState[]> = {
   picked: ['open', 'cancelled'],
   open: ['sent', 'cancelled', 'expired'],
   // A receipt can be wrong or the seller can refuse after all: the team may open the card again or stop.
   sent: ['told_seller', 'open', 'problem', 'cancelled'],
   told_seller: ['arrived', 'problem', 'cancelled'],
   arrived: ['done'],
   // Solved one way or the other: a new receipt came, the seller was told, the USDT arrived, the card opens again, or stop.
   problem: ['sent', 'told_seller', 'arrived', 'open', 'cancelled'],
   done: [],
   cancelled: [],
   // The money may already be with the seller when the clock ends: a receipt is still taken.
   expired: ['open', 'sent', 'cancelled']
};
export const mayMove = (from: OrderState, to: OrderState): boolean => MOVES[from]?.includes(to) ?? false;
export const isLive = (state: string): boolean => (LIVE as readonly string[]).includes(state);

export type OrderRow = {
   id: string;
   user_id: string;
   loan_id: string;
   status: OrderState;
   fiat: string;
   local_amount: number | string;
   usdt: number | string;
   owed_usd: number | string;
   loan_usd: number | string;
   cost: { lenderFeeUsd?: number; sellerUsd?: number; sendFeeUsd?: number; keptUsd?: number; totalUsd?: number } | null;
   seller: string;
   adv_no: string;
   pay_apps: string[] | null;
   pay_minutes: number | null;
   seller_said_yes: boolean;
   pay_to_name: string | null;
   pay_to_number: string | null;
   pay_to_note: string | null;
   pay_by: string | null;
   receipt_path: string | null;
   /** When the borrower last tapped "I'm ready now". */
   ready_at?: string | null;
   problem?: string | null;
   /** The order on Binance that is this one, once Binance's own history showed it (payAbroadBinance.ts), and its state there. */
   binance_order_no?: string | null;
   binance_status?: string | null;
   /** The payment app the borrower asked for; null = the team picked the seller and nobody said which app. */
   app?: string | null;
   /** The card was opened by itself with the seller's details on file (payAbroadKnown.ts), not from a screenshot. */
   from_file?: boolean | null;
   created_at: string;
   updated_at: string;
};

/** Seconds the borrower's "I'm ready now" still counts for; 0 = not ready (never said, or it ran out). */
export const readySeconds = (order: Pick<OrderRow, 'ready_at'>, now: number): number => {
   const at = order.ready_at ? Date.parse(order.ready_at) : NaN;
   return Number.isFinite(at) ? Math.max(0, Math.floor((at + READY_MINUTES * 60_000 - now) / 1000)) : 0;
};

const num = (v: unknown): number => {
   const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
   return Number.isFinite(n) ? n : 0;
};
const clean = (v: unknown, max: number): string =>
   typeof v === 'string'
      ? v
           .replace(/[\u0000-\u001f\u007f]/g, ' ')
           .replace(/\s+/g, ' ')
           .trim()
           .slice(0, max)
      : '';

/** What the team gives after buying. The seller must have said yes, and a name and a number must be there. */
export type PayTo = { name: string; number: string; note: string; minutesLeft: number };
export const readPayTo = (
   body: Record<string, unknown>,
   sellerMinutes: number | null
): { ok: true; payTo: PayTo } | { ok: false; why: 'no_yes' | 'no_name' | 'no_number' } => {
   if (body.sellerSaidYes !== true) return { ok: false, why: 'no_yes' };
   const name = clean(body.name, 80);
   const number = clean(body.number, 60);
   if (name.length < 2) return { ok: false, why: 'no_name' };
   // An account or wallet number: at least 5 letters or digits once spaces and dashes are out.
   if (number.replace(/[^0-9A-Za-z@.]/g, '').length < 5) return { ok: false, why: 'no_number' };
   const limit = Math.max(3, Math.min(120, num(sellerMinutes) || 15));
   const typed = num(body.minutesLeft);
   const minutesLeft = Math.max(1, Math.min(limit, typed > 0 ? Math.floor(typed) : limit) - CLOCK_SPARE_MIN);
   return { ok: true, payTo: { name, number, note: clean(body.note, 140), minutesLeft } };
};

/** When the borrower's clock ends. */
export const payBy = (now: number, minutesLeft: number): string => new Date(now + minutesLeft * 60_000).toISOString();

/**
 * The card in the borrower's app. Only what they need: never the seller's Binance name, the offer number, who in the team
 * opened it, or the seller's details before the seller has said yes or after the order is over.
 */
export type Card =
   | { state: 'none' }
   | { state: 'ready_check'; id: string; fiat: string; local: number; apps: string[]; minutes: number; hours: Hours | null }
   | { state: 'getting_ready'; id: string; fiat: string; local: number; apps: string[] }
   | {
        state: 'pay';
        id: string;
        fiat: string;
        local: number;
        apps: string[];
        name: string;
        number: string;
        note: string;
        payBy: string;
        secondsLeft: number;
        cost: { loanUsd: number; lenderFeeUsd: number; sellerUsd: number; sendFeeUsd: number; keptUsd: number; paysUsd: number };
     }
   | { state: 'time_up'; id: string }
   | { state: 'checking'; id: string; fiat: string; local: number; needsTap: boolean }
   | { state: 'problem'; id: string; kind: Problem }
   | { state: 'done'; id: string };

/**
 * `closesByItself` = auto-pay will close this loan when the USDC lands (payAbroadRun.ts, closesByItself). When it will
 * not, the borrower is told that one tap on Repay is still theirs.
 */
export const cardFor = (order: OrderRow | null, now: number, closesByItself = true): Card => {
   if (!order) return { state: 'none' };
   const base = { id: order.id, fiat: order.fiat, local: num(order.local_amount) };
   const apps = order.pay_apps ?? [];
   if (order.status === 'picked') {
      // The team buys only when they said they are at their phone now.
      return readySeconds(order, now) > 0
         ? { state: 'getting_ready', ...base, apps }
         : { state: 'ready_check', ...base, apps, minutes: Math.max(3, num(order.pay_minutes) || 15), hours: hoursFor(order.fiat, now) };
   }
   if (order.status === 'open') {
      const end = order.pay_by ? Date.parse(order.pay_by) : NaN;
      const secondsLeft = Number.isFinite(end) ? Math.floor((end - now) / 1000) : 0;
      if (secondsLeft <= 0 || !order.seller_said_yes || !order.pay_to_name || !order.pay_to_number)
         return { state: 'time_up', id: order.id };
      const c = order.cost ?? {};
      const loanUsd = num(order.loan_usd);
      const parts = {
         lenderFeeUsd: num(c.lenderFeeUsd),
         sellerUsd: num(c.sellerUsd),
         sendFeeUsd: num(c.sendFeeUsd),
         keptUsd: num(c.keptUsd)
      };
      return {
         state: 'pay',
         ...base,
         apps,
         name: order.pay_to_name,
         number: order.pay_to_number,
         note: order.pay_to_note ?? '',
         payBy: order.pay_by as string,
         secondsLeft,
         cost: {
            loanUsd,
            ...parts,
            paysUsd: Math.round((loanUsd + parts.lenderFeeUsd + parts.sellerUsd + parts.sendFeeUsd + parts.keptUsd) * 100) / 100
         }
      };
   }
   if (order.status === 'expired') return { state: 'time_up', id: order.id };
   if (order.status === 'sent' || order.status === 'told_seller' || order.status === 'arrived')
      return { state: 'checking', ...base, needsTap: !closesByItself };
   // A problem without a kind is a wait: the least alarming thing to say.
   if (order.status === 'problem') return { state: 'problem', id: order.id, kind: problemOf(order.problem) ?? 'seller_waits' };
   if (order.status === 'done') return { state: 'done', id: order.id };
   return { state: 'none' };
};

/** The columns that hold another person's payment details: emptied when an order is over. */
export const WIPED = { pay_to_name: null, pay_to_number: null, pay_to_note: null } as const;

// --- Reading a screenshot of the Binance order ---------------------------------------------------------------------------

export const SHOT_PROMPT = `You are shown a screenshot of an open Binance P2P order, on the page that tells the buyer where to send the money.
Read only what is printed. Answer with JSON only:
{"is_order": true or false, "name": "the receiver's name exactly as printed, or empty",
 "number": "the account number, phone number or wallet ID to pay to, exactly as printed, or empty",
 "bank": "the bank or payment app named for the receiver, or empty",
 "amount": the amount of local money to pay as a number, or null,
 "currency": "its three-letter code, or empty",
 "minutes_left": whole minutes left on the payment clock, or null}
"is_order" is false when the picture is not such an order page. Never guess a digit you cannot read: leave the field empty.`;

export type Shot = { name: string; number: string; bank: string; amount: number | null; currency: string; minutesLeft: number | null };

/** The model's answer → what the team is shown to check. Null = not an order page, or nothing we can use. */
export const readShot = (raw: unknown): Shot | null => {
   const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
   if (!r || r.is_order !== true) return null;
   const amount = num(r.amount);
   const minutes = num(r.minutes_left);
   const shot: Shot = {
      name: clean(r.name, 80),
      number: clean(r.number, 60),
      bank: clean(r.bank, 60),
      amount: amount > 0 ? Math.round(amount * 100) / 100 : null,
      currency: /^[A-Za-z]{3}$/.test(clean(r.currency, 12)) ? clean(r.currency, 12).toUpperCase() : '',
      minutesLeft: minutes > 0 && minutes <= 180 ? Math.floor(minutes) : null
   };
   return shot.name || shot.number ? shot : null;
};

/** Does the screenshot belong to this order? The amount and the currency must be the ones we told the borrower. */
export const shotFits = (
   shot: Shot,
   order: Pick<OrderRow, 'fiat' | 'local_amount'>
): 'fits' | 'other_amount' | 'other_currency' | 'not_checked' => {
   if (shot.currency && shot.currency !== order.fiat) return 'other_currency';
   if (shot.amount === null) return 'not_checked';
   return Math.abs(shot.amount - num(order.local_amount)) < 0.005 ? 'fits' : 'other_amount';
};

// --- Reading the borrower's receipt --------------------------------------------------------------------------------------
// The team had to open the receipt and compare it with the order by eye before tapping "Transferred" in Binance. Now the
// receipt is read, and the team's post says what it shows next to what the order says. What is printed, never a verdict
// on the person; and a receipt that cannot be read only means the team looks, as before.

export const RECEIPT_PROMPT = `You are shown a receipt or confirmation screen of a money transfer from a bank or payment app.
Read only what is printed. Answer with JSON only:
{"is_receipt": true or false,
 "amount": the amount that was sent as a number, or null,
 "currency": "its three-letter code, or empty",
 "to_name": "the receiver's name exactly as printed, or empty",
 "to_number": "the receiver's account number, phone number or wallet ID exactly as printed, with any * or x that hide part of it, or empty",
 "outcome": "done" when it says the transfer succeeded, "waiting" when it says pending or processing, "failed" when it says failed or rejected, "" when it does not say}
"is_receipt" is false when the picture is not such a screen. Never guess a digit you cannot read: leave the field empty.`;

export type Receipt = {
   amount: number | null;
   currency: string;
   toName: string;
   toNumber: string;
   outcome: 'done' | 'waiting' | 'failed' | '';
};

/** The model's answer → what was read. Null = not a receipt, or nothing on it that we can use. */
export const readReceipt = (raw: unknown): Receipt | null => {
   const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
   if (!r || r.is_receipt !== true) return null;
   const amount = num(r.amount);
   const outcome = (['done', 'waiting', 'failed'] as const).find((o) => o === r.outcome) ?? '';
   const receipt: Receipt = {
      amount: amount > 0 ? Math.round(amount * 100) / 100 : null,
      currency: /^[A-Za-z]{3}$/.test(clean(r.currency, 12)) ? clean(r.currency, 12).toUpperCase() : '',
      toName: clean(r.to_name, 80),
      toNumber: clean(r.to_number, 60),
      outcome
   };
   return receipt.amount !== null || receipt.toNumber || receipt.toName ? receipt : null;
};

const plainAccount = (v: string) => v.replace(/[^0-9A-Za-z]/g, '').toLowerCase();

export type ReceiptCheck = { amount: 'same' | 'other' | 'unread'; account: 'same' | 'other' | 'unread'; outcome: Receipt['outcome'] };

/**
 * The receipt next to the order. The amount must be the order's to the cent, in the order's money when the receipt names
 * one. The account: apps hide part of a number (****3456), so the part that is printed after the last hidden character
 * must be the end of the order's number; fewer than 3 characters printed = not read.
 */
export const checkReceipt = (r: Receipt, order: Pick<OrderRow, 'fiat' | 'local_amount' | 'pay_to_number'>): ReceiptCheck => {
   const amount =
      r.amount === null
         ? 'unread'
         : Math.abs(r.amount - num(order.local_amount)) < 0.005 && (!r.currency || r.currency === order.fiat)
           ? 'same'
           : 'other';
   const ours = plainAccount(order.pay_to_number ?? '');
   const parts = r.toNumber.split(/[*•·#]+|[xX]{2,}/);
   const shown = plainAccount(parts[parts.length - 1] ?? '');
   const hidden = parts.length > 1;
   // Printed whole: the same number, or one of them with a country code in front (at least 6 characters the same).
   const whole = ours === shown || (Math.min(ours.length, shown.length) >= 6 && (ours.endsWith(shown) || shown.endsWith(ours)));
   const account = !ours || shown.length < 3 ? 'unread' : (hidden ? ours.endsWith(shown) : whole) ? 'same' : 'other';
   return { amount, account, outcome: r.outcome };
};

/** Does the receipt say everything the order needs, with nothing off? */
export const receiptFits = (c: ReceiptCheck): boolean =>
   c.amount === 'same' && c.account === 'same' && c.outcome !== 'failed' && c.outcome !== 'waiting';
