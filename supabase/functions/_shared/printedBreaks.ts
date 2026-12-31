// A balance that does not follow, as a sign on a proof link: only when the file itself prints it (2026-12-31).
//
// The first version took the form's own check over the rows our reader copied. On 73 real copies it named 14, nearly all of them long histories
// where one digit or row had been copied wrong: our failure, on her link. The rows of a PDF with text are copied by an AI too, so "it is a PDF" is
// no proof either.
//
// So nothing our reader copied counts by itself. A break is held against the text inside the PDF (no AI in between): both rows, each its amount and
// its balance, must stand there one right after the other, with no other amount of money between. Then no row was skipped and no digit misread:
// the paper itself does not add up. A photo and a scan have no such text, so they never give this sign.
import { BALANCE_SLACK, type ExtractedTransaction, balanceBreakRefs, MAX_SLIPS } from './incomeDocChecks.ts';

/** Starts the words of such a sign; what the first version wrote began in another way (supabase/queries/link_numbers_left_over.sql). */
export const PRINTED_BREAKS = 'The balance printed in the PDF itself does not follow';

/** Every amount of money in the text, in its order: "1,234.50", "76.00". A reference number has no cents. Pure. */
export const moneyIn = (text: string): string[] => (text.match(/(?<![\d.,])(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}(?![\d.,]*\d)/g) ?? []).map((m) => m.replace(/,/g, ''));
const cents = (n: number) => Math.abs(n).toFixed(2);

export type PrintedBreak = { before: number; amount: number; after: number };
/** The breaks of these rows (oldest or newest first) that stand in the text exactly so. Pure. */
export const printedBreaks = (tx: ExtractedTransaction[], text: string): PrintedBreak[] => {
   const breaks = balanceBreakRefs(tx);
   if (breaks.length <= MAX_SLIPS) return [];
   const printed = moneyIn(text);
   const fours = new Set(printed.map((_m, i) => printed.slice(i, i + 4).join('|')));
   type Row = { amount: number; balance: number };
   const stands = (a: Row, b: Row) => fours.has([a.amount, a.balance, b.amount, b.balance].map(cents).join('|'));
   return breaks.flatMap((ref) => {
      const i = Number(ref.slice(1)) - 1;
      const [prev, row] = [tx[i - 1], tx[i]] as Row[];
      if (prev?.balance == null || row?.balance == null) return [];
      // Either row's amount, in or out, makes the step from one balance to the other: it follows, and only our plus or minus was wrong.
      const step = Math.abs(row.balance - prev.balance);
      if ([prev, row].some((r) => Math.abs(step - Math.abs(r.amount)) <= BALANCE_SLACK)) return [];
      // Printed in the order of our rows, or the other way round.
      const [first, second] = stands(prev, row) ? [prev, row] : stands(row, prev) ? [row, prev] : [];
      return first && second ? [{ before: first.balance, amount: second.amount, after: second.balance }] : [];
   });
};
const php = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** The sign in the team's words, or null: more than two such places, the number from which the form calls a PDF red. Pure. */
export const printedBreaksLine = (found: readonly PrintedBreak[]): string | null =>
   found.length > MAX_SLIPS
      ? `${PRINTED_BREAKS} at ${found.length} places: ${found
           .slice(0, 3)
           .map((b) => `${php(b.before)}, then ${b.amount < 0 ? '−' : '+'}${php(Math.abs(b.amount))}, then ${php(b.after)}`)
           .join('; ')}${found.length > 3 ? '; …' : ''}.`
      : null;
