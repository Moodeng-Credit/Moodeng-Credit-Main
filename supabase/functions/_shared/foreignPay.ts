// Pay in another currency (George, 2026-12-23): a borrower in Japan sent a payslip in yen. Yen was not in the rate table, so
// his pay counted for nothing, and the team read it as pesos. The rates, the words and the money text live here once.
// Light and pure: the admin page and the edge functions both read this file.
//
// THE SAME RATES ARE IN SQL: app_private.php_per_unit (20261223233000_foreign_pay.sql), which the limit uses. Change both;
// src/test/foreignPayRates.test.ts fails when they differ.

/**
 * Units for one US dollar. Rough, for comparing sizes only. The Gulf currencies and the Hong Kong dollar are pegged; for the
 * others the number is a little high, so pay is counted a little low, never too high. A currency that is not here is "not
 * compared": never read as pesos.
 */
export const PER_USD: Record<string, number> = {
   USD: 1, PHP: 57, IDR: 16300, THB: 33, QAR: 3.64, SAR: 3.75, AED: 3.67, OMR: 0.385, BHD: 0.376, KWD: 0.307, HKD: 7.8,
   JPY: 165, KRW: 1400, TWD: 34, SGD: 1.35, MYR: 4.4, MOP: 8.1, CNY: 7, EUR: 0.96, GBP: 0.81, CAD: 1.48, AUD: 1.6, NZD: 1.95, ILS: 3.6
};

/** The currency's code; nothing printed = pesos. Pure. */
export const currencyOf = (currency: unknown): string => (typeof currency === 'string' && currency.trim() ? currency.trim().toUpperCase() : 'PHP');

/** An amount in pesos, or null when we have no rate for its currency. Pure. */
export const toPhp = (amount: number, currency: unknown): number | null => {
   const rate = PER_USD[currencyOf(currency)];
   return rate ? (amount / rate) * PER_USD.PHP : null;
};

/** "₱18,000", or "JPY 200,000" for any other currency. Pure. */
export const moneyText = (amount: number, currency: unknown): string => {
   const code = currencyOf(currency);
   return `${code === 'PHP' ? '₱' : `${code} `}${Math.round(amount).toLocaleString('en-US')}`;
};

/** The same, with about how much that is in pesos: "JPY 200,000 (about ₱69,091)". Pure. */
export const moneyWithPhp = (amount: number, currency: unknown): string => {
   const php = currencyOf(currency) === 'PHP' ? null : toPhp(amount, currency);
   return `${moneyText(amount, currency)}${php == null ? '' : ` (about ${moneyText(php, 'PHP')})`}`;
};

/**
 * An amount they typed, for the team: "₱18,000", or "JPY 200,000 (about ₱69,091)" when they typed it in another currency.
 * `amount` is always the pesos we saved; `typed` + `currency` are their own words (save_pay_route, save_pay_answers).
 * `times` = paydays added up. Pure.
 */
export const typedMoney = (r: { amount: number; typed?: unknown; currency?: unknown }, times = 1): string => {
   const pesos = moneyText(r.amount * times, 'PHP');
   const own = typeof r.typed === 'number' && r.typed > 0 && currencyOf(r.currency) !== 'PHP';
   return own ? `${moneyText((r.typed as number) * times, r.currency)} (about ${pesos})` : pesos;
};

/**
 * "Salary" as Japanese banks print it. Apart from the English words: \b never matches next to kanji or kana.
 * 給与 / 給料 = salary; the kana is the same word on older printouts (キユウヨ, half-width too).
 */
const JAPANESE_PAY = /給与|給料|キ[ユュ]ウヨ|ｷ[ﾕｭ]ｳﾖ/;
export const isJapanesePay = (text: string): boolean => JAPANESE_PAY.test(text);
