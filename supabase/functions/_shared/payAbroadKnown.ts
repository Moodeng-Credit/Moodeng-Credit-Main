// Repay from abroad: sellers we have paid before. (George, 2027-01-02: "find a way to automate this more".)
//
// The team's part of an order was three things: tap Buy in Binance, paste the order's screenshot and tap "the seller said
// yes", tap "Transferred". The middle one exists because Binance gives the seller's account only on its own order screen,
// and because a seller must agree that a friend pays. Both are known for a seller who has been through it: the borrower
// paid that account, and the seller released. So that account is kept on file (pay_abroad_seller_details), and the next
// time the team buys from that seller for the same money and the same app, the borrower's card opens by itself the moment
// Binance's history shows the order. No screenshot, no question to the seller, no tap on our page.
//
// What keeps it honest:
//   - on file only after the seller RELEASED for a payment into that account, never from a screenshot alone;
//   - only for the same seller, currency and payment app, and only for FILE_DAYS after the last release;
//   - the team's post says which account was shown (its last digits): another account on the Binance order = add its
//     screenshot, the card changes and the file is dropped;
//   - a seller with details on file is preferred only while they cost at most NEAR_SHARE more than the cheapest one.
//   - the same small price room goes to a seller who gives 30 minutes or more to pay, over one who gives 15.
//
// Pure. The rows and the doing are payAbroadOrdersRun.ts.
import type { Choice } from './payAbroad.ts';
import { CLOCK_SPARE_MIN, type OrderRow } from './payAbroadOrders.ts';

/** How long a seller's account stays on file after their last release. */
export const FILE_DAYS = 60;
/** A seller on file is taken over the cheapest one while their price is at most this much higher. */
export const NEAR_SHARE = 0.005;
/** Fewer minutes than this left on the seller's clock: the card is not opened by itself, a person looks. */
export const FILE_MIN_MINUTES = 4;

export type SellerFile = {
   seller: string;
   fiat: string;
   app: string;
   pay_to_name: string;
   pay_to_number: string;
   pay_to_note: string | null;
   proven_at: string;
};

/**
 * The payment app of an order: the one the borrower asked for, or the only one the seller takes. Null = the seller takes
 * several and nobody said which, so which account it was is not known: nothing is filed and nothing opens by itself.
 */
export const appOf = (order: Pick<OrderRow, 'app' | 'pay_apps'>): string | null => {
   const asked = typeof order.app === 'string' ? order.app.trim() : '';
   const apps = order.pay_apps ?? [];
   if (asked) return apps.length === 0 || apps.includes(asked) ? asked : null;
   return apps.length === 1 ? apps[0] : null;
};

/** One seller, one money, one app: the key a file is kept under. */
export const fileKey = (seller: string, fiat: string, app: string): string => `${seller}|${fiat.toUpperCase()}|${app}`;

/** Is this file still good to show to a borrower? */
export const fileFresh = (file: Pick<SellerFile, 'proven_at' | 'pay_to_name' | 'pay_to_number'> | null, now: number): boolean => {
   if (!file || !file.pay_to_name || !file.pay_to_number) return false;
   const at = Date.parse(file.proven_at);
   return Number.isFinite(at) && at <= now + 60_000 && now - at <= FILE_DAYS * 24 * 3600_000;
};

/**
 * Minutes for the borrower's clock when the card opens by itself: the seller's limit, less what has passed since the order
 * was made on Binance, less the usual spare. 0 = too little left (or the time is not known): not opened by itself.
 */
export const fileMinutes = (binanceCreateMs: number, payMinutes: number | null, now: number): number => {
   if (!Number.isFinite(binanceCreateMs) || binanceCreateMs <= 0) return 0;
   const limit = Math.max(3, Math.min(120, Number(payMinutes) || 15));
   const passed = Math.max(0, (now - binanceCreateMs) / 60_000);
   const left = Math.floor(limit - passed - CLOCK_SPARE_MIN);
   return left >= FILE_MIN_MINUTES ? left : 0;
};

/** Binance's states of an order that nobody has paid into yet: the only ones a card may open by itself on. */
export const binanceFresh = (orderStatus: string): boolean =>
   !['BUYER_PAYED', 'DISTRIBUTING', 'COMPLETED', 'IN_APPEAL', 'CANCELLED', 'CANCELLED_BY_SYSTEM'].includes(orderStatus.toUpperCase());

