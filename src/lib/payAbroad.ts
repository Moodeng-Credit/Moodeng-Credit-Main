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
};

export type Sellers = { fiat: string; side: Side; usdt: number; bankRate: number; choices: Choice[]; listed: number };

/** Why no sellers came back, in words for the page. */
const WHY: Record<string, string> = {
   bad_currency: 'Type the currency as three letters, like MOP or HKD.',
   bad_amount: 'Type an amount between $1 and $2,000.',
   no_rate: 'No bank rate for this currency today, so the cost can’t be worked out. Try again in a few minutes.',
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
   `${signOf(fiat)} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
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
 * itself, after the seller has said yes to a payment from the borrower's account.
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
           'Moodeng itself takes no fee.'
        ]
      : [];
   return [
      `Hi${first ? ` ${first}` : ''}! Your payment is ready to go.`,
      `Please get ${localMoney(choice.local, fiat)} ready in ${app}.`,
      `In my next message I send you the name and number to send it to. From then you have ${choice.payMinutes ?? 15} minutes.`,
      'After sending, please send me a screenshot of the receipt. Leave the note of the payment empty.',
      ...costs
   ].join('\n');
};
