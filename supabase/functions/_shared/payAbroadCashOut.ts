// Cash out abroad: the off-ramp (George, 2027-01-02: "we get pinged when someone wants an off-ramp ... it does everything
// for us, and I press a few buttons"; "on their side they see the information, what they need to upload ... what
// information they need to give to receive the money").
//
// A borrower who is abroad has USDC in their Moodeng wallet and wants it in the money of the country they are in. The team
// sells the same amount of USDT on Binance P2P to a buyer, and that buyer pays the BORROWER's own account (their M Pay,
// their bank). In this order, so nobody is ever out of pocket:
//
//   asked     they chose an amount and an app and gave the name and number of THEIR account; the team is told
//   locked    their USDC is with us (seen on Base, the exact amount, from their own wallet). Since 2027-01-02 it goes straight
//             into the owner's Binance and becomes USDT by itself (payAbroadCashIn.ts); then we can sell
//   selling   the team opened the sale on Binance and gave the buyer that account
//   paid      the buyer says they paid
//   got       the borrower says the money is in their account, with a screenshot: now the team releases the USDT
//   done      released
//   problem   something a person must look at      cancelled   stopped before any money moved
//   given_back  stopped after their USDC was in the float: it was sent back to them
//
// The two taps inside Binance (Sell, Release) stay a person's. Everything around them is here and in payAbroadCashOutRun.ts.
// This file is pure: who may ask, what may be asked, what the card shows, what the team is told.
import type { Choice } from './payAbroad.ts';
import type { BinanceOrder } from './payAbroadBinance.ts';
import { accountNumberProblem, cleanAccountNumber } from './pesoCashOut.ts';

export const CASH_MIN_USD = 5;
export const CASH_MAX_USD = 100;
/** At home in the Philippines nobody on Binance buys for less than about ₱500 (checked 2027-01-02). */
export const CASH_MIN_USD_PHP = 8;
export const cashMin = (fiat: string): number => (fiat === 'PHP' ? CASH_MIN_USD_PHP : CASH_MIN_USD);
/** They asked and did not send their USDC: after this the ask is stopped, so a stale one does not block a new one. */
export const SEND_MINUTES = 30;
/** A buyer whose price gives more than this under the middle rate is not offered. */
export const CASH_MAX_EXTRA = 0.08;

export const CASH_STATES = ['asked', 'locked', 'selling', 'paid', 'got', 'done', 'problem', 'cancelled', 'given_back'] as const;
export type CashState = (typeof CASH_STATES)[number];
export const CASH_PROBLEMS = ['buyer_waits', 'amount', 'released_early', 'other'] as const;
export type CashProblem = (typeof CASH_PROBLEMS)[number];
export const cashProblemOf = (v: unknown): CashProblem | null => CASH_PROBLEMS.find((p) => p === v) ?? null;

const LIVE: CashState[] = ['asked', 'locked', 'selling', 'paid', 'got', 'problem'];
export const cashLive = (s: CashState) => LIVE.includes(s);
/** Their USDC is with us: the cash-out cannot simply be dropped any more. */
export const cashHeld = (s: CashState) => s === 'locked' || s === 'selling' || s === 'paid' || s === 'got' || s === 'problem';

export type CashRow = {
   id: string;
   user_id: string;
   status: CashState;
   problem: string | null;
   fiat: string;
   usd: number | string;
   app: string;
   pay_to_name: string | null;
   pay_to_number: string | null;
   local_amount: number | string | null;
   extra_usd: number | string | null;
   buyer: string | null;
   adv_no: string | null;
   pay_minutes: number | null;
   from_wallet: string | null;
   float_wallet: string | null;
   tx_hash: string | null;
   locked_at: string | null;
   proof_path: string | null;
   binance_order_no: string | null;
   binance_status: string | null;
   /** How far their USDC is on its way to being USDT (payAbroadCashIn.ts). Null = it went to the float wallet. */
   coin_state?: string | null;
   coin_error?: string | null;
   coin_person_at?: string | null;
   created_at: string;
   updated_at: string;
};

/** Their account's name and number are dropped the moment a cash-out closes: nobody needs them after that. */
export const CASH_WIPED = { pay_to_name: null, pay_to_number: null } as const;

// --- the team's own taps -----------------------------------------------------------------------------------------------

