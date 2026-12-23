// The pay questions in the money of the country they are in (George, 2026-12-23: "if the ip check says japan, then yes, can
// we make it dynamic like that"). A borrower in Japan was asked for his pay next to a peso sign and typed 40,000.
//
// The server says which currency to offer, from the country of their sign-ins (app_private.pay_currency_here, migration
// 20261224000000_pay_currency_by_country.sql); in the Philippines it offers none and nothing changes. "Paid in pesos
// instead?" is always there: an IP can be wrong. What is saved: the amount in PESOS, as every rule reads it, plus what they
// typed and in which currency (`typed`, `currency`), for the team.
import { MAX_PESOS } from '@/lib/pesos';

import { currencyOf, PER_USD, toPhp } from '../../supabase/functions/_shared/foreignPay';

/** The sign in the box, and the word people use for it. The same words in English and Filipino. */
const MONEY: Record<string, { sign: string; name: string }> = {
   USD: { sign: 'US$', name: 'US dollars' },
   JPY: { sign: '¥', name: 'yen' },
   KRW: { sign: '₩', name: 'won' },
   TWD: { sign: 'NT$', name: 'Taiwan dollars' },
   HKD: { sign: 'HK$', name: 'Hong Kong dollars' },
   MOP: { sign: 'MOP$', name: 'patacas' },
   CNY: { sign: 'CN¥', name: 'yuan' },
   SGD: { sign: 'S$', name: 'Singapore dollars' },
   MYR: { sign: 'RM', name: 'ringgit' },
   THB: { sign: '฿', name: 'baht' },
   SAR: { sign: 'SAR', name: 'riyals' },
   QAR: { sign: 'QAR', name: 'riyals' },
   AED: { sign: 'AED', name: 'dirhams' },
   KWD: { sign: 'KWD', name: 'dinars' },
   BHD: { sign: 'BHD', name: 'dinars' },
   OMR: { sign: 'OMR', name: 'rials' },
   EUR: { sign: '€', name: 'euros' },
   GBP: { sign: '£', name: 'pounds' },
   CAD: { sign: 'CA$', name: 'Canadian dollars' },
   AUD: { sign: 'A$', name: 'Australian dollars' },
   NZD: { sign: 'NZ$', name: 'New Zealand dollars' },
   ILS: { sign: '₪', name: 'shekels' }
};

/** A currency we can ask in and turn into pesos; null for pesos, and for one we don't know. Pure. */
export const otherCurrency = (v: unknown): string | null => {
   if (typeof v !== 'string') return null;
   const code = currencyOf(v);
   return code !== 'PHP' && MONEY[code] && PER_USD[code] ? code : null;
};
/** null = pesos. Pure. */
export const signOf = (currency: string | null): string => (currency ? (MONEY[currency]?.sign ?? currency) : '₱');
export const nameOf = (currency: string | null): string => (currency ? (MONEY[currency]?.name ?? currency) : 'pesos');

/** "¥200,000", "₱18,000", "SAR 3,000": as the borrower reads it. Pure. */
export const signedMoney = (n: number, currency: string | null): string => {
   const sign = signOf(currency);
   return `${sign}${/[A-Z]$/.test(sign) ? ' ' : ''}${n.toLocaleString('en-US')}`;
};

/** What they typed, in whole pesos: never 0 for an amount above 0. The same sum as save_pay_route on the server. Pure. */
export const inPesos = (typed: number, currency: string | null): number =>
   !currency || typed <= 0 ? typed : Math.max(1, Math.round(toPhp(typed, currency) ?? 0));

/** The box takes 7 digits. */
const MAX_TYPED = 9_999_999;
/** The most they can type: as much as the peso box takes. Pure. */
export const maxTyped = (currency: string | null): number =>
   currency ? Math.min(MAX_TYPED, Math.floor(MAX_PESOS / (toPhp(1, currency) ?? 1))) : MAX_PESOS;

/** The two extra keys of a saved answer make sense together: none, or a currency we know with a whole amount. Pure. */
export const typedOk = (currency: unknown, typed: unknown): boolean =>
   currency == null
      ? typed == null
      : otherCurrency(currency) != null && Number.isInteger(typed) && (typed as number) >= 1 && (typed as number) <= MAX_TYPED;
