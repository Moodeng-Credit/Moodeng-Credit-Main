// What a photo that is not a transaction list is (home screen, one receipt, QR…), from the reader's reason.
// On its own (no imports) so both the statement step and the Messenger not-proof reply can use it.
/** What they sent instead of the list (the card says "This is your GCash home screen"). Pure. */
export type DocKind = 'home' | 'receipt' | 'qr' | 'id' | 'payslip' | 'bill' | 'other';
export const docKindOf = (docType: string | null | undefined, reason: string | null | undefined): DocKind => {
   if (docType === 'payslip') return 'payslip';
   if (docType === 'remittance') return 'receipt';
   const r = String(reason ?? '')
      .trim()
      .toLowerCase();
   const lead = /^(home|receipt|qr|id|payslip|bill|other)\s*:/.exec(r)?.[1];
   if (lead) return lead as DocKind;
   if (/home ?screen|dashboard|wallet screen|balance|main screen/.test(r)) return 'home';
   if (/\bqr\b/.test(r)) return 'qr';
   if (
      /receipt|transaction detail|single (sent|transfer|transaction)|\bsent\b|transfer (confirmation|screen)|reference (no|number)/.test(r)
   )
      return 'receipt';
   if (/payslip|pay slip|salary slip/.test(r)) return 'payslip';
   if (/\bid\b|identity|license|passport|umid|philsys|selfie/.test(r)) return 'id';
   if (/\bbill\b|electric|meralco|water|internet|postpaid/.test(r)) return 'bill';
   return 'other';
};