export type TeamMove = 'selling' | 'paid' | 'got' | 'done' | 'problem' | 'locked' | 'cancelled' | 'given_back';
const MOVES: Record<CashState, TeamMove[]> = {
   // Nothing moved yet: it can only be stopped.
   asked: ['cancelled'],
   locked: ['selling', 'paid', 'got', 'problem', 'given_back'],
   selling: ['paid', 'got', 'problem', 'locked', 'given_back'],
   paid: ['got', 'problem', 'locked'],
   // The release is the last step, and only after they said the money is with them.
   got: ['done', 'problem'],
   problem: ['locked', 'selling', 'paid', 'got', 'done', 'given_back'],
   done: [],
   cancelled: [],
   given_back: []
};
export const mayCashMove = (from: CashState, to: TeamMove): boolean => MOVES[from].includes(to);

// --- what a borrower may ask -------------------------------------------------------------------------------------------

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export type Ask = { usd: number; app: string; name: string; number: string };
export type AskProblem = 'bad_amount' | 'over_balance' | 'no_app' | 'no_name' | 'no_number' | 'bad_mobile' | 'bad_account';

// --- an account in the Philippines ---
// In December 2026 every peso payout that came back had a wrong account number: people typed their phone number where the
// bank account goes. Here a buyer on Binance sends the pesos by hand, and pesos sent to a stranger do not come back.

/** The e-wallets whose account number IS the phone number, in Binance's spelling. */
const PHONE_WALLET = /^(g-?cash|pay ?maya|maya|shopeepay.*|grab ?pay.*)$/i;
export const paidByPhone = (fiat: string, app: string): boolean => fiat === 'PHP' && PHONE_WALLET.test(app.trim());

/** "Bank Transfer" does not say WHICH bank, and the form asks for a name and a number only: not offered in the Philippines. */
const namesNoBank = (fiat: string, app: string): boolean => fiat === 'PHP' && /^bank transfer$/i.test(app.trim());

/** What is wrong with the number for the app they chose; null = nothing we can see. Only the Philippines has rules. */
export const cashNumberProblem = (fiat: string, app: string, number: string): 'bad_mobile' | 'bad_account' | null => {
   if (fiat !== 'PHP') return null;
   if (paidByPhone(fiat, app)) return /^(0|63)?9\d{9}$/.test(cleanAccountNumber(number)) ? null : 'bad_mobile';
   return accountNumberProblem(number) ? 'bad_account' : null;
};

/**
 * What they typed → an ask, or the first thing that is missing. The amount is dollars with cents, between the least and the
 * most, and never more than is in their wallet. The name and number are THEIR account: where the money is sent.
 */
export const readCashAsk = (
   body: Record<string, unknown>,
   balanceUsd: number,
   fiat = ''
): { ok: true; ask: Ask } | { ok: false; why: AskProblem } => {
   const raw = typeof body.usd === 'number' ? String(body.usd) : clean(body.usd, 12);
   if (!/^(0|[1-9][0-9]{0,3})(\.[0-9]{1,2})?$/.test(raw)) return { ok: false, why: 'bad_amount' };
   const usd = Math.round(Number(raw) * 100) / 100;
   if (!(usd >= cashMin(fiat) && usd <= CASH_MAX_USD)) return { ok: false, why: 'bad_amount' };
   if (usd > balanceUsd + 1e-9) return { ok: false, why: 'over_balance' };
   const app = clean(body.app, 60);
   if (!app || namesNoBank(fiat, app)) return { ok: false, why: 'no_app' };
   const name = clean(body.name, 80);
   if (name.length < 2) return { ok: false, why: 'no_name' };
   const number = clean(body.number, 40);
   if (!/^[0-9A-Za-z +()\-_.@]{4,40}$/.test(number) || !/[0-9]{3}/.test(number.replace(/[^0-9]/g, '')))
      return { ok: false, why: 'no_number' };
   const wrong = cashNumberProblem(fiat, app, number);
   if (wrong) return { ok: false, why: wrong };
   return { ok: true, ask: { usd, app, name, number } };
};

// --- who would pay them ------------------------------------------------------------------------------------------------

/** A buyer the team may really use: their terms do not refuse paying another person's account, and their price is fair. */
export const usableBuyer = (c: Choice) => c.rule === 'silent' && c.extraShare <= CASH_MAX_EXTRA;

