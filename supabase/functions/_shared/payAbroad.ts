// A borrower abroad has no GCash and no PDAX, only the money of the country they work in (Macau patacas, Hong Kong dollars,
// dirhams). The one market that takes that money for a $20 to $40 payment is Binance P2P: a seller there takes a local
// transfer and hands over USDT. This file is the thinking for Admin → Repay from abroad: which seller, how much local money,
// and what that really costs next to the lender's fee. Pure, no imports; the reading of Binance is in payAbroadRun.ts.
//
// WHO BUYS. The team member opens the order in their own Binance; the borrower pays the seller from their own account. Most
// sellers write in their terms that the paying account must carry the buyer's own name, "or no coins, no refund" (18 of the 21
// offers that fitted a small loan in patacas on the day this was written). So a seller's terms are read before the seller is offered:
// `refuses` are left out by default, `silent` are offered, and the team still asks the seller in the order chat before the
// borrower pays. A seller whose terms could not be read counts as refusing: the borrower's money is what is at risk.
//
// THE AMOUNT. The loan closes only when the borrower's Moodeng wallet holds the whole debt in USDC (auto-pay needs balance ≥
// owed). On the way from USDT in Binance to USDC on Base, Binance takes its send fee, and the swap can lose a cent. So the
// team buys the debt + the send fee + a little spare, rounded UP to 0.1 USDT.

/**
 * What the BORROWER pays for the sending: nothing (George, 2027-01-02: "I don't want her to add more friction. I want to
 * cover it. Whatever is the price"). Binance's and the bridge's fees come out of the owner's own USDT when the money is
 * sent on (payAbroadRefill.ts, cover_usd). It was 0.20 until then.
 */
export const SEND_FEE_USD = 0;
/** Spare for the USDT to USDC swap: without it the debt + the send fee, bought to the cent, can land one cent short. */
export const SPARE_USD = 0.1;
/** A seller with fewer orders in the last 30 days than this, or finishing fewer than this share, is not offered. */
export const STEADY_ORDERS = 50;
export const STEADY_RATE = 0.9;

export type Side = 'pay_in' | 'cash_out';
export type NameRule = 'refuses' | 'silent';

/** One offer as Binance lists it. `price` = local money for 1 USDT. */
export type Offer = {
   advNo: string;
   seller: string;
   price: number;
   /** The smallest and largest order, in local money. */
   min: number;
   max: number;
   /** USDT the seller still has in this offer. */
   available: number;
   payMinutes: number | null;
   apps: string[];
   monthOrders: number;
   finishRate: number;
   /** The seller's own written terms; null = not read (the list does not carry them). */
   terms: string | null;
};

/** An offer worked out for one amount. */
export type Choice = Offer & {
   /** Local money the borrower sends (pay in) or gets (cash out), 2 decimals. */
   local: number;
   /** What the seller's price costs over the bank rate, in dollars and as a share of the dollars moved. Never below 0. */
   extraUsd: number;
   extraShare: number;
   rule: NameRule;
   link: string;
};

const num = (v: unknown): number => {
   const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
   return Number.isFinite(n) ? n : 0;
};
const round2 = (n: number) => Math.round(n * 100) / 100;
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** Binance's list answer (bapi …/adv/search) → offers. Anything without a number, a price or a seller is dropped. */
export const readOffers = (json: unknown): Offer[] => {
   const rows = (json as { data?: unknown })?.data;
   if (!Array.isArray(rows)) return [];
   const out: Offer[] = [];
   for (const row of rows) {
      const adv = (row as { adv?: Record<string, unknown> })?.adv;
      const who = (row as { advertiser?: Record<string, unknown> })?.advertiser;
      if (!adv || !who) continue;
      const advNo = text(adv.advNo);
      const price = num(adv.price);
      const seller = text(who.nickName);
      if (!/^\d{6,30}$/.test(advNo) || price <= 0 || !seller) continue;
      const methods = Array.isArray(adv.tradeMethods) ? (adv.tradeMethods as Array<Record<string, unknown>>) : [];
      const minutes = num(adv.payTimeLimit);
      out.push({
         advNo,
         seller,
         price,
         min: num(adv.minSingleTransAmount),
         // The "dynamic" largest order is what the seller can fill right now; the plain one is the offer's own limit.
         max: num(adv.dynamicMaxSingleTransAmount) || num(adv.maxSingleTransAmount),
         available: num(adv.tradableQuantity) || num(adv.surplusAmount),
         payMinutes: minutes > 0 ? minutes : null,
         apps: methods.map((m) => text(m.tradeMethodName) || text(m.identifier)).filter(Boolean),
         monthOrders: num(who.monthOrderCount),
         finishRate: num(who.monthFinishRate),
         terms: null
      });
   }
   return out;
};

/** Binance's answer for one offer (bapi …/adv/selected-adv/<advNo>) → the seller's terms; null = the answer is not one. */
export const readTerms = (json: unknown): string | null => {
   const data = (json as { data?: { adv?: Record<string, unknown> } & Record<string, unknown> })?.data;
   const adv = data?.adv ?? data;
   if (!adv || typeof adv !== 'object' || !('advNo' in adv)) return null;
   return text((adv as Record<string, unknown>).remarks);
};

