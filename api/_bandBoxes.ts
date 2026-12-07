// Where a statement screenshot is cut into overlapping horizontal strips (Admin → Test lab → "Statement photo reader",
// test only). Two byte-identical copies, so both picture cutters cut the same strips: this one (Supabase,
// imageBands.ts) and api/_bandBoxes.ts (Vercel, api/image-strips.ts). src/test/imageStripsApi.test.ts checks they
// match. Imports nothing.

/** How many strips per screenshot, and how much neighbouring strips overlap (share of a strip's height). */
export const BAND_COUNT = 4;
export const BAND_OVERLAP = 0.12;
/** JPEG quality the strips are re-encoded at. */
export const BAND_JPEG_QUALITY = 92;

export type BandBox = { top: number; height: number };

/**
 * The strips for an image `height` pixels tall: `count` strips of equal height, each overlapping the next by
 * `overlap` of a strip, the first starting at 0 and the last ending at `height`. Pure.
 */
export const bandBoxes = (height: number, count = BAND_COUNT, overlap = BAND_OVERLAP): BandBox[] => {
   if (!Number.isFinite(height) || height < 1) return [];
   const n = Math.max(1, Math.floor(count));
   if (n === 1) return [{ top: 0, height: Math.floor(height) }];
   const o = Math.min(Math.max(overlap, 0), 0.9);
   const band = Math.min(height, Math.ceil(height / (n - (n - 1) * o)));
   const step = (height - band) / (n - 1);
   return Array.from({ length: n }, (_, i) => {
      const top = i === n - 1 ? height - band : Math.round(i * step);
      return { top, height: band };
   });
};