export type CashApp = { app: string; local: number; extraUsd: number };

/** Each app somebody would pay into today, with the MOST the borrower would get there. Null = nobody: nothing is offered. */
export const cashOffer = (choices: Choice[], fiat = ''): CashApp[] | null => {
   const best = new Map<string, CashApp>();
   for (const c of choices) {
      if (!usableBuyer(c)) continue;
      for (const app of c.apps) {
         if (namesNoBank(fiat, app)) continue;
         const had = best.get(app);
         if (!had || c.local > had.local) best.set(app, { app, local: c.local, extraUsd: c.extraUsd });
      }
   }
   if (!best.size) return null;
   return [...best.values()].sort((a, b) => b.local - a.local || a.app.localeCompare(b.app));
};

/** The best-paying usable buyer for the app they asked for, leaving out the ones that are busy with a sale like this one. */
export const buyerFor = (choices: Choice[], app: string, busy: ReadonlySet<string> = new Set()): Choice | null =>
   choices.filter((c) => usableBuyer(c) && c.apps.includes(app) && !busy.has(c.advNo)).sort((a, b) => b.local - a.local || b.monthOrders - a.monthOrders)[0] ??
   null;

// --- one at a time ---------------------------------------------------------------------------------------------------
// Two people cash out about the same amount at the same moment and the best buyer is the same for both: on Binance the two
// sales look exactly alike. Then the program could tie a sale to the wrong person, and the team could give the buyer the
// wrong account. So a buyer gets ONE of them at a time: the other goes to another buyer, or waits for its turn.

/** May the team sell now? A cash-out through the float (no coin_state) never waited for this. */
export const coinsReady = (state: string | null | undefined): boolean => !state || state === 'ready' || state === 'by_hand';

/** Binance's own fee or rounding must never make two amounts meet: twice what matchSell allows. */
const ALIKE = 0.02;
type Sale = Pick<CashRow, 'id' | 'status' | 'fiat' | 'usd' | 'adv_no' | 'coin_state'>;
export const looksAlike = (a: Pick<Sale, 'fiat' | 'usd'>, b: Pick<Sale, 'fiat' | 'usd'>): boolean =>
   a.fiat === b.fiat && Math.abs(Number(a.usd) - Number(b.usd)) <= Math.max(Number(a.usd), Number(b.usd)) * ALIKE;
/** It has a buyer and may be on Binance right now. Before the USDT is there, its buyer is only a guess from the ask. */
export const onSale = (r: Sale): boolean => Boolean(r.adv_no) && cashHeld(r.status) && (r.status !== 'locked' || coinsReady(r.coin_state));
/** The running sales that could be mistaken for this one. */
export const alikeSales = <T extends Sale>(row: Sale, all: T[]): T[] =>
   all.filter((o) => o.id !== row.id && onSale(o) && looksAlike(row, o));

// --- what their card shows ---------------------------------------------------------------------------------------------

export type CashCard =
   | { state: 'none' }
   /** Nobody asked yet: the apps somebody would pay into today, for `usd` dollars, and how much is in the wallet. */
   | { state: 'offer'; fiat: string; usd: number; balance: number; apps: CashApp[]; /** The least they can cash out. Not said = $5. */ least?: number }
   /** They asked: send exactly this to start. `minutes` = how long the ask still stands. */
   | { state: 'send'; id: string; usd: number; fiat: string; local: number | null; app: string; floatWallet: string; minutes: number }
   | { state: 'waiting'; id: string; usd: number; fiat: string; local: number | null; app: string }
   | { state: 'paying'; id: string; usd: number; fiat: string; local: number | null; app: string; paid: boolean }
   | { state: 'checking'; id: string; fiat: string; local: number | null }
   | { state: 'done'; id: string; fiat: string; local: number | null }
   | { state: 'problem'; id: string; kind: CashProblem; canConfirm: boolean }
   | { state: 'given_back'; id: string; usd: number };

const num = (v: number | string | null | undefined): number | null =>
   v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v);

/** Minutes an ask still stands (their USDC not sent yet). 0 = over. */
export const sendMinutesLeft = (row: Pick<CashRow, 'created_at'>, now: number): number =>
   Math.max(0, Math.ceil((Date.parse(row.created_at) + SEND_MINUTES * 60_000 - now) / 60_000));

