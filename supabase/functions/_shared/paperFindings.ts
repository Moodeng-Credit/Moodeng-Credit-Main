// One person's papers held against each other, from the saved copies of everything we read (document_scans): sign-up, money
// histories, proof links, the loan form (George, 2026-12-29). The rules are in paperClash.ts; this file loads the papers and
// words what was found. Three places ask: the warnings at sign-up (preScreeningAsk.redFlags, they stop an automatic ✅), a
// proof link (callFollowups.ts, red on the card) and the money history (statementRead.ts, its income is then not counted).
//
// NEVER FOR THE BORROWER: nothing here has words to send them, and we never say that we look for AI pictures or fakes.
import { aiStamp, fileMarkers } from './fileForensics.ts';
import { madeUpSigns, manilaDay } from './paperFake.ts';
import { historyClashes, payClashes, type SeenHistory, type SeenPayment, type SeenSlip } from './paperClash.ts';
import { AI_STAMP_WORDS, isAiStamp } from './paperChecks.ts';
import type { ProofCheck } from './proofChecks.ts';

// No import from the web here: the app's own tests read statementRead.ts, which reads this file.
// deno-lint-ignore no-explicit-any
type Svc = { from: (table: string) => any };
type Answer = { data: unknown[] | null; error: { message: string } | null };

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** A saved copy, as far as this needs it. */
export type SavedPaper = {
   origin?: string | null;
   slot?: string | null;
   doc_type: string | null;
   readable: boolean | null;
   extracted: unknown;
   doc_checks?: unknown;
   file_hashes?: string[] | null;
   created_at?: string | null;
};
const HISTORY: Readonly<Record<string, string | null>> = { gcash_history: 'GCash', maya_history: 'Maya', bank_statement: null };

/** One read of a money history. Null = it is not one. A row whose day is only a guess is left out (historyDates.ts). Pure. */
export const historySeen = (docType: string | null, extracted: unknown, hashes: readonly string[] = []): SeenHistory | null => {
   const x = obj(extracted);
   const type = docType ?? str(x.doc_type) ?? '';
   if (!(type in HISTORY) || x.readable === false || x.photo_unread) return null;
   const rows = list(x.transactions).flatMap((t) => {
      const [date, amount] = [str(t.date), num(t.amount)];
      return date && amount != null && !t.date_unsure ? [{ date, amount, balance: num(t.balance) }] : [];
   });
   const days = rows.map((r) => r.date).sort();
   return {
      bank: str(x.institution) ?? HISTORY[type],
      currency: str(x.currency),
      account: str(list(x.fields).find((f) => f.key === 'account_last4')?.value),
      name: str(x.holder_name),
      from: str(x.period_start) ?? days[0] ?? null,
      to: str(x.period_end) ?? days.at(-1) ?? null,
      open: num(x.opening_balance),
      close: num(x.closing_balance),
      rows,
      hashes
   };
};

/** The payslips on one read. Pure. */
const slipsSeen = (extracted: unknown): SeenSlip[] => {
   const x = obj(extracted);
   const main = obj(x.payslip);
   const all = list(x.slips).length ? list(x.slips) : [{ ...main, period_end: x.period_end }];
   return all.flatMap((s) => {
      const net = num(s.net_pay);
      // The pay date is read for the newest payslip only.
      const own = all.length === 1 || net === num(main.net_pay);
      return net == null || net <= 0
         ? []
         : [{ employer: str(s.employer) ?? str(main.employer), currency: str(x.currency), net, gross: num(s.gross_pay), payday: own ? str(main.pay_date) : null, ends: str(s.period_end) }];
   });
};

/** The rows of a history as payments that may be pay: only money in, with the words printed on the row. Pure. */
const paidIn = (extracted: unknown): SeenPayment[] => {
   const x = obj(extracted);
   return list(x.transactions).flatMap((t) => {
      const amount = num(t.amount);
      return amount != null && amount > 0 ? [{ from: [str(t.description), str(t.source_text)].filter(Boolean).join(' '), currency: str(x.currency), amount, date: str(t.date) }] : [];
   });
};
/** A Wise, PayPal or Western Union receipt: who sent it, by the sender printed on it. Pure. */
const transfersSeen = (extracted: unknown): SeenPayment[] => {
   const x = obj(extracted);
   const sender = str(list(x.fields).find((f) => /^(sender|sender_name|remitter|from)$/i.test(String(f.key ?? '')))?.value);
   return paidIn(extracted).map((p) => ({ ...p, from: sender ?? p.from }));
};

