// A PDF that is only pictures: screenshots or photos somebody turned into one PDF on their phone (2026-12-31: a borrower did it
// because our own message asked for a PDF, and we refused it as "a scan"). Its pages are read like screenshots.
// iPhone and Android write such a file with no fonts at all and with its objects readable, so the bytes say what it is. A file that
// packs its objects (/ObjStm) is not known: it goes the old way. Pure, no imports.

/** The most pages read as pictures: the same number as the betting look reads (statementGambling.SCAN_PAGES_MAX). */
export const PICTURE_PDF_MAX = 40;

const words = (bytes: Uint8Array): string => new TextDecoder('latin1').decode(bytes);

/** How many pages, when every page is a picture and nothing on them is written text. 0 = not such a PDF, or not known. Pure. */
export const picturePdfPages = (bytes: Uint8Array): number => {
   const head = words(bytes.subarray(0, 1024));
   if (!head.includes('%PDF')) return 0;
   const all = words(bytes);
   // An empty "/Font << >>" in a page's list says nothing: a real font has a type.
   if (/\/Type\s*\/(?:Font|ObjStm)\b|\/BaseFont\b|\/Encrypt\b/.test(all) || !/\/Subtype\s*\/Image\b/.test(all)) return 0;
   return all.match(/\/Type\s*\/Page\b(?!s)/g)?.length ?? 0;
};