/** What the borrower sees for a cash-out of theirs. Never a Binance name, never the buyer. */
export const cashCard = (row: CashRow, now: number): CashCard => {
   const usd = Number(row.usd);
   const local = num(row.local_amount);
   switch (row.status) {
      case 'asked': {
         const minutes = sendMinutesLeft(row, now);
         if (!minutes || !row.float_wallet) return { state: 'none' };
         return { state: 'send', id: row.id, usd, fiat: row.fiat, local, app: row.app, floatWallet: row.float_wallet, minutes };
      }
      case 'locked':
         return { state: 'waiting', id: row.id, usd, fiat: row.fiat, local, app: row.app };
      case 'selling':
      case 'paid':
         return { state: 'paying', id: row.id, usd, fiat: row.fiat, local, app: row.app, paid: row.status === 'paid' };
      case 'got':
         return { state: 'checking', id: row.id, fiat: row.fiat, local };
      case 'done':
         return { state: 'done', id: row.id, fiat: row.fiat, local };
      case 'problem': {
         const kind = cashProblemOf(row.problem) ?? 'other';
         // Released before they said so: the one thing left is their own "I got it".
         return { state: 'problem', id: row.id, kind, canConfirm: kind === 'released_early' && !row.proof_path };
      }
      case 'given_back':
         return { state: 'given_back', id: row.id, usd };
      default:
         return { state: 'none' };
   }
};

// --- what the team is told ---------------------------------------------------------------------------------------------

const MONEY_SIGN: Record<string, string> = { MOP: 'MOP$', HKD: 'HK$', PHP: '₱' };
export const cashLocal = (fiat: string, amount: number | string | null): string =>
   amount === null || !Number.isFinite(Number(amount))
      ? fiat
      : `${MONEY_SIGN[fiat] ?? fiat} ${Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const usdText = (n: number | string) => `$${Number(n).toFixed(2)}`;

/** The three posts, and the loud one. The first line of each is its rule in team_post_rules. */
export const cashAskedPost = (name: string, row: Pick<CashRow, 'usd' | 'fiat' | 'app' | 'local_amount' | 'coin_state'>): string =>
   [
      `💵 Wants to cash out abroad · ${name}`,
      `${name} asks to turn ${usdText(row.usd)} into about ${cashLocal(row.fiat, row.local_amount)}, paid to their ${row.app}.`,
      row.coin_state
         ? 'Nothing to do yet: their USDC goes to your Binance and is changed to USDT by itself. You get a post when you can sell.'
         : 'Nothing to do yet: their USDC comes to the float first. You get a post the moment it is there.'
   ].join('\n');

/** Their account's name and number are NOT in the post: they are on the page, for the person who sells. */
/** Enough to see that it is the right account. The whole number is never in a post: posts stay, the number is wiped. */
const lastFour = (number: string | null): string => (number ?? '').replace(/[^0-9A-Za-z]/g, '').slice(-4) || '?';

export const cashLockedPost = (
   name: string,
   row: Pick<CashRow, 'usd' | 'fiat' | 'app' | 'local_amount' | 'buyer' | 'coin_state' | 'pay_to_name' | 'pay_to_number'>
): string =>
   [
      `🔒 Cash-out ready to sell · ${name}`,
      `${name}'s ${usdText(row.usd)} ${row.coin_state ? 'is in your Binance as USDT' : 'USDC is in the float'}. They get about ${cashLocal(row.fiat, row.local_amount)} to their ${row.app}.`,
      row.buyer
         ? `Sell ${Number(row.usd)} USDT to ${row.buyer} on Binance, and give the buyer THIS account: ${row.app}, ${row.pay_to_name ?? 'no name'}, number ending in ${lastFour(row.pay_to_number)}. Copy the full number from the page.`
         : 'No buyer is free for their app right now. Open the page and look again.'
   ].join('\n');

export const cashGotPost = (name: string, row: Pick<CashRow, 'fiat' | 'local_amount' | 'app' | 'buyer'>): string =>
   [
      `🧾 Cash-out received · ${name}`,
      `${name} says ${cashLocal(row.fiat, row.local_amount)} is in their ${row.app}. Their screenshot is below.`,
      `If it is right, release the USDT to ${row.buyer ?? 'the buyer'} in Binance.`
   ].join('\n');

