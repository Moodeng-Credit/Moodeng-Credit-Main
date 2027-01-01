// The lines of text a PDF prints, and nothing more: no AI, no password, no scan. Small on purpose. incomeDocs.ts has the same
// reading (pdfText), but it is very large, and messenger-stuck-alerts must not carry it (agentSecondLook.ts runs there).
// pdfPlainLines.test.ts holds the two next to each other: change one, change both.
import { getDocumentProxy } from 'npm:unpdf@1.8.1';

type Item = { str?: string; transform?: number[] };
/** Points per letter: how far apart two columns are, in spaces (layoutLines in incomeDocs.ts). */
const PT_PER_CHAR = 4;
/** One page's pieces of text → its lines from top to bottom: pieces on the same height (2 points) are one line. Pure. */
const linesOf = (items: readonly Item[]): string[] => {
   const rows: Array<{ y: number; items: Array<{ str: string; x: number }> }> = [];
   for (const { str, transform } of items) {
      if (!str?.trim() || !Array.isArray(transform)) continue;
      const [x, y] = [transform[4], transform[5]];
      const row = rows.find((r) => Math.abs(r.y - y) <= 2);
      if (row) row.items.push({ str, x });
      else rows.push({ y, items: [{ str, x }] });
   }
   return rows
      .sort((a, b) => b.y - a.y) // the height of a PDF grows upwards
      .map((r) => {
         let line = '';
         for (const it of r.items.sort((a, b) => a.x - b.x)) {
            const gap = Math.round(it.x / PT_PER_CHAR) - line.length;
            line += ' '.repeat(Math.max(line ? 1 : 0, gap)) + it.str;
         }
         return line.trimEnd();
      });
};

/**
 * The lines of every page of a PDF that opens without a password. A scan has none: []. Null = it does not open, can't be
 * read, or has more than `maxPages` pages. Never throws.
 */
export const pdfPlainLines = async (bytes: Uint8Array, opts: { maxPages?: number } = {}): Promise<string[] | null> => {
   let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | null = null;
   try {
      // A copy: pdf.js takes the bytes it is given.
      pdf = await getDocumentProxy(new Uint8Array(bytes));
      if (pdf.numPages > (opts.maxPages ?? Infinity)) return null;
      const lines: string[] = [];
      for (let i = 1; i <= pdf.numPages; i++) lines.push(...linesOf((await (await pdf.getPage(i)).getTextContent()).items as Item[]));
      return lines;
   } catch {
      return null;
   } finally {
      await (pdf as unknown as { destroy?: () => Promise<void> } | null)?.destroy?.().catch(() => undefined);
   }
};
