/**
 * Small copies of the heavy article pictures, for the page itself. An article keeps its PNG in `image`, because link
 * previews (Facebook, Messenger, Google) read that address and a PNG is safe everywhere. The page shows the copy.
 *
 * A new heavy PNG: save a WebP beside it with the same name and add the PNG here. src/test/articlePictures.test.ts
 * fails when an article shows a picture over 250 KB, or when a copy is missing.
 */
export const PNGS_WITH_A_SMALL_COPY: readonly string[] = [
   '/blog-loan-shark.png',
   '/hippos/credit-building-scene.png',
   '/hippos/hippo-friendly-lock.png',
   '/hippos/hippo-wallet.png',
   '/hippos/journal-hippo-no-eyebrows.png',
   '/hippos/lender-diversity-piechart.png',
   '/landing/assets/credit-levels/earned-progress.png'
];

/** The address a page should draw for an article's picture. */
export const pagePicture = (image: string): string => (PNGS_WITH_A_SMALL_COPY.includes(image) ? image.replace(/\.png$/, '.webp') : image);
