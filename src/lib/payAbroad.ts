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
           ...(cost.sendFeeUsd > 0 ? [`- Binance's sending fee: ${usd(cost.sendFeeUsd)}`] : []),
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
   /** The payment app the borrower asked for; null = nobody said which. */
   app?: string | null;
   /** This seller's account is on file: after Buy in Binance the card opens by itself, no screenshot. */
   onFile?: boolean;
   /** The card was opened by itself with the account on file. */
   from_file?: boolean | null;
   /** The float's refill for this order. null = none (no second key, or not arrived yet). */
   refill?: RefillLine | null;
   /** The order on Binance that is this one, and its state there, once Binance's own history showed it. */
   binance_order_no?: string | null;
   binance_status?: string | null;
   /** The float pays by itself when the USDT is marked arrived; false = the team sends the USDC from Binance by hand. */
   float?: boolean;
   /** The borrower's USDC out of the float: how it stands. null = none. */
   payout?: {
      /** direct = Binance pays them straight (see `refill`); the float is not involved. */
      state: 'pending' | 'claimed' | 'sent' | 'by_hand' | 'direct';
      amount: number;
      txHash: string | null;
      why: string | null;
      needsPerson: boolean;
   } | null;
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

/** Is the owner's read-only Binance key set, and did the last read work? With it two steps run by themselves. */
export type BinanceLink = {
   linked: boolean;
   ok: boolean | null;
   at: string | null;
   why: string | null;
   /** The second key (swap + withdraw): is it set, and the address of our server the owner has to give Binance for it. */
   move?: { linked: boolean; address: string | null };
};

/** The float's refill for one order: the swap in Binance and the withdrawal to the float wallet. */
export type RefillLine = {
   state: 'new' | 'quoted' | 'converting' | 'converted' | 'withdrawing' | 'bridging' | 'withdrawn' | 'by_hand';
   usdc: number | null;
   why: string | null;
   needsPerson: boolean;
   tx: string | null;
   /** Binance pays the borrower straight; false or missing = this puts the float's money back. */
   direct?: boolean;
   /** bsc = it leaves Binance on BNB Chain and a bridge delivers it on Base. */
   via?: 'base' | 'bsc' | null;
};

/** One line for the team: how the refill of this order stands. Pure. */
export const refillWords = (r: RefillLine): { tone: 'good' | 'warn' | 'bad' | 'plain'; text: string } => {
   if (r.direct) {
      // Straight from Binance to the borrower: until "withdrawn" they are NOT paid, and every line says so.
      if (r.needsPerson)
         return {
            tone: 'bad',
            text: 'The payment from Binance stopped for a person. They are NOT paid yet: finish it in Binance by hand.'
         };
      if (r.state === 'withdrawn')
         return { tone: 'good', text: `Paid: ${r.usdc === null ? 'the' : usd(r.usdc)} USDC went from Binance straight to their wallet.` };
      if (r.state === 'by_hand') return { tone: 'plain', text: 'Paid by hand.' };
      if (r.state === 'bridging')
         return { tone: 'plain', text: 'It left Binance on BNB Chain and is being moved to their wallet on Base. About a minute.' };
      if (r.state === 'withdrawing')
         return {
            tone: 'plain',
            text:
               r.via === 'bsc'
                  ? 'Binance is sending it on BNB Chain. This takes a few minutes.'
                  : 'Binance is sending the USDC to their wallet. This takes a few minutes.'
         };
      if (r.state === 'converted')
         return {
            tone: r.why ? 'warn' : 'plain',
            text:
               r.why === 'travel_rule'
                  ? 'Swapped to USDC in Binance. Binance asks its travel-rule questions for this account: send it to their wallet by hand. They are not paid yet.'
                  : r.why
                    ? 'Swapped to USDC in Binance, but not sent yet. It is tried again every 5 minutes. They are not paid yet.'
                    : 'Swapped to USDC in Binance. Sending it to their wallet is next.'
         };
      return {
         tone: r.why ? 'warn' : 'plain',
         text: r.why
            ? 'The swap to USDC in Binance is waiting. It is tried again every 5 minutes. They are not paid yet.'
            : 'Paying from Binance: swapping the USDT to USDC.'
      };
   }
   if (r.needsPerson) return { tone: 'bad', text: 'The refill of the float stopped for a person. Finish it in Binance by hand.' };
   if (r.state === 'withdrawn')
      return { tone: 'good', text: `The float is refilled: ${r.usdc === null ? 'the' : usd(r.usdc)} USDC came back from Binance.` };
   if (r.state === 'by_hand') return { tone: 'plain', text: 'The float was refilled by hand.' };
   if (r.state === 'bridging')
      return { tone: 'plain', text: 'Refilling the float: it left Binance on BNB Chain and is being moved to Base.' };
   if (r.state === 'withdrawing') return { tone: 'plain', text: 'Refilling the float: the USDC is on its way from Binance.' };
   if (r.state === 'converted')
      return {
         tone: r.why ? 'warn' : 'plain',
         text:
            r.why === 'travel_rule'
               ? 'Swapped to USDC in Binance. Binance asks its travel-rule questions for this account: withdraw it to the float by hand.'
               : 'Swapped to USDC in Binance. The withdrawal to the float is next.'
      };
   return {
      tone: r.why ? 'warn' : 'plain',
      text: r.why
         ? 'The swap to USDC in Binance is waiting. It is tried again every 5 minutes.'
         : 'Refilling the float: swapping the USDT to USDC in Binance.'
   };
};

