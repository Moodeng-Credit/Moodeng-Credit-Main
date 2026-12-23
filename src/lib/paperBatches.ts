// A history is often more screenshots than one read can take (10 photos take about 45 s, 20 nearly two minutes). They
// add as many as they like, up to 20, and we split them into sends of 10. The server waits for all of them
// (app_private.history_batch).

/** One send: what one read holds and finishes in time (submit_income_document takes no more). */
export const PAPER_MAX_FILES = 10;
const PAPER_MAX_TOTAL = 60 * 1024 * 1024;
/** All they can add before a check: 2 sends (tried on live 2026-12-23: read side by side in 60 s and 97 s). More after it. */
export const HISTORY_MAX_FILES = 20;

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

const same = (a: File, b: File) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;

/** More files into the tray: one picked twice counts once; `full` = some did not fit (said, never dropped quietly). Pure. */
export function addToTray(had: readonly File[], more: readonly File[], max = HISTORY_MAX_FILES): { files: File[]; full: boolean } {
   const files = [...had];
   for (const file of more) if (!files.some((f) => same(f, file))) files.push(file);
   return { files: files.slice(0, max), full: files.length > max };
}
