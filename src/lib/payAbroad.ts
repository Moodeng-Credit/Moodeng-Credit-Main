// Admin → Repay from abroad: what the page asks the server, and the words it shows. The thinking (which seller, how much,
// what it costs) is supabase/functions/_shared/payAbroad.ts; the reading of Binance is payAbroadRun.ts, behind the team-only
// `payAbroad` actions of stableyard-deposit-address.
import { nameOf, signOf } from '@/lib/payCurrency';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

import type { Choice, Side } from '../../supabase/functions/_shared/payAbroad';

export type { Choice, Side };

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
   wallet: string | null;
   /** They asked on their Repay screen to pay in local money, with this payment app. */
   asked?: { app: string; at: string } | null;
   /** Auto-pay closes their loan by itself when the USDC lands; false = they still have to tap Repay. */
   closes?: boolean;
};

export type Sellers = { fiat: string; side: Side; usdt: number; bankRate: number; choices: Choice[]; listed: number };

/** Why no sellers came back, in words for the page. */
const WHY: Record<string, string> = {
   bad_currency: 'Type the currency as three letters, like MOP or HKD.',
   bad_amount: 'Type an amount between $1 and $2,000.',
   no_rate: 'No market rate for this currency today, so the cost can’t be worked out. Try again in a few minutes.',
   binance_down: 'Binance did not answer. Try again in a minute.'
};

const call = async <T>(body: Record<string, unknown>): Promise<T> => {
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('stableyard-deposit-address', { body });
   if (error) throw new Error('The server did not answer. Try again.');
   return data as T;
};

export const loadPeopleAbroad = async (): Promise<PersonAbroad[]> => {
   const got = await call<{ people?: PersonAbroad[] }>({ payAbroad: 'people' });
   if (!Array.isArray(got?.people)) throw new Error('The list could not be read. Try again.');
   return got.people;
};

export const loadSellers = async (fiat: string, owedUsd: number, side: Side): Promise<Sellers> => {
   const got = await call<({ ok: true } & Sellers) | { ok: false; why: string }>({ payAbroad: 'sellers', fiat, owedUsd, side });
   if (!got || got.ok !== true) throw new Error(WHY[(got as { why?: string })?.why ?? ''] ?? 'The sellers could not be read. Try again.');
   return got;
};

export const usd = (n: number) => `$${n.toFixed(2)}`;
/** "MOP$ 328.25": always two decimals, it is an amount somebody types into a payment app. */
export const localMoney = (n: number, fiat: string) =>
   `${fiat === 'PHP' ? '₱' : signOf(fiat)} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const percent = (share: number) => `${(share * 100).toFixed(1)}%`;

/** The browser's own names read like a form ("Macao SAR China"): the two we meet most are said the way people say them. */
const PLACES: Record<string, string> = { MO: 'Macau', HK: 'Hong Kong' };
/** Where a country code is not in the browser's list, the code itself. */
export const countryName = (code: string): string => {
   if (PLACES[code]) return PLACES[code];
   try {
      return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code;
   } catch {
      return code;
   }
};
export const moneyName = (fiat: string) => nameOf(fiat);

export type Cost = {
   lenderFeeUsd: number;
   sellerUsd: number;
   sendFeeUsd: number;
   keptUsd: number;
   totalUsd: number;
   share: number;
   lenderShare: number;
};

/**
 * The first message to the borrower once a seller is picked. Every cost is named with whose it is (George, 2027-01-01:
 * "break it down for them so we are transparent"). The loan's fee is the LENDER's: Moodeng itself charges nothing, so it is
 * never called "our fee" or "Moodeng's fee". The lender is not named. No seller name or account number in it: those come from the order
 * itself and show ONLY in the borrower's app, after the seller has said yes: "send money to this number" in a chat is
 * exactly what a scammer writes, so the team never does.
 */
export const messageFor = (
   person: Pick<PersonAbroad, 'name' | 'loanUsd'> | null,
   choice: Pick<Choice, 'local' | 'apps' | 'payMinutes'>,
   fiat: string,
   cost: Cost | null = null
): string => {
   const first = person?.name.trim().split(/\s+/)[0];
   const app =
      choice.apps.length === 1 ? choice.apps[0] : choice.apps.slice(0, -1).join(', ') + ' or ' + choice.apps[choice.apps.length - 1];
   const costs = cost
      ? [
           '',
           `What is in that amount, on top of the ${usd(person?.loanUsd ?? 0)} you borrowed:`,
           `- The lender's fee: ${usd(cost.lenderFeeUsd)}`,
           `- The money changer's rate: ${usd(cost.sellerUsd)}`,
           `- Binance's sending fee: ${usd(cost.sendFeeUsd)}`,
           ...(cost.keptUsd > 0 ? [`- ${usd(cost.keptUsd)} extra so nothing arrives short. It stays in your Moodeng wallet.`] : []),
           "As always, Moodeng's fees are 0."
        ]
      : [];
   return [
      `Hi${first ? ` ${first}` : ''}! Your payment is ready to go.`,
      `Please get ${localMoney(choice.local, fiat)} ready in ${app}.`,
      `Open the Moodeng app and tap Repay. Tap "I'm ready now" when you have ${choice.payMinutes ?? 15} minutes with your phone.`,
      'The name and number to send it to show only in the app. We never send them in a chat.',
      'After sending, add your receipt in the app. Leave the note of the payment empty.',
      ...costs
   ].join('\n');
};