/** A seller who gives at least this many minutes to pay leaves nobody in a hurry. */
export const ROOMY_MINUTES = 30;

/**
 * The seller for one app out of the usable ones (`usable` = the caller's rule, already applied). The cheapest, with two
 * things that beat a price difference of at most NEAR_SHARE, a few cents of the borrower's money:
 *   1. a seller whose account is on file: the team then only taps Buy;
 *   2. else, when the cheapest gives less than ROOMY_MINUTES to pay, one who gives that much: with a seller we have not
 *      been through it with, the team still has to ask, take a screenshot and open the card inside the seller's clock.
 */
export const pickSeller = (usable: Choice[], app: string, onFile: ReadonlySet<string>): Choice | null => {
   const fits = usable.filter((c) => c.apps.includes(app)).sort((a, b) => a.local - b.local);
   const cheapest = fits[0] ?? null;
   if (!cheapest) return null;
   const near = fits.filter((c) => c.local <= cheapest.local * (1 + NEAR_SHARE));
   const known = near.find((c) => onFile.has(c.seller));
   if (known) return known;
   if ((cheapest.payMinutes ?? 15) >= ROOMY_MINUTES) return cheapest;
   return near.find((c) => (c.payMinutes ?? 15) >= ROOMY_MINUTES) ?? cheapest;
};

/** The end of an account number, for the team to compare with the Binance order. Never the whole number in a chat. */
export const endOf = (number: string): string => {
   const plain = number.replace(/[^0-9A-Za-z]/g, '');
   return plain.length <= 4 ? plain : plain.slice(-4);
};

/** Are these the details on file? Spaces, dashes and capitals do not count. */
export const sameAccount = (a: string | null | undefined, b: string | null | undefined): boolean => {
   const plain = (v: string | null | undefined) => (v ?? '').replace(/[^0-9A-Za-z@.]/g, '').toLowerCase();
   return plain(a) !== '' && plain(a) === plain(b);
};

/** The team's post when a card opened by itself. Its first line is the rule in team_post_rules. */
export const openedPost = (
   o: Pick<OrderRow, 'seller' | 'fiat' | 'local_amount'>,
   name: string,
   file: SellerFile,
   minutes: number
): string =>
   [
      `🟢 Card opened by itself · ${name}`,
      `You bought from ${o.seller}, and their ${file.app} account is on file from ${file.proven_at.slice(0, 10)}: ${name} sees where to pay now and has ${minutes} minutes.`,
      `Look once at the Binance order: the account there must end in ${endOf(file.pay_to_number)}. Another account = add the order's screenshot on the page, and the card changes.`
   ].join('\n');

// --- Less to type, less to wait for -------------------------------------------------------------------------------------

/** What the team asks a seller they have not bought from before, ready to paste into the order chat. */
export const SELLER_QUESTION =
   'Hello! A friend of mine will send the payment from their own account, for the exact amount. Is that OK with you?';

/** A seller whose order was cancelled before anybody paid (they said no, or did not answer) is left out for this long. */
export const SKIP_DAYS = 7;
export const skipFresh = (skippedAt: string, now: number): boolean => {
   const at = Date.parse(skippedAt);
   return Number.isFinite(at) && now - at <= SKIP_DAYS * 24 * 3600_000;
};

/**
 * Is money moving right now? Then Binance is read every few seconds and not once a minute: a card opens seconds after
 * the team's Buy, and the borrower's money goes out seconds after the seller releases. Ready to buy, or a receipt in / the
 * seller told within the last half hour.
 */
export const movingNow = (
   orders: Array<Pick<OrderRow, 'status' | 'ready_at' | 'updated_at'>>,
   now: number,
   readyFor: (o: Pick<OrderRow, 'ready_at'>, now: number) => number
): boolean =>
   orders.some(
      (o) =>
         (o.status === 'picked' && readyFor(o, now) > 0) ||
         ((o.status === 'sent' || o.status === 'told_seller') && now - Date.parse(o.updated_at) <= 30 * 60_000)
   );
