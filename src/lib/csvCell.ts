// Text people typed must not become a spreadsheet formula. A leading apostrophe makes it plain text.
const STARTS_LIKE_FORMULA = /^\s*[=+\-@＝＋－＠]/;
// Cannot do anything as a formula, so they stay as written: numbers and percents (-12.50, -3.0%),
// phone numbers (+639170000000), handles (@name), and a lone sign.
const HARMLESS = /^(?:[+-]?\d[\d,. ]*%?|@[A-Za-z0-9_.]+|[=+\-@])$/;

/** One cell of a CSV file the team opens in a spreadsheet. */
export const csvCell = (value: unknown): string => {
   if (value === null || value === undefined) return '';
   const raw = String(value);
   const text = typeof value !== 'number' && STARTS_LIKE_FORMULA.test(raw) && !HARMLESS.test(raw) ? `'${raw}` : raw;
   return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
