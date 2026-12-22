// "Originals only": said wherever a borrower adds a paper (George, 2026-12-22: "we want originals only, no enhancements or
// ai stuff"). One place for the words, so every screen says the same.
export type OriginalsLang = 'en' | 'fil';

export const ORIGINALS_ONLY: Record<OriginalsLang, { title: string; body: string }> = {
   en: { title: 'Original photos only', body: 'No photo enhancers, no AI apps. A little blurry is okay.' },
   // FIL: native check
   fil: { title: 'Original na photo lang', body: 'Bawal ang photo enhancer at AI app. Okay lang kung medyo malabo.' }
};

/** The same in one line, for cards that list short notes. */
// FIL: native check
export const ORIGINALS_NOTE: Record<OriginalsLang, string> = {
   en: 'Original photo only, no enhancers or AI apps',
   fil: 'Original na photo lang, walang enhancer o AI app'
};
