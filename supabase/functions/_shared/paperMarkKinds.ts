// The spots our AI points out on a paper (George 2026-12-22: "draws a circle or arrow of the useful pieces of info"):
// what a mark is, and the rules a mark must pass before anyone sees it. Used by the reader (paperMarks.ts) and by the
// big view in the admin (src/app/admin/user/files). A mark only shows a person where to look: no score, limit or
// decision reads it. Pure: no I/O, no clock.

export const MARK_KINDS = [
   'pay_in',
   'net_pay',
   'gross_pay',
   'deductions',
   'employer',
   'name',
   'period',
   'loan',
   'late',
   'betting',
   'big_in',
   'big_out',
   'bill_total',
   'bill_month',
   'bill_before',
   'due_date',
   'balance',
   'score'
] as const;
export type MarkKind = (typeof MARK_KINDS)[number];

/** A box in thousandths of the page as a person sees it: 0 = left or top, 1000 = right or bottom. */
export type MarkBox = { x: number; y: number; w: number; h: number };
export type PaperMark = MarkBox & {
   kind: MarkKind;
   /** What is printed there, copied by the AI. */
   text: string;
   /** From 1; always 1 for a photo. */
   page: number;
};

/** A dense phone history has about 45 lines. It was 14 and 40 until 2026-12-30: on one real page 25 more betting lines had none. */
export const MAX_PHOTO_MARKS = 60;
export const MAX_PDF_MARKS = 120;
const FIRST_LIMITS = { photo: 14, pdf: 40 };
/** The AI may count one or two it then repeats, and those are dropped: this close to the limit is full too. */
const NEARLY = 2;

/**
 * Did the marks of a paper stop at the limit, so a line without one may still be worth a look? `version` 1 = made with the
 * first, lower limits. Pure.
 */
export function marksFull(count: number, pdf: boolean, version: number): boolean {
   const limit = version < 2 ? FIRST_LIMITS : { photo: MAX_PHOTO_MARKS, pdf: MAX_PDF_MARKS };
   return count >= (pdf ? limit.pdf : limit.photo) - NEARLY;
}
const MAX_TEXT = 90;

/** EXIF turns a phone photo when it is shown. One point of the stored picture → where a person sees it. Pure. */
const turned = (x: number, y: number, orientation: number): [number, number] => {
   switch (orientation) {
      case 2:
         return [1000 - x, y];
      case 3:
         return [1000 - x, 1000 - y];
      case 4:
         return [x, 1000 - y];
      case 5:
         return [y, x];
      case 6:
         return [1000 - y, x];
      case 7:
         return [1000 - y, 1000 - x];
      case 8:
         return [y, 1000 - x];
      default:
         return [x, y];
   }
};

/** Gemini's [ymin, xmin, ymax, xmax] → our box as shown; null when it cannot be a spot on the page. Pure. */
export function boxFrom(raw: unknown, orientation = 1): MarkBox | null {
   if (!Array.isArray(raw) || raw.length !== 4 || !raw.every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
   const [y0, x0, y1, x1] = (raw as number[]).map((n) => Math.min(1000, Math.max(0, n)));
   const [ax, ay] = turned(x0, y0, orientation);
   const [bx, by] = turned(x1, y1, orientation);
   const box = { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
   // A sliver, or a box around half the page, points at nothing.
   if (box.w < 4 || box.h < 2 || box.w * box.h > 350_000) return null;
   return box;
}

/** The AI's answer → the marks we keep, in its order, without repeats. Anything odd is dropped, never repaired. Pure. */
export function cleanMarks(raw: unknown, opts: { pdf: boolean; orientation?: number }): PaperMark[] {
   const list = (raw as { marks?: unknown } | null)?.marks;
   if (!Array.isArray(list)) return [];
   const isPdf = opts.pdf;
   const out: PaperMark[] = [];
   const seen = new Set<string>();
   for (const m of list as Array<Record<string, unknown> | null>) {
      const kind = MARK_KINDS.find((k) => k === m?.kind);
      const box = boxFrom(m?.box_2d, opts.orientation);
      const text = typeof m?.text === 'string' ? m.text.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT) : '';
      const page = isPdf ? Number(m?.page ?? 1) : 1;
      if (!kind || !box || !text || !Number.isInteger(page) || page < 1 || (isPdf && page > 200)) continue;
      const id = `${kind}:${page}:${Math.round(box.x / 8)}:${Math.round(box.y / 4)}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ kind, text, page, ...box });
      if (out.length >= (isPdf ? MAX_PDF_MARKS : MAX_PHOTO_MARKS)) break;
   }
   return out;
}

/** Where a JPEG says how to turn it (EXIF orientation), and which byte says so; null = as it is. Pure. */
export function exifOrientation(b: Uint8Array): { value: number; at: number } | null {
   if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
   const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
   let i = 2;
   while (i + 4 <= b.length && b[i] === 0xff && b[i + 1] !== 0xda) {
      const size = view.getUint16(i + 2);
      // "Exif\0\0", then a small TIFF file.
      if (b[i + 1] === 0xe1 && i + 18 <= b.length && view.getUint32(i + 4) === 0x45786966) {
         const tiff = i + 10;
         const little = view.getUint16(tiff) === 0x4949;
         const dir = tiff + view.getUint32(tiff + 4, little);
         if (dir + 2 > b.length) return null;
         const n = view.getUint16(dir, little);
         for (let k = 0; k < n; k += 1) {
            const at = dir + 2 + k * 12;
            if (at + 12 > b.length) return null;
            if (view.getUint16(at, little) !== 0x0112) continue;
            const value = view.getUint16(at + 8, little);
            return value >= 2 && value <= 8 ? { value, at: at + (little ? 8 : 9) } : null;
         }
         return null;
      }
      i += 2 + size;
   }
   return null;
}
