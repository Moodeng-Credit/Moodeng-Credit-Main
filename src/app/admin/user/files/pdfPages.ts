// PDF pages as pictures, so a PDF gets the same zoom and marks as a photo. pdf.js is large: it loads only when somebody
// opens a PDF in the big view.

export type PdfPages = { count: number; page: (n: number) => Promise<string>; close: () => void };
const WIDTH = 1800;

const load = async () => {
   const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
   pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
   return pdfjs;
};
let loading: ReturnType<typeof load> | null = null;
/** pdf.js, asked for once. A load that failed is forgotten, so the next PDF tries again. */
const pdfJs = () => {
   loading ??= load().catch((e: unknown) => {
      loading = null;
      throw e;
   });
   return loading;
};

/** `data` can still be downloading: pdf.js loads meanwhile. */
export async function openPdf(data: ArrayBuffer | Promise<ArrayBuffer>): Promise<PdfPages> {
   const [pdfjs, bytes] = await Promise.all([pdfJs(), data]);
   const doc = await pdfjs.getDocument({ data: bytes }).promise;
   const made = new Map<number, Promise<string>>();
   const draw = async (n: number) => {
      const p = await doc.getPage(n);
      const viewport = p.getViewport({ scale: WIDTH / p.getViewport({ scale: 1 }).width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      // JPEG has no see-through: a part nobody painted would come out black. The options are the ones pdf.js asks for itself,
      // as the first ask decides them for the canvas.
      const paint = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      if (paint) {
         paint.fillStyle = '#ffffff';
         paint.fillRect(0, 0, canvas.width, canvas.height);
      }
      await p.render({ canvas, viewport }).promise;
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.92));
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
         // The PDF stays open for later: a page that failed must be able to try again.
         p.catch(() => made.delete(n));
         return p;
      },
      close: () => {
         made.forEach((p) => void p.then(URL.revokeObjectURL, () => undefined));
         void doc.loadingTask.destroy();
      }
   };
}
