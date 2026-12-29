import type { Extracted } from './incomeDocs.ts';
import { otherAccounts } from './docAccounts.ts';
import { dateDoubt, doubtLine } from './historyDates.ts';
import { payslipsOf, type StoredRead } from './payLanding.ts';
import { sameBank, shortDay } from './proofChecks.ts';

// The papers they sent us another way (documents page, sign-up, pre-screening, an earlier link), named for the read of a proof
// link. The AI sees only the link's own files, so it wrote "GCash history was not provided" about someone who had sent one
// the same day (2026-12-26). Names and dates only; nothing here decides.

const WALLET: Record<string, string> = { gcash_history: 'GCash', maya_history: 'Maya' };
const HISTORY = new Set(['gcash_history', 'maya_history', 'bank_statement']);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const iso = (d: unknown): string | null => (typeof d === 'string' && ISO.test(d.slice(0, 10)) ? d.slice(0, 10) : null);

type History = { name: string | null; from: string | null; to: string | null; hidden: string[]; doubt: string | null };

const hiddenDays = (unseen: unknown): string[] =>
   (Array.isArray(unseen) ? (unseen as Array<{ from?: unknown; to?: unknown } | null>) : []).flatMap((g) => {
      const [a, b] = [iso(g?.from), iso(g?.to)];
      return a && b ? [a === b ? shortDay(a) : `${shortDay(a)} to ${shortDay(b)}`] : [];
   });

const historyFrom = (e: Partial<Extracted> | null | undefined): History | null => {
   if (!e || e.readable === false || !e.doc_type || !HISTORY.has(e.doc_type) || !Array.isArray(e.transactions)) return null;
   const days = e.transactions.flatMap((t) => iso(t.date) ?? []).sort();
   return {
      name: e.institution ?? WALLET[e.doc_type] ?? null,
      from: iso(e.period_start) ?? days[0] ?? null,
      to: iso(e.period_end) ?? days[days.length - 1] ?? null,
      hidden: hiddenDays(e.unseen),
      doubt: doubtLine(dateDoubt(e.transactions))
   };
};

/** `b` says nothing that `a` doesn't: the same account (or no name on it), and its days inside a's. */
const inside = (a: History, b: History) =>
   (!b.name || (!!a.name && sameBank(a.name, b.name))) && (!b.from || !b.to || (!!a.from && !!a.to && a.from <= b.from && a.to >= b.to));

const lengthOf = (h: History) => (h.from && h.to ? Date.parse(h.to) - Date.parse(h.from) : -1);

/** What we hold from elsewhere, each as a few words. `linkId` = the proof link being read: its own papers are left out. Pure. */
export const sentElsewhere = (reads: StoredRead[], linkId: string): string[] => {
   const own = (r: StoredRead) => r.source === 'scan:proof_request' && r.group.endsWith(`|${linkId}`);
   const others = reads.filter((r) => !own(r));
   const kept: History[] = [];
   const all = others.flatMap((r) => [r.extracted, ...otherAccounts(r.extracted)].flatMap((e) => historyFrom(e) ?? []));
   // The longest first (a stable sort: the newest of equals), so a page of a statement disappears into the whole one.
   for (const h of all.sort((a, b) => lengthOf(b) - lengthOf(a))) if (!kept.some((k) => inside(k, h))) kept.push(h);
   const here = new Set(payslipsOf(reads.filter(own)).map((p) => p.period_end));
   const slips = payslipsOf(others).filter((p) => !here.has(p.period_end));
   return [
      ...kept.slice(0, 4).map((h) => {
         const when = h.from && h.to ? ` ${shortDay(h.from)} to ${shortDay(h.to)}` : ' (no dates seen)';
         // A page with no date on it may be one of the "missing" days: said together, never one without the other.
         const notes = [h.hidden.length ? `${h.hidden.slice(0, 3).join(', ')} not shown` : null, h.doubt].filter(Boolean);
         return `${h.name ?? 'bank'} history${when}${notes.length ? ` (${notes.join('; ')})` : ''}`;
      }),
      ...slips.slice(0, 4).map((p) => `payslip ${p.period_start ? `${shortDay(p.period_start)} to ` : 'to '}${shortDay(p.period_end as string)}`)
   ];
};
