// "Pay with the money you have here", for every borrower (the owner, 2027-01-02, after the first real payment: "add this
// for all users, but make sure it is understandable what their currency will be, and that hours matter, I think most only
// work during the daytime in their local time").
//
// Two things a borrower must be able to read on the card before they tap anything:
//   - WHICH MONEY they pay in, by its full name ("Philippine pesos (₱)"), not a three-letter code;
//   - WHEN it works. The money changers are people, and so is the team member who buys: both are there in the daytime. So
//     the card says the hours in the time of the place that money is used in, and outside them nothing can be started:
//     a tap at night would only leave the borrower waiting on a screen.
//
// Pure. One place for both facts, keyed by the currency, so the order (which knows its currency, not a country) can ask too.

/** The hours this way works, in the local time of the currency's place: from 9 in the morning to 9 at night. */
export const OPEN_FROM = 9;
export const OPEN_TO = 21;

type Place = { money: string; sign: string; time?: string; tz?: string };

// `time` is the word before "time" ("Philippine time"). A currency used across several time zones has no hours here: the
// card then says nothing about hours and is never shut, which is better than hours that are wrong for half its people.
const PLACES: Record<string, Place> = {
   PHP: { money: 'Philippine pesos', sign: '₱', time: 'Philippine', tz: 'Asia/Manila' },
   MOP: { money: 'Macau patacas', sign: 'MOP$', time: 'Macau', tz: 'Asia/Macau' },
   HKD: { money: 'Hong Kong dollars', sign: 'HK$', time: 'Hong Kong', tz: 'Asia/Hong_Kong' },
   TWD: { money: 'Taiwan dollars', sign: 'NT$', time: 'Taiwan', tz: 'Asia/Taipei' },
   JPY: { money: 'Japanese yen', sign: '¥', time: 'Japan', tz: 'Asia/Tokyo' },
   KRW: { money: 'Korean won', sign: '₩', time: 'Korea', tz: 'Asia/Seoul' },
   CNY: { money: 'Chinese yuan', sign: 'CN¥', time: 'China', tz: 'Asia/Shanghai' },
   SGD: { money: 'Singapore dollars', sign: 'S$', time: 'Singapore', tz: 'Asia/Singapore' },
   MYR: { money: 'Malaysian ringgit', sign: 'RM', time: 'Malaysia', tz: 'Asia/Kuala_Lumpur' },
   THB: { money: 'Thai baht', sign: '฿', time: 'Thailand', tz: 'Asia/Bangkok' },
   SAR: { money: 'Saudi riyals', sign: 'SAR', time: 'Saudi', tz: 'Asia/Riyadh' },
   AED: { money: 'UAE dirhams', sign: 'AED', time: 'UAE', tz: 'Asia/Dubai' },
   QAR: { money: 'Qatari riyals', sign: 'QAR', time: 'Qatar', tz: 'Asia/Qatar' },
   KWD: { money: 'Kuwaiti dinars', sign: 'KWD', time: 'Kuwait', tz: 'Asia/Kuwait' },
   BHD: { money: 'Bahraini dinars', sign: 'BHD', time: 'Bahrain', tz: 'Asia/Bahrain' },
   OMR: { money: 'Omani rials', sign: 'OMR', time: 'Oman', tz: 'Asia/Muscat' },
   ILS: { money: 'Israeli shekels', sign: '₪', time: 'Israel', tz: 'Asia/Jerusalem' },
   GBP: { money: 'British pounds', sign: '£', time: 'UK', tz: 'Europe/London' },
   NZD: { money: 'New Zealand dollars', sign: 'NZ$', time: 'New Zealand', tz: 'Pacific/Auckland' },
   // Several time zones: named, no hours.
   USD: { money: 'US dollars', sign: 'US$' },
   CAD: { money: 'Canadian dollars', sign: 'CA$' },
   AUD: { money: 'Australian dollars', sign: 'A$' },
   EUR: { money: 'euros', sign: '€' }
};

/** "Philippine pesos (₱)": the money by the name people call it, with its sign. An unknown code stays the code. Pure. */
export const moneyName = (fiat: string): string => {
   const p = PLACES[String(fiat).toUpperCase()];
   return p ? `${p.money} (${p.sign})` : String(fiat).toUpperCase();
};

/** What the card says about hours. `time` = the word before "time". */
export type Hours = { open: boolean; from: number; to: number; time: string };

const hourIn = (tz: string, now: number): number | null => {
   try {
      const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date(now)));
      return Number.isInteger(h) && h >= 0 && h <= 23 ? h : null;
   } catch {
      return null;
   }
};

/**
 * Is it daytime where this money is used? null = no hours are kept for this currency (several time zones, or one we have
 * no place for): then nothing is said and nothing is shut. Pure.
 */
export const hoursFor = (fiat: string, now: number): Hours | null => {
   const p = PLACES[String(fiat).toUpperCase()];
   if (!p?.tz || !p.time) return null;
   const hour = hourIn(p.tz, now);
   if (hour === null) return null;
   return { open: hour >= OPEN_FROM && hour < OPEN_TO, from: OPEN_FROM, to: OPEN_TO, time: p.time };
};

/** May something be started now? Unknown hours never shut anybody out. Pure. */
export const openNow = (fiat: string, now: number): boolean => hoursFor(fiat, now)?.open !== false;
