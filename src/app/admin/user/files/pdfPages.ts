// PDF pages as pictures, so a PDF gets the same zoom and marks as a photo. pdf.js is large: it loads only when somebody
// opens a PDF in the big view.

export type PdfPages = { count: number; page: (n: number) => Promise<string>; close: () => void };
const WIDTH = 1800;

export async function openPdf(data: ArrayBuffer): Promise<PdfPages> {
   const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
   pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
   const doc = await pdfjs.getDocument({ data }).promise;
   const made = new Map<number, Promise<string>>();
   const draw = async (n: number) => {
      const p = await doc.getPage(n);
      const viewport = p.getViewport({ scale: WIDTH / p.getViewport({ scale: 1 }).width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await p.render({ canvas, viewport }).promise;
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
      if (!blob) throw new Error('no picture');
      return URL.createObjectURL(blob);
   };
   return {
      count: doc.numPages,
      page: (n) => {
         const had = made.get(n);
         if (had) return had;
         const p = draw(n);
         made.set(n, p);
         return p;
      },
      close: () => {
         made.forEach((p) => void p.then(URL.revokeObjectURL, () => undefined));
         void doc.loadingTask.destroy();
      }
   };
}
