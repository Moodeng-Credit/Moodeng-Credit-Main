import type { PaperToDecide } from '@/app/admin/approvals/papersToDecide';
import { splitByAge } from '@/app/admin/freshRequest';

// The three paper lists (Pre-screenings, Income papers, Proof requests) show this week's papers first, then the ones that
// have waited longer for our yes or no, under their own line (PaperCards.tsx). Home and the counts use the same split.

export interface PaperQueue {
   /** Everything to decide, this week's first. */
   ordered: PaperToDecide[];
   recent: PaperToDecide[];
   older: PaperToDecide[];
}
export function paperQueue(queue: readonly PaperToDecide[] | null, now: number = Date.now()): PaperQueue {
   const { recent, older } = splitByAge(queue ?? [], now);
   return { ordered: [...recent, ...older], recent, older };
}

/** Where the older ones start among the shown cards (the one a link opened stays on top), -1 = none. Pure. */
export function firstOlder(shownIds: readonly string[], older: readonly PaperToDecide[], openedId: string | null = null): number {
   const ids = new Set(older.map((paper) => paper.id));
   return shownIds.findIndex((id) => id !== openedId && ids.has(id));
}

/** "4 need a decision, 12 older than a week". Pure. */
export const queueWords = (recent: number, older: number): string =>
   `${recent} ${recent === 1 ? 'needs' : 'need'} a decision${older ? `, ${older} older than a week` : ''}`;
