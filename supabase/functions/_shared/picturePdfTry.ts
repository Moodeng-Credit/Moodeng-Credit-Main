// What our checks say about the wrapper of saved PDFs, with the rule for screenshots in a PDF (picturePdf.ts) and without it, on the real
// server. Opened by kyc-cross-check {"picture_pdf_try": ["income-docs/<path>"]}. Reads only: saves, sends and decides nothing. The AI is not asked.
import { type PdfInfo, runChecks } from './incomeDocChecks.ts';
import { computeMetrics, normalizeExtracted, notePicturePdfs, pdfText, readPdfInfo } from './incomeDocs.ts';
import { pageFacts, PICTURE_PDF_MAX, picturePdfPages } from './picturePdf.ts';

const BUCKETS = ['income-docs', 'pre-screenings', 'proof-requests'];
/** An edge worker has 2 s of processor time for everything. */
const MAX_FILES = 6;
const WRAPPER = new Set(['made_in_editor', 'edited_after_creation']);

type Storage = {
   storage: { from: (bucket: string) => { download: (path: string) => PromiseLike<{ data: Blob | null; error: { message: string } | null }> } };
};
export type PdfTry = { file: string; error?: string; pages?: number; locked?: boolean; pictures?: number; photos?: number; made_with?: string | null; before?: string[]; after?: string[]; on_pages?: string[]; ms?: number };

const wrapperFlags = (pdf: PdfInfo): string[] => {
   const doc = normalizeExtracted({ readable: true, doc_type: 'bank_statement', transactions: [] });
   return runChecks(doc, computeMetrics(doc), { pdfs: [pdf], duplicateOf: [], kycName: null, statedMonthlyIncome: null, loan: null })
      .filter((f) => WRAPPER.has(f.code) && f.severity !== 'info')
      .map((f) => f.code);
};

const tryOne = async (svc: Storage, file: string): Promise<PdfTry> => {
   const slash = file.indexOf('/');
   const bucket = file.slice(0, Math.max(0, slash));
   if (!BUCKETS.includes(bucket)) return { file, error: 'bucket' };
   try {
      const { data, error } = await svc.storage.from(bucket).download(file.slice(slash + 1));
      if (error || !data) return { file, error: error?.message || 'not found' };
      const bytes = new Uint8Array(await data.arrayBuffer());
      const start = performance.now();
      const pdf = readPdfInfo(bytes);
      await notePicturePdfs([{ mime: 'application/pdf', bytes }]);
      const pictures = picturePdfPages(bytes);
      const pages = pictures || (await pdfText(new Uint8Array(bytes)).then((p) => p.length, () => 0));
      const found = pageFacts(bytes);
      return {
         file,
         pages,
         ...(pdf.encrypted ? { locked: true } : {}),
         pictures,
         photos: found.length,
         made_with: [pdf.producer, pdf.creator].filter(Boolean).join(' / ').slice(0, 80) || null,
         // Refused before 2026-12-31: a PDF of pictures whose photos can't be taken out as they are.
         before: [...wrapperFlags(pdf), ...(pictures && !found.length ? ['refused'] : [])],
         after: [...wrapperFlags(pictures ? { ...pdf, pictures: true } : pdf), ...(pictures > PICTURE_PDF_MAX ? ['read in part'] : [])],
         on_pages: [...new Set(found.flatMap(({ markers: m }) => [m.aiLabel && 'ai stamp', m.generator, m.editor].filter((x): x is string => !!x)))],
         ms: Math.round(performance.now() - start)
      };
   } catch (err) {
      return { file, error: err instanceof Error ? err.message : String(err) };
   }
};

export const tryPicturePdfs = async (svc: Storage, files: readonly string[]): Promise<PdfTry[]> => {
   const out: PdfTry[] = [];
   for (const file of files.slice(0, MAX_FILES)) out.push(await tryOne(svc, file));
   return out;
};
