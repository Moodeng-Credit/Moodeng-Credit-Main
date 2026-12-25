// Which paper a fact on the evidence card was read from, so "See the paper" opens that one first. Display only: no
// number, rule or limit reads it. Pure: no I/O, no clock.

export type PaperRef = {
   /** income_documents.id; a read kept any other way is known by its files. */
   docId?: string;
   /** When it was sent: finds a send that was joined with a later one of the same paper. */
   at?: string;
   /** Its files, in the order they were read. */
   paths: string[];
   /** The page the reader found it on: which photo of several, or the page of one PDF. */
   page?: number;
};
/** What a row quotes: the paper, and the amount on it when there is one (`say` = as the row writes it). */
export type Quote = { paper: PaperRef; amount?: number; say?: string };

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj) : []);
const pageNo = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : undefined);

/** Same amount, as far as a row can tell: rows write whole pesos. Pure. */
export const sameAmount = (a: number, b: number): boolean => Math.abs(a - b) < 1;
/** Is this amount written in the text ("Net Salary : 24,815.27")? Pure. */
export const hasAmount = (text: string, amount: number): boolean =>
   (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).some((n) => sameAmount(Number(n.replace(/,/g, '')), amount));

/** An income document as a paper. Pure. */
export function docRef(doc: { id?: string; created_at: string; files?: unknown }, page?: unknown): PaperRef {
   const at = pageNo(page);
   return {
      ...(doc.id ? { docId: doc.id } : {}),
      at: doc.created_at,
      paths: list(doc.files).flatMap((f) => (typeof f.path === 'string' ? [f.path] : [])),
      ...(at ? { page: at } : {})
   };
}
/** The page one of these amounts is printed on, from the reader's own notes; undefined = it did not say. Pure. */
export const pageOfAmount = (extracted: unknown, amounts: Array<number | null>): number | undefined =>
   pageNo(list(obj(extracted).fields).find((f) => amounts.some((a) => a != null && hasAmount(String(f.value ?? ''), a)))?.page);
/** A read kept by its files only. Undefined when no file is known. Pure. */
export const pathRef = (paths: Array<string | null | undefined> | null | undefined): PaperRef | undefined => {
   const known = (paths ?? []).filter((p): p is string => typeof p === 'string' && p !== '');
   return known.length ? { paths: known } : undefined;
};