// "Third party" and "real name" in the words these sellers use, English and Chinese (both scripts). "本人" alone is left out on
// purpose: sellers also write it for "I" ("與本人無關", none of my business), which says nothing about who may pay.
const REFUSES = [
   /third[\s-]*part/i,
   /real[\s-]*name/i,
   /same[\s-]*name/i,
   /name[^.\n]{0,40}\bmatch/i,
   /\bown\s+(?:\w+\s+){0,2}(?:account|name|bank|payment|transfer|wallet|fps)/i,
   /第三方/,
   /實名|实名/,
   /同名/,
   /代付/,
   /非[^，。,.\s]{0,3}本人/,
   /本人(?:帳|賬|账|銀行|银行|名下|實名|实名|支付|付款|轉|转)/
];

/** Does this seller's writing refuse a payment from someone who is not the buyer? Not read = refuses. */
export const nameRule = (terms: string | null | undefined): NameRule => {
   if (terms === null || terms === undefined) return 'refuses';
   return REFUSES.some((re) => re.test(terms)) ? 'refuses' : 'silent';
};

/** USDT to buy so that the whole debt reaches the Moodeng wallet: debt + send fee + spare, rounded up to 0.1. */
export const usdtToBuy = (owedUsd: number): number => {
   if (!(owedUsd > 0)) return 0;
   return Math.ceil(round2(owedUsd + SEND_FEE_USD + SPARE_USD) * 10 - 1e-9) / 10;
};

export const buyLink = (advNo: string) => `https://c2c.binance.com/en/adv?code=${encodeURIComponent(advNo)}`;
/** Straight to one order of the owner's in Binance: where "Transferred, notify seller" is. */
export const orderLink = (orderNo: string) => `https://c2c.binance.com/en/fiatOrderDetail?orderNo=${encodeURIComponent(orderNo)}`;

export const steady = (o: Pick<Offer, 'monthOrders' | 'finishRate'>) => o.monthOrders >= STEADY_ORDERS && o.finishRate >= STEADY_RATE;

/**
 * The offers that can take this order, cheapest for the borrower first: the order is inside the seller's limits, the seller
 * has the USDT, and has a record. `bankRate` = local money for one dollar at the bank's middle rate; the extra is measured
 * against it. Paying in, a higher price costs more; cashing out, a lower price gives less.
 */
export const choose = (offers: Offer[], usdt: number, bankRate: number, side: Side = 'pay_in'): Choice[] => {
   if (!(usdt > 0) || !(bankRate > 0)) return [];
   const out: Choice[] = [];
   for (const o of offers) {
      const local = round2(usdt * o.price);
      if (local < o.min || (o.max > 0 && local > o.max)) continue;
      if (o.available > 0 && o.available < usdt) continue;
      if (!steady(o)) continue;
      const atBank = usdt * bankRate;
      const extraLocal = side === 'pay_in' ? local - atBank : atBank - local;
      const extraUsd = Math.max(0, round2(extraLocal / bankRate));
      out.push({ ...o, local, extraUsd, extraShare: Math.max(0, extraLocal / atBank), rule: nameRule(o.terms), link: buyLink(o.advNo) });
   }
   return out.sort((a, b) => (side === 'pay_in' ? a.price - b.price : b.price - a.price) || b.monthOrders - a.monthOrders);
};

/** The cheapest offer for each payment app, over the offers given (pass only the ones the team may use). */
export const bestByApp = (choices: Choice[]): Array<{ app: string; choice: Choice }> => {
   const seen = new Map<string, Choice>();
   for (const c of choices) for (const app of c.apps) if (!seen.has(app)) seen.set(app, c);
   return [...seen].map(([app, choice]) => ({ app, choice }));
};

/**
 * What the loan really costs the borrower when it is repaid this way, in its parts, so each can be shown with whose it is:
 * the lender's fee (Moodeng itself charges nothing), what the seller's price takes over the bank rate, and Binance's send fee. `keptUsd` is the spare that was bought
 * so nothing arrives short: it is sent on with the rest and stays in the borrower's wallet, so it is not a cost. `share` is
 * the cost over the money they borrowed.
 */
export const realCost = (loanUsd: number, owedUsd: number, usdt: number, choice: Pick<Choice, 'extraUsd'>) => {
   const lenderFeeUsd = round2(Math.max(0, owedUsd - loanUsd));
   const sellerUsd = round2(Math.max(0, choice.extraUsd));
   const sendFeeUsd = usdt > owedUsd ? Math.min(SEND_FEE_USD, round2(usdt - owedUsd)) : 0;
   const keptUsd = round2(Math.max(0, usdt - owedUsd - sendFeeUsd));
   const totalUsd = round2(lenderFeeUsd + sellerUsd + sendFeeUsd);
   return {
      lenderFeeUsd,
      sellerUsd,
      sendFeeUsd,
      keptUsd,
      totalUsd,
      share: loanUsd > 0 ? totalUsd / loanUsd : 0,
      lenderShare: loanUsd > 0 ? lenderFeeUsd / loanUsd : 0
   };
};