// --- The order: what goes between the team member who bought and the borrower who pays --------------------------------

export type OrderState = 'picked' | 'open' | 'sent' | 'told_seller' | 'arrived' | 'problem' | 'done' | 'cancelled' | 'expired';
/** What is wrong after "I sent it": the seller has not confirmed, the amount is not the order's, the receipt cannot be read. */
export type OrderProblem = 'seller_waits' | 'amount' | 'receipt';
export type TeamOrder = {
   id: string;
   user_id: string;
   loan_id: string;
   status: OrderState;
   fiat: string;
   local_amount: number | string;
   usdt: number | string;
   owed_usd: number | string;
   seller: string;
   adv_no: string;
   pay_apps: string[] | null;
   pay_minutes: number | null;
   pay_to_name: string | null;
   pay_to_number: string | null;
   pay_to_note: string | null;
   name: string;
   wallet: string | null;
   receiptUrl: string | null;
   secondsLeft: number | null;
   /** Seconds the borrower's "I'm ready now" still counts for; 0 = they have not said so, or it ran out. */
   readySeconds?: number;
   /** Auto-pay closes the loan by itself when the USDC lands; false = the borrower still has to tap Repay. */
   closes?: boolean;
   problem?: OrderProblem | null;
   /** The "say you are ready" message went out on Messenger; false = the team has to tell them. */
   toldReady?: boolean;
};
export type Shot = { name: string; number: string; bank: string; amount: number | null; currency: string; minutesLeft: number | null };

/** Why an order step did not go through, in words for the page. */
const ORDER_WHY: Record<string, string> = {
   no_loan: 'That loan was not found.',
   loan_closed: 'That loan is already paid or closed.',
   order_running: 'An order for this loan is already running. Finish or stop it first.',
   seller_gone: 'That seller is no longer on the list for this amount. Find sellers again.',
   seller_refuses: 'That seller’s terms refuse a payment from another person’s account.',
   binance_down: 'Binance did not answer. Try again in a minute.',
   no_rate: 'No market rate for this currency today. Try again in a few minutes.',
   no_order: 'That order was not found.',
   order_over: 'That order is over. Start a new one.',
   no_yes: 'Tick that the seller said yes first.',
   no_name: 'The seller’s name is missing.',
   no_number: 'The seller’s number is missing or too short.',
   not_allowed: 'That step does not come next for this order.',
   no_problem: 'Say what is wrong first.',
   changed: 'The order changed meanwhile. Look at it again.',
   not_a_picture: 'Use a JPG, PNG or WebP screenshot.',
   too_big: 'That picture is too big. Take a plain screenshot.',
   not_read: 'The screenshot could not be read. Type the name and number by hand.'
};
const orderError = (got: unknown) => new Error(ORDER_WHY[(got as { why?: string })?.why ?? ''] ?? 'That did not work. Try again.');

export const loadOrders = async (): Promise<TeamOrder[]> => {
   const got = await call<{ orders?: TeamOrder[] }>({ payAbroad: 'orders' });
   if (!Array.isArray(got?.orders)) throw new Error('The orders could not be read. Try again.');
   return got.orders;
};

export const startOrder = async (loanId: string, fiat: string, advNo: string): Promise<void> => {
   const got = await call<{ ok: boolean }>({ payAbroad: 'order_start', loanId, fiat, advNo });
   if (got?.ok !== true) throw orderError(got);
};

const asBase64 = (file: File): Promise<string> =>
   new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
      reader.onerror = () => reject(new Error('The picture could not be opened.'));
      reader.readAsDataURL(file);
   });

/** A screenshot of the Binance order, read for the team to check. The picture is not kept. */
export const readOrderShot = async (
   orderId: string,
   file: File
): Promise<{ shot: Shot; fits: 'fits' | 'other_amount' | 'other_currency' | 'not_checked' }> => {
   const got = await call<{ ok: boolean; shot: Shot; fits: 'fits' | 'other_amount' | 'other_currency' | 'not_checked' }>({
      payAbroad: 'order_shot',
      orderId,
      mime: file.type,
      image: await asBase64(file)
   });
   if (got?.ok !== true) throw orderError(got);
   return { shot: got.shot, fits: got.fits };
};

export const openOrder = async (
   orderId: string,
   payTo: { sellerSaidYes: boolean; name: string; number: string; note: string; minutesLeft: number | null }
): Promise<void> => {
   const got = await call<{ ok: boolean }>({ payAbroad: 'order_open', orderId, ...payTo });
   if (got?.ok !== true) throw orderError(got);
};

export const moveOrder = async (
   orderId: string,
   to: 'told_seller' | 'arrived' | 'done' | 'cancelled' | 'problem',
   problem?: OrderProblem
): Promise<void> => {
   const got = await call<{ ok: boolean }>({ payAbroad: 'order_move', orderId, to, ...(problem ? { problem } : {}) });
   if (got?.ok !== true) throw orderError(got);
};

/** "12:40" from seconds; "0:00" when none are left. */
export const clock = (seconds: number): string => {
   const s = Math.max(0, Math.floor(seconds));
   return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
