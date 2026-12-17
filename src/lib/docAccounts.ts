// Two accounts in one send (supabase/functions/_shared/docAccounts.ts): the one with the pay is the document itself, the
// others are in extracted.accounts. Anything that adds up or looks through a history's rows goes through here, or the
// second account's spending, lenders and betting would not be seen.

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** One send as its accounts, each like a document of its own; the send's main account first. Pure. */
export const accountsOf = <D extends { doc_type: string | null; extracted?: unknown }>(doc: D): D[] => {
   const others = obj(doc.extracted).accounts;
   return [doc, ...(Array.isArray(others) ? others : []).map((a) => ({ ...doc, doc_type: str(obj(a).doc_type), extracted: obj(a) }))];
};

/** Every row of every account of a read. Pure. */
export const allRowsOf = (extracted: unknown): Json[] =>
   accountsOf({ doc_type: null, extracted }).flatMap((a) => {
      const rows = obj(a.extracted).transactions;
      return Array.isArray(rows) ? rows.map(obj) : [];
   });

/** "PHP" when none is printed, as everywhere else. Pure. */
export const currencyOf = (extracted: unknown): string => (str(obj(extracted).currency) ?? 'PHP').toUpperCase();
