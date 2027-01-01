// A history is often more screenshots than one read can take (10 photos take about 45 s, 20 nearly two minutes). They
// add as many as they like, up to 100, and we split them into sends of 10. The server waits for all of them
// (app_private.history_batch), and counts them as one send of the day.

/** One send: what one read holds and finishes in time (submit_income_document takes no more). */
export const PAPER_MAX_FILES = 10;
const PAPER_MAX_TOTAL = 60 * 1024 * 1024;
/** All they can add in one go. It was 20 until 2026-12-31: somebody picked 41 and the form kept none. */
export const HISTORY_MAX_FILES = 100;

/** The files as sends, in the order they were picked. Pure. */
export function paperBatches<T extends { size: number }>(files: readonly T[]): T[][] {
   const out: T[][] = [];
   let total = 0;
   for (const file of files) {
      const last = out.at(-1);
      if (last && last.length < PAPER_MAX_FILES && total + file.size <= PAPER_MAX_TOTAL) {
         last.push(file);
         total += file.size;
      } else {
         out.push([file]);
         total = file.size;
      }
   }
   return out;
}
