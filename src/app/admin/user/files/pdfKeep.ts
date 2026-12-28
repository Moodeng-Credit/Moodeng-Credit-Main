import type { PdfPages } from '@/app/admin/user/files/pdfPages';

// The PDFs opened last stay open, so going back to one, or opening it again, shows it at once.

const MOST = 6;
/** By storage path, the longest unused first. */
const kept = new Map<string, Promise<PdfPages>>();

/** The PDF of this path: the one still open, else what `open` gives. One that did not open is not kept. */
export function keptPdf(path: string, open: () => Promise<PdfPages>): Promise<PdfPages> {
   const pdf = kept.get(path) ?? open();
   // Put back at the end: used just now.
   kept.delete(path);
   kept.set(path, pdf);
   pdf.catch(() => {
      if (kept.get(path) === pdf) kept.delete(path);
   });
   for (const [old, dropped] of kept) {
      if (kept.size <= MOST) break;
      kept.delete(old);
      void dropped.then(
         (p) => p.close(),
         () => undefined
      );
   }
   return pdf;
}
