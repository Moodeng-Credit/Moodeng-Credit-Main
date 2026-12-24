// Why a paper was refused, in the borrower's words, by the reason code the checks return (incomeDocs.ts RESEND_TEXT
// says the same). One list for /documents and the no-sign-in /send page, so both give the same reason.
export const RESEND_FIX: Record<string, string> = {
   password_protected: 'We couldn’t open your PDF: it is locked with a password. Please send screenshots of your history instead.',
   scanned_pdf: 'We couldn’t read your PDF. Please send screenshots of your history instead.',
   unsupported_file: 'We couldn’t open that photo type. Please send a screenshot or a JPG/PNG photo instead.',
   unreadable: 'We couldn’t read it clearly. Please retake it in good light with all 4 corners showing and the numbers sharp.',
   cut_off:
      'The amounts are cut off on this. Please send the PDF file from your app itself, not a screenshot of it. No PDF? Send the whole page, with the amount and balance showing on every line.',
   garbled_print: 'Some printed words on this photo came out wrong. Please message us on Facebook to continue.',
   not_financial: 'This isn’t a money paper. Send your payslip, or your GCash or bank history.',
   old_document: 'This is more than 2 months old. Please send your latest one.',
   short_history: 'This shows less than 2 months. Please send your last 2–3 months of history.',
   no_income: 'We couldn’t see money coming in. Please send a history or statement that shows the money you receive.'
};

// We read it fine and it is the wrong thing (George, 2026-12-25: 7 of 8 refusals in two weeks were clear photos of a
// loan app screen, one receipt, a job offer). A clearer photo of the same paper would be refused again.
const WRONG_PAPER = new Set(['not_financial', 'old_document', 'short_history', 'no_income']);

/** True when a different paper is needed, not a clearer photo. Pure. */
export const needsDifferentPaper = (reason: string | null | undefined): boolean => WRONG_PAPER.has(reason ?? '');
