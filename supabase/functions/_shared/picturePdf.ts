// A PDF that is only pictures: screenshots or photos somebody turned into one PDF on their phone (2026-12-31: a borrower did it
// because our own message asked for a PDF, and we refused it as "a scan"). Its pages are read like screenshots.
// Some phones write such a file with no fonts at all and with its objects readable: then the bytes say what it is. Others pack its
// objects (/ObjStm): the file has to be opened, and its pages hold no text (incomeDocs.notePicturePdfs, tried on the borrower's own file).
// What was found is kept with the bytes, so the reader and every look agree. Not known = 0: it goes the old way. No imports.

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
