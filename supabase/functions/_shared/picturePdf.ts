// A PDF that is only pictures: screenshots or photos somebody turned into one PDF on their phone (2026-12-31: a borrower did it
// because our own message asked for a PDF, and we refused it as "a scan"). Its pages are read like screenshots.
// Some phones write such a file with no fonts at all and with its objects readable: then the bytes say what it is. Others pack its
// objects (/ObjStm): the file has to be opened, and its pages hold no text (incomeDocs.notePicturePdfs, tried on the borrower's own file).
// What was found is kept with the bytes, so the reader and every look agree. Not known = 0: it goes the old way.

import { type FileMarkers, fileMarkers, type ImageInfo, imageInfo } from './fileForensics.ts';

/** The most pages read as pictures. The file this was built for has 47; two months of the longest lists we know take about 60. */
export const PICTURE_PDF_MAX = 60;

const words = (bytes: Uint8Array): string => new TextDecoder('latin1').decode(bytes);

const known = new WeakMap<Uint8Array, number>();
/** These bytes were opened: so many pages, all without text. 0 = not such a file. */
export const keepPicturePages = (bytes: Uint8Array, pages: number): void => void known.set(bytes, pages);

/** How many pages, when every page is a picture and nothing on them is written text. 0 = not such a PDF, or not known. */
export const picturePdfPages = (bytes: Uint8Array): number => {
   const kept = known.get(bytes);
   if (kept !== undefined) return kept;
   const head = words(bytes.subarray(0, 1024));
   if (!head.includes('%PDF')) return 0;
   const all = words(bytes);
   // An empty "/Font << >>" in a page's list says nothing: a real font has a type.
   if (/\/Type\s*\/(?:Font|ObjStm)\b|\/BaseFont\b|\/Encrypt\b/.test(all) || !/\/Subtype\s*\/Image\b/.test(all)) return 0;
   return all.match(/\/Type\s*\/Page\b(?!s)/g)?.length ?? 0;
};

/**
 * The page photos inside a scanned PDF (iPhone "Scan Document", scanner apps): each page is usually
 * one JPEG stored as-is (/Filter /DCTDecode), so its bytes can be taken out and read as an image.
 * Pure; returns [] when there are none (e.g. compressed object streams).
 */
export const pdfJpegs = (bytes: Uint8Array, max = PICTURE_PDF_MAX): Uint8Array[] => {
   const text = new TextDecoder('latin1').decode(bytes);
   const found: Uint8Array[] = [];
   const re = /<<([^]*?)>>\s*stream\r?\n/g;
   for (let m = re.exec(text); m && found.length < max; m = re.exec(text)) {
      const dict = m[1];
      if (!/\/Subtype\s*\/Image/.test(dict) || !/\/Filter\s*\/DCTDecode/.test(dict)) continue;
      const start = m.index + m[0].length;
      const declared = dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/);
      const end = declared ? start + Number(declared[1]) : text.indexOf('endstream', start);
      if (end <= start || end > bytes.length) continue;
      const jpeg = bytes.subarray(start, end);
      // Small images are logos and icons, not pages.
      if (jpeg[0] === 0xff && jpeg[1] === 0xd8 && jpeg.length > 50_000) found.push(jpeg);
   }
   return found;
};

/** The pictures of a PDF that is only pictures, each as the photo file it was before (with what that file says about itself). [] = another PDF, or not known. */
export const pagesAsPictures = (bytes: Uint8Array): Uint8Array[] => {
   const kept = pictures.get(bytes);
   if (kept) return kept;
   const found = picturePdfPages(bytes) ? pdfJpegs(bytes) : [];
   // Not known yet: it may be opened later (keepPicturePages).
   if (found.length) pictures.set(bytes, found);
   return found;
};
const pictures = new WeakMap<Uint8Array, Uint8Array[]>();

export type PageFacts = { image: ImageInfo | null; markers: FileMarkers };
const HEAD = 128 * 1024;
const TAIL = 32 * 1024;
/** A photo file's own words sit at its start, sometimes at its end: 60 pages must not cost the time of a whole read. */
const ends = (b: Uint8Array): Uint8Array => {
   if (b.length <= HEAD + TAIL) return b;
   const out = new Uint8Array(HEAD + TAIL);
   out.set(b.subarray(0, HEAD));
   out.set(b.subarray(b.length - TAIL), HEAD);
   return out;
};
const facts = new WeakMap<Uint8Array, PageFacts[]>();
/** What each of its pictures says about itself, as a loose photo would. Worked out once for a file. */
export const pageFacts = (bytes: Uint8Array): PageFacts[] => {
   const kept = facts.get(bytes);
   if (kept) return kept;
   const found = pagesAsPictures(bytes).map((p) => ({ image: imageInfo(p), markers: fileMarkers(ends(p)) }));
   if (found.length) facts.set(bytes, found);
   return found;
};
