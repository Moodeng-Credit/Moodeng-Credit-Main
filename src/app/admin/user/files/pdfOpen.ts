import { freshLink, listLink } from '@/app/admin/user/files/filesApi';
import type { SentFile } from '@/app/admin/user/files/filesModel';
import { keptPdf } from '@/app/admin/user/files/pdfKeep';
import { openPdf, type PdfPages } from '@/app/admin/user/files/pdfPages';

// Opens one of their PDFs, the same way for the panel under a row (PaperInline.tsx) and the big view (FileViewer.tsx), so
// both share the PDFs kept open.

const download = async (link: string | undefined | Promise<string | undefined>): Promise<ArrayBuffer> => {
   const url = await link;
   if (!url) throw new Error('no link');
   const r = await fetch(url);
   if (!r.ok) throw new Error(String(r.status));
   return r.arrayBuffer();
};

/** The PDF, kept open for the next time. `ready` is the link made with the list; when those links are still on their way it
 *  waits for them. The link may have run out, or be the locked file from before a password came in, so when it does not work
 *  a new link is tried. */
export const pdfOf = (file: SentFile, ready: string | undefined): Promise<PdfPages> =>
   keptPdf(file.path, async () => {
      // A chat file has only its own link: nothing newer to try.
      if (!file.url) {
         try {
            return await openPdf(download(ready ?? listLink(file)));
         } catch {
            // The new link below.
         }
      }
      return openPdf(download(freshLink(file)));
   });