export const cashReleasedEarlyPost = (name: string, row: Pick<CashRow, 'fiat' | 'local_amount' | 'app'>): string =>
   [
      `🚨 Cash-out released before they confirmed · ${name}`,
      `The USDT is released on Binance, and ${name} has not said that ${cashLocal(row.fiat, row.local_amount)} reached their ${row.app}.`,
      'Ask them now. Their card asks them to tap "I got it" too.'
   ].join('\n');

/** The Messenger line when the buyer says they paid. No account number, no link. */
export const cashPaidText = (name: string, fiat: string, local: number | string | null, app: string): string =>
   `${name.trim().split(/\s+/)[0] || 'Hi'}, ${cashLocal(fiat, local)} should be in your ${app} now. Please look, then open the Moodeng app, tap Cash out, and tap "I got it".`;

// --- what Binance's own history means for a cash-out ---------------------------------------------------------------------

export type CashOurs = Pick<CashRow, 'status' | 'fiat' | 'adv_no' | 'usd' | 'locked_at' | 'binance_order_no' | 'proof_path'>;

/**
 * Which Binance order is this cash-out? One we know by its number; else a SELL of USDT to the SAME ad, in the same money,
 * for the amount the team was told to sell (within 1%), made after the borrower's USDC was in the float. Never a guess
 * across ads or amounts.
 */
export const matchSell = (ours: CashOurs, list: BinanceOrder[], taken: Set<string>): BinanceOrder | null => {
   if (ours.binance_order_no) return list.find((b) => b.orderNumber === ours.binance_order_no) ?? null;
   const usd = Number(ours.usd);
   if (!ours.adv_no || !ours.locked_at || !(usd > 0)) return null;
   const since = Date.parse(ours.locked_at) - 60_000;
   const fits = list.filter(
      (b) =>
         !taken.has(b.orderNumber) &&
         // A sale that was dropped is not taken up: the next try is a new order on Binance.
         b.orderStatus !== 'CANCELLED' &&
         b.orderStatus !== 'CANCELLED_BY_SYSTEM' &&
         b.tradeType === 'SELL' &&
         b.asset === 'USDT' &&
         b.advNo === ours.adv_no &&
         b.fiat === ours.fiat &&
         b.createTime >= since &&
         Math.abs(b.amount - usd) <= usd * 0.01
   );
   return fits.sort((a, b) => b.createTime - a.createTime)[0] ?? null;
};

export type CashStep =
   | { to: 'selling' | 'paid' | 'done' }
   | { to: 'problem'; problem: CashProblem }
   /** The sale was dropped on Binance (the buyer would not pay a friend's account): back to "ready to sell". */
   | { to: 'locked' };

/**
 * What Binance's state means for a cash-out. null = nothing to do.
 *   open on Binance      → "selling"
 *   marked paid          → "paid" (they are told to look at their account)
 *   released             → done, but ONLY when they already said the money is with them; before that it is a problem a
 *                          person must look at now: the USDT is gone and we do not know that they were paid
 *   cancelled            → back to "ready to sell"; after they said "I got it" it is a problem (they hold money for a dead sale)
 *   in appeal            → a problem
 */
export const cashStepFor = (ours: Pick<CashOurs, 'status'>, b: BinanceOrder): CashStep | null => {
   const s = ours.status;
   if (s !== 'locked' && s !== 'selling' && s !== 'paid' && s !== 'got') return null;
   if (b.orderStatus === 'COMPLETED') return s === 'got' ? { to: 'done' } : { to: 'problem', problem: 'released_early' };
   if (b.orderStatus === 'BUYER_PAYED' || b.orderStatus === 'DISTRIBUTING')
      return s === 'locked' || s === 'selling' ? { to: 'paid' } : null;
   if (b.orderStatus === 'CANCELLED' || b.orderStatus === 'CANCELLED_BY_SYSTEM') {
      if (s === 'got') return { to: 'problem', problem: 'other' };
      // Also when it already stands at "ready to sell": the dropped sale is let go of, so the next one can be found.
      return { to: 'locked' };
   }
   if (b.orderStatus === 'IN_APPEAL') return { to: 'problem', problem: 'buyer_waits' };
   if (b.orderStatus === 'TRADING' || b.orderStatus === 'PENDING') return s === 'locked' ? { to: 'selling' } : null;
   return null;
};