/** The orders, and how the link to Binance stands. */
export const loadTeam = async (): Promise<{ orders: TeamOrder[]; binance: BinanceLink | null }> => {
   const got = await call<{ orders?: TeamOrder[]; binance?: BinanceLink }>({ payAbroad: 'orders' });
   if (!Array.isArray(got?.orders)) throw new Error('The orders could not be read. Try again.');
   return { orders: got.orders, binance: got.binance ?? null };
};

export const loadOrders = async (): Promise<TeamOrder[]> => (await loadTeam()).orders;

/** The float: the wallet borrowers are paid from by itself, what it can pay now, and who may set it up. */
export type Float = {
   on: boolean;
   wallet: string | null;
   /** The spender in settings, and the server wallet as it is. They must be the same before anything is approved. */
   spender: string | null;
   serverWallet: string | null;
   max: number;
   daily_cap: number;
   used_today: number;
   approvedUsd: number | null;
   inWalletUsd: number | null;
   gasEth: number | null;
   owner: boolean;
};

const isWallet = (a?: string | null) => /^0x[0-9a-fA-F]{40}$/.test(a ?? '');
export const LOW_FLOAT_USD = 60;

/** What the float can pay right now: the smaller of what is approved and what is in the wallet. null = not known. */
export const canPayNow = (f: Pick<Float, 'approvedUsd' | 'inWalletUsd'>): number | null =>
   f.approvedUsd === null || f.inWalletUsd === null ? null : Math.min(f.approvedUsd, f.inWalletUsd);

/** The one line that says how the float stands. Pure, so the test can read every case. */
export const floatLine = (f: Float): { tone: 'good' | 'warn' | 'bad' | 'plain'; text: string } => {
   if (!f.on) return { tone: 'warn', text: 'Switched off. The team pays from Binance by hand.' };
   if (!isWallet(f.wallet)) return { tone: 'plain', text: 'Not set up yet. Until then the team pays from Binance by hand.' };
   if (!isWallet(f.serverWallet) || (f.spender ?? '').toLowerCase() !== (f.serverWallet ?? '').toLowerCase())
      return { tone: 'bad', text: 'The server wallet is not the approved spender in settings. Nothing is paid until that is fixed.' };
   const can = canPayNow(f);
   if (can === null) return { tone: 'warn', text: 'Base could not be read just now. Try again in a minute.' };
   if (can <= 0)
      return {
         tone: 'bad',
         text: f.approvedUsd === 0 ? 'Nothing is approved. Approve an amount below.' : 'The float wallet is empty. Put USDC in it.'
      };
   if (can < LOW_FLOAT_USD) return { tone: 'warn', text: `Low: it can pay ${usd(can)} now.` };
   return { tone: 'good', text: `Ready: it can pay ${usd(can)} now.` };
};

export const loadFloat = async (): Promise<Float> => {
   const got = await call<{ float?: Float }>({ payAbroad: 'float' });
   if (!got?.float) throw new Error('The float could not be read. Try again.');
   return got.float;
};

/** Why a payout is waiting, in the team's words (the same words as the team post). */
export const floatWhy = (why: string | null | undefined): string => {
   const known: Record<string, string> = {
      allowance_low: 'the amount you approved has run out',
      balance_low: 'the float wallet has too little USDC',
      daily_cap: 'the cap for 24 hours was reached',
      over_max: 'it is above the max for one payout',
      no_reserve: 'no float wallet is set',
      off: 'the float is switched off',
      spender_mismatch: 'the server wallet is not the approved spender in settings',
      bad_destination: 'the loan has no usable wallet',
      busy: 'the server wallet was busy'
   };
   return known[why ?? ''] ?? (why || 'it is on its way');
};

/** "Try again now" for a payout that waits. Says in words how it ended. */
export const floatSendNow = async (orderId: string): Promise<string> => {
   const got = await call<{ ok?: boolean; status?: string; why?: string }>({ payAbroad: 'float_send', orderId });
   if (got?.ok) return 'Sent.';
   if (got?.status === 'in_flight') return 'It is on its way. Nothing is sent twice.';
   if (got?.status === 'needs_person') return 'This one needs a person: look at the float wallet on Basescan.';
   if (got?.status === 'by_hand') return `The float cannot pay this one: ${floatWhy(got.why)}. Pay from Binance, as before.`;
   return `Not sent: ${floatWhy(got?.why)}.`;
};

/**
 * Owner only (the database checks): "I paid it by hand". Closes an order's payout so the float never pays it after that.
 * With a transaction hash when the USDC did go out in one.
 */
export const closePayoutByHand = async (orderId: string, note: string, txHash: string): Promise<void> => {
   const { data, error } = await getSupabaseBrowserClient().rpc(
      'pay_abroad_payout_by_hand' as never,
      { p_order: orderId, p_note: note, p_tx_hash: txHash || null } as never
   );
   if (error) throw new Error(/owner/i.test(error.message) ? 'Only the owner can close a payout by hand.' : error.message);
   const why = (data as { error?: string } | null)?.error;
   if (why === 'note_required') throw new Error('Write a few words about what happened.');
   if (why === 'bad_hash') throw new Error('That is not a transaction hash.');
   if (why === 'settled') throw new Error('This payout is closed already.');
   if (why) throw new Error('That did not work. Try again.');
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

/** "I'm at Binance now": the borrower is asked to open the app and tap ready. False = the message did not go out. */
export const callBorrower = async (orderId: string): Promise<boolean> => {
   const got = await call<{ ok: boolean; told?: boolean }>({ payAbroad: 'order_call', orderId });
   if (got?.ok !== true) throw orderError(got);
   return got.told === true;
};

/** "12:40" from seconds; "0:00" when none are left. */
export const clock = (seconds: number): string => {
   const s = Math.max(0, Math.floor(seconds));
   return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