export type PersonPapers = {
   histories: SeenHistory[];
   slips: SeenSlip[];
   transfers: SeenPayment[];
   /** The money in of their histories, row by row. */
   history: SeenPayment[];
   /** One of their files carries the AI stamp. */
   stamped: boolean;
   /** Names, dates and addresses that can't be real on one of their papers (paperFake.ts), each once. */
   madeUp: string[];
};
/** What was found when it came. A copy from before this check: its days and addresses are looked at now. Pure. */
const madeUpOn = (r: SavedPaper): string[] => {
   const found = obj(r.doc_checks).made_up;
   if (Array.isArray(found)) return found.filter((s): s is string => typeof s === 'string');
   const sent = Date.parse(r.created_at ?? '');
   return Number.isFinite(sent) ? madeUpSigns({ docType: r.doc_type, extracted: r.readable === false ? { readable: false } : r.extracted, sentDay: manilaDay(sent) }) : [];
};
/** Everything saved for one person, sorted by what it is. Pure. */
export const papersSeen = (rows: readonly SavedPaper[]): PersonPapers => {
   const read = rows.filter((r) => r.readable !== false);
   return {
      histories: read.flatMap((r) => historySeen(r.doc_type, r.extracted, r.file_hashes ?? []) ?? []),
      slips: read.filter((r) => r.doc_type === 'payslip').flatMap((r) => slipsSeen(r.extracted)),
      transfers: read.filter((r) => r.doc_type === 'remittance').flatMap((r) => transfersSeen(r.extracted)),
      history: read.filter((r) => (r.doc_type ?? '') in HISTORY).flatMap((r) => paidIn(r.extracted)),
      // Also the ones our reader could not use (paperChecks.withFileTag).
      stamped: rows.some((r) => isAiStamp(str(obj(r.doc_checks).made_with))),
      madeUp: [...new Set(rows.flatMap(madeUpOn))]
   };
};

const SINCE_DAYS = 90;
const MOST = 120;
/**
 * What we hold of one person, last 90 days (reads only). `preScreeningId`: papers sent before they had an account.
 * A paper the team declined is left out: somebody looked at it already. Throws when it can't be loaded, so nobody takes
 * "not loaded" for "nothing found".
 */
export const loadPersonPapers = async (
   svc: Svc,
   who: { userId?: string | null; preScreeningId?: string | null },
   now = Date.now()
): Promise<PersonPapers> => {
   const since = new Date(now - SINCE_DAYS * 86_400_000).toISOString();
   const by = (['user_id', 'pre_screening_id'] as const).flatMap((k) => {
      const v = k === 'user_id' ? who.userId : who.preScreeningId;
      return v ? [{ k, v }] : [];
   });
   const [scans, declined]: [Answer[], Answer | null] = await Promise.all([
      Promise.all(
         by.map(({ k, v }) =>
            svc
               .from('document_scans')
               .select('id, origin, slot, doc_type, readable, extracted, doc_checks, file_hashes, created_at')
               .eq(k, v)
               .gte('created_at', since)
               .order('created_at', { ascending: false })
               .limit(MOST)
         )
      ),
      who.userId ? svc.from('income_documents').select('id').eq('user_id', who.userId).eq('decision', 'declined').limit(50) : null
   ]);
   const failed = [...scans, declined].find((r) => r?.error)?.error;
   if (failed) throw new Error(failed.message);
   const out = new Set(((declined?.data ?? []) as Array<{ id: string }>).map((d) => d.id));
   const rows = new Map<string, SavedPaper>();
   for (const r of scans.flatMap((s) => (s.data ?? []) as Array<SavedPaper & { id: string }>)) if (!(r.origin === 'income_doc' && r.slot && out.has(r.slot))) rows.set(r.id, r);
   return papersSeen([...rows.values()]);
};

/** Only the money histories of one person, for the read of a new one (statementRead.ts). Throws when they can't be loaded. */
export const loadPersonHistories = async (svc: Svc, userId: string, now = Date.now()): Promise<SeenHistory[]> => {
   const { data, error } = await svc
      .from('document_scans')
      .select('doc_type, extracted, file_hashes')
      .eq('user_id', userId)
      .in('doc_type', Object.keys(HISTORY))
      .gte('created_at', new Date(now - SINCE_DAYS * 86_400_000).toISOString())
      .order('created_at', { ascending: false })
      .limit(40);
   if (error) throw new Error(error.message);
   return ((data ?? []) as Array<{ doc_type: string | null; extracted: unknown; file_hashes: string[] | null }>).flatMap((r) => historySeen(r.doc_type, r.extracted, r.file_hashes ?? []) ?? []);
};

/** The red lines for sign-up, the strongest first. The stamp has a line of its own there (AI_STAMP_FLAG). Pure. */
export const personFlags = (p: PersonPapers): string[] => [...historyClashes(p.histories).map((c) => c.text), ...payClashes(p.slips, p), ...p.madeUp];

/**
 * The AI stamp in the files of a link, with the stamp's own words: one red line for each thing we asked for, however many of
 * its photos carry it. ChatGPT's name in a file has its own rule (samplePaper.ts); any other maker is named here. Pure.
 */
export const stampChecks = (files: ReadonlyArray<{ label: string; bytes: Uint8Array }>): ProofCheck[] => {
   const lines = files.flatMap((f): ProofCheck[] => {
      const { aiLabel, generator } = fileMarkers(f.bytes);
      const head = `“${f.label.trim().slice(0, 80)}”:`;
      if (generator) return [{ tone: 'warn', red: true, text: `${head} the photo file has the mark of ${generator}, which makes pictures with AI. Ask for the original photo.` }];
      if (!aiLabel) return [];
      const says = aiStamp(f.bytes)?.notes[0];
      return [{ tone: 'warn', red: true, text: `${head} ${AI_STAMP_WORDS}${says ? `. The file says: “${says.slice(0, 60)}”` : ''}.` }];
   });
   return lines.filter((l, i) => lines.findIndex((x) => x.text === l.text) === i);
};
