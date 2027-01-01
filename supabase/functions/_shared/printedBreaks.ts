// A balance that does not follow, as a sign on a proof link: only when the file itself prints it (2026-12-31).
//
// The first version took the form's own check over the rows our reader copied. On 73 real copies it named 14, nearly all of them long histories
// where one digit or row had been copied wrong: our failure, on her link. The rows of a PDF with text are copied by an AI too, so "it is a PDF" is
// no proof either.
//
// So nothing our reader copied counts by itself: balanceOrder.ts holds each place against the text inside the PDF. A photo and a scan have no such
// text, so they never give this sign.
import { type BalanceBreak, type BalanceRow, breaksLine, gcashGapsLine, onGcashList, placesWithText } from './balanceOrder.ts';
import { MAX_SLIPS } from './incomeDocChecks.ts';

/** Starts the words of such a sign; what the first version wrote began in another way (supabase/queries/link_numbers_left_over.sql). */
export const PRINTED_BREAKS = 'The balance printed in the PDF itself does not follow';

/** The breaks of these rows that stand in the text exactly so, and that no row of the file explains. Pure. */
export const printedBreaks = (tx: BalanceRow[], text: string): BalanceBreak[] => {
   const { checked } = text ? placesWithText(tx, text) : { checked: null };
   return checked && checked.length > MAX_SLIPS ? checked.filter((b) => b.text === 'printed') : [];
};
/** The sign in the team's words, or null: more than two such places, the number from which the form calls a PDF red. Pure. */
export const printedBreaksLine = (found: readonly BalanceBreak[]): string | null =>
   found.length > MAX_SLIPS ? `${PRINTED_BREAKS} at ${found.length} places. ${breaksLine(found)}` : null;
/** The signs of one account of a file: in GCash's own PDF what its list leaves out, in neutral words; anywhere else the line above. Pure. */
export const printedSigns = (tx: BalanceRow[], text: string): string[] => {
   const found = printedBreaks(tx, text);
   const gcash = found.length ? onGcashList(placesWithText(tx, text).rows, found, text) : [];
   return [gcash.length > MAX_SLIPS ? gcashGapsLine(gcash) : null, printedBreaksLine(found.filter((b) => !gcash.includes(b)))].filter((l): l is string => l !== null);
};
