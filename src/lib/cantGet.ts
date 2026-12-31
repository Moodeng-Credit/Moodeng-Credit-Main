// "I can't get this" and the other ways out of a paper (2026-12-31): what is true after the tap. PostHog: 7 people in a week told us they
// cannot get a paper, and for most of them nothing on the screen changed. The server decides everything; here it is only said:
// - goes_out: the row waits for a person, or is not asked any more, so the request can go without it;
// - screenshot: "paid in cash" from somebody who named a bank before: one screenshot of it is still asked for (cash_screenshot_ask);
// - still_needed: the row stays asked. What they wrote is a note our team can read, nothing else happens.
// Never a promise that somebody writes to them: nothing sends that. Pure.
import type { PaperFault } from '@/lib/paperFaults';
import { afterCantGet, asksPayScreenshot, type MyPapers, type Paper, type PaperId, paperOnlySaid } from '@/lib/papersStep';

export type CantEnd = 'goes_out' | 'screenshot' | 'still_needed';

/** Where a row stands after they told us. `park` as in papersCanSend: another waiting paper lets the request go only then. */
export function cantEnd(row: Pick<Paper, 'id' | 'state' | 'cash' | 'none' | 'hint'>, park: boolean): CantEnd {
   if (row.state === 'done' || (row.state === 'waiting_team' && (park || paperOnlySaid(row)))) return 'goes_out';
   return row.id === 'papers_pay_lands' && asksPayScreenshot(row.hint) ? 'screenshot' : 'still_needed';
}
/** The same from a fresh list; null = the list could not be read, so nothing is claimed. No list any more = nothing is asked. */
export const endOf = (papers: MyPapers | null, id: PaperId): CantEnd | null => {
   if (!papers) return null;
   const row = papers.on ? papers.papers.find((p) => p.id === id) : null;
   return row && papers.on ? cantEnd(row, papers.park) : 'goes_out';
};

/** What they told us about a row that waits because of it, or null: something was really sent. `note` = their note on that paper. */
export const toldUs = (row: Pick<Paper, 'state' | 'cash' | 'none'>, note: string): 'cash' | 'none' | 'cant' | null =>
   row.state !== 'waiting_team'
      ? null
      : row.cash === 'said'
        ? 'cash'
        : row.none === 'said'
          ? 'none'
          : afterCantGet(note) !== null
            ? 'cant'
            : null;

/** The mistake that opens the guide to a paper from its start: a history at its days, any other paper at where to find it. */
export const cantFault = (id: PaperId): Pick<PaperFault, 'code' | 'variant'> => ({
   code: id === 'papers_history' || id === 'papers_pay_lands' ? 'old_history' : 'wrong_paper',
   variant: 'plain'
});
