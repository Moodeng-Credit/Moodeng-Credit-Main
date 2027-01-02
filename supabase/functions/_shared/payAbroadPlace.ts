// "Pay with the money you have here", for every borrower (the owner, 2027-01-02, after the first real payment: "add this
// for all users, but make sure it is understandable what their currency will be, and that hours matter, I think most only
// work during the daytime in their local time").
//
// A borrower must be able to read on the card WHICH MONEY they pay in, by its full name ("Philippine pesos (₱)"), not a
// three-letter code.
//
// There are no opening hours any more (the owner, 2027-01-02, evening: "just keep it on all the time, but people should be
// aware, unless i am available you can't do it, so contact me on messenger"). It was 9 to 9 in the local time. Now nothing
// is ever shut, and the card and the chat say: message us first, and wait until one of us answers.
//
// Pure. Keyed by the currency, so the order (which knows its currency, not a country) can ask too.

type Place = { money: string; sign: string };

const PLACES: Record<string, Place> = {
   PHP: { money: 'Philippine pesos', sign: '₱' },
   MOP: { money: 'Macau patacas', sign: 'MOP$' },
   HKD: { money: 'Hong Kong dollars', sign: 'HK$' },
   TWD: { money: 'Taiwan dollars', sign: 'NT$' },
   JPY: { money: 'Japanese yen', sign: '¥' },
   KRW: { money: 'Korean won', sign: '₩' },
   CNY: { money: 'Chinese yuan', sign: 'CN¥' },
   SGD: { money: 'Singapore dollars', sign: 'S$' },
   MYR: { money: 'Malaysian ringgit', sign: 'RM' },
   THB: { money: 'Thai baht', sign: '฿' },
   SAR: { money: 'Saudi riyals', sign: 'SAR' },
   AED: { money: 'UAE dirhams', sign: 'AED' },
   QAR: { money: 'Qatari riyals', sign: 'QAR' },
   KWD: { money: 'Kuwaiti dinars', sign: 'KWD' },
   BHD: { money: 'Bahraini dinars', sign: 'BHD' },
   OMR: { money: 'Omani rials', sign: 'OMR' },
   ILS: { money: 'Israeli shekels', sign: '₪' },
   GBP: { money: 'British pounds', sign: '£' },
   NZD: { money: 'New Zealand dollars', sign: 'NZ$' },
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
