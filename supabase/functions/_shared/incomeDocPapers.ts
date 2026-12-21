// A pay paper sent together with a money history (2026-12-14). One send can mix papers: a salary notice, a bill and two
// GCash screenshots in one Messenger send. The income reader gives one doc_type per send, so when the send reads as a
// history the notice vanished (its page had no rows and was left out). This finds the pages of a history send that the
// reader did not use, reads each one with the COE reader (coeSalary.ts readCoeSalary: Gemini, 3 reads that must agree)
// and keeps a small summary per pay paper in income_documents.metrics.pay_papers (absent when none).
//
// Shown only (admin page) and used only to ask the borrower LESS (incomeDocs.ts: no "send a paper that shows your pay"
// when a usable one is already in the send). Nothing that scores, checks, decides, approves or sets a limit reads
// pay_papers, and it is never part of the AI opinion's input. A found paper adds no points.
//
// A pay paper sent ALONE (2026-12-14): a certificate of employment, salary notice or contract sent by itself on the
// Documents page read as "not proof of income" (doc_type other) and was bounced with "send again", although the fixed
// question p4 asks for exactly those. alonePaperPages picks its files; the same reader reads them; a usable paper is
// saved the same way (metrics.pay_papers) on a row that waits for the team (incomeDocs.ts paperAlonePatch). Same
// switch, same rule: shown only, no points, never approves anything.
//
// usablePaper / paperMonthly have a client copy in src/lib/evidence/payPapers.ts (src cannot import from here). Keep
// the two in step: supabase/functions/_shared/incomeDocPapers.test.ts and src/test/payPapers.test.ts test the same cases.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

// coeSalary.ts is loaded only when a page is really read (readPayPapers): a static import here would pull the whole
// pre-screening stack (coeSalary → lockedPdfAsk → …) into every function that loads incomeDocs.ts and change the order
// those modules start in. Types only at load time.
import type { CoeBasis, CoeKind, CoePer, CoeRead } from './coeSalary.ts';
import { loadAccountHolderName } from './documentScans.ts';
import { loadIncomeDefinitions } from './incomeDefinitions.ts';
import type { Extracted } from './incomeDocs.ts';

/** One pay paper found in a history send. NEVER the holder's name. */
export type PayPaper = {
   /** Its page in the send (page n = file n: only all-image sends are looked at). */
   page: number;
   kind: Exclude<CoeKind, 'other'>;
   agreed: boolean;
   name_matches: boolean;
   employer: string | null;
   amount: number | null;
   currency: string | null;
   per: CoePer | null;
   basis: CoeBasis;
   issued_on: string | null;
   effective_on: string | null;
   warnings: string[];
};

/** Kinds kept; 'other' (and unreadable pages) are dropped. */
const PAPER_KINDS: ReadonlySet<string> = new Set(['coe', 'salary_notice', 'contract', 'payslip']);
/** Money-in histories (incomeDocs.ts HISTORY_TYPES). */
const HISTORY: ReadonlySet<string> = new Set(['gcash_history', 'maya_history', 'bank_statement']);
const IMAGE: ReadonlySet<string> = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
/** At most this many pages are read per send. */
export const MAX_PAPER_PAGES = 3;
/** The whole step (every page, all reads at once) gives up after this long; the send is then saved as before. */
export const PAPERS_BUDGET_MS = 60_000;
/** A file bigger than this is not read (as coeSalary.ts readCoeFor). */
export const MAX_PAPER_BYTES = 14 * 1024 * 1024;

/**
 * The pages of a history send the reader did not use, to be read as possible pay papers. Only when every file is an
 * image (no PDF, so page n = file n), there are 2+ files, and the send reads as a money history. A page is a candidate
 * when no row and no field of the read carries its number. At most MAX_PAPER_PAGES, the first ones. An all-history
 * send (every page has rows) gives none. Pure.
 */
export const paperCandidatePages = (
   files: Array<{ mime: string }>,
   doc: Pick<Extracted, 'doc_type' | 'transactions' | 'fields'> | null | undefined
): number[] => {
   if (!doc || files.length < 2 || !HISTORY.has(doc.doc_type) || !files.every((f) => IMAGE.has(f.mime))) return [];
   const used = new Set<number>([...(doc.transactions ?? []).map((t) => t.page), ...(doc.fields ?? []).map((f) => f.page)]);
   const out: number[] = [];
   for (let page = 1; page <= files.length && out.length < MAX_PAPER_PAGES; page++) if (!used.has(page)) out.push(page);
   return out;
};

const PDF = 'application/pdf';
/** The check's whole run may take this long (the caller waits 150 s); the paper read gets what is left of it. */
export const RUN_LIMIT_MS = 120_000;
/** Less time than this left = the read is not started. */
export const MIN_PAPERS_BUDGET_MS = 5_000;

/**
 * The files of a send that read as "not proof of income" (doc_type other), to be read as possible pay papers: a COE,
 * salary notice or contract sent alone. Images and PDFs (page n = file n), the first MAX_PAPER_PAGES; a file `skip`
 * names (a PDF still locked with a password) is left out. Any other read (a history, a payslip…) gives none. Pure.
 */
export const alonePaperPages = <F extends { mime: string }>(
   files: F[],
   doc: Pick<Extracted, 'doc_type'> | null | undefined,
   skip: (file: F) => boolean = () => false
): number[] => {
   if (!doc || doc.doc_type !== 'other') return [];
   const out: number[] = [];
   for (let page = 1; page <= files.length && out.length < MAX_PAPER_PAGES; page++) {
      const f = files[page - 1];
      if ((IMAGE.has(f.mime) || f.mime === PDF) && !skip(f)) out.push(page);
   }
   return out;
};

/**
 * The time the paper read may take, `elapsedMs` into the check: PAPERS_BUDGET_MS, or what is left of RUN_LIMIT_MS when
 * that is less. 0 = too little left, do not start it (the send is then handled exactly as before). Pure.
 */
export const papersBudgetMs = (elapsedMs: number): number => {
   const left = RUN_LIMIT_MS - Math.max(0, elapsedMs);
   return left < MIN_PAPERS_BUDGET_MS ? 0 : Math.min(PAPERS_BUDGET_MS, left);
};

/** A paper that can be shown as "says the pay": the reads agreed, it is theirs, a pay figure and its period are printed. Pure. */
export const usablePaper = (
   p: Pick<PayPaper, 'agreed' | 'name_matches' | 'amount' | 'per' | 'currency' | 'kind'> | null | undefined
): boolean =>
   !!p &&
   p.agreed === true &&
   p.name_matches === true &&
   p.amount != null &&
   p.amount > 0 &&
   !!p.per &&
   !!p.currency &&
   PAPER_KINDS.has(p.kind);

/**
 * The paper's pay for a month, as printed: month as is, half a month ×2, a year ÷13 (13th-month pay), a day or an hour
 * not turned into a month (null). Mirrors app_private.prescreen_coe_monthly_php WITHOUT its ×0.85: this figure is
 * only shown, with its basis. Pure.
 */
export const paperMonthly = (p: Pick<PayPaper, 'amount' | 'per'> | null | undefined): number | null => {
   if (!p || p.amount == null || !(p.amount > 0)) return null;
   if (p.per === 'month') return p.amount;
   if (p.per === 'half_month') return p.amount * 2;
   if (p.per === 'year') return Math.round((p.amount / 13) * 100) / 100;
   return null;
};

/** Saved metrics (any shape) carry a usable pay paper. Never throws. Pure. */
export const hasUsablePaper = (metrics: unknown): boolean => {
   const list = metrics && typeof metrics === 'object' ? (metrics as { pay_papers?: unknown }).pay_papers : null;
   return Array.isArray(list) && list.some((p) => !!p && typeof p === 'object' && usablePaper(p as PayPaper));
};

const KIND_WORDS: Record<PayPaper['kind'], string> = {
   coe: 'certificate of employment',
   salary_notice: 'salary notice',
   contract: 'contract',
   payslip: 'payslip'
};
const PER_WORDS: Record<CoePer, string> = { month: 'a month', half_month: 'each half month', year: 'a year', day: 'a day', hour: 'an hour' };

/** One line for the team: "certificate of employment from Sample Office: PHP 23,456 a month (basic pay), file 1". Pure. */
export const paperTeamLine = (p: PayPaper): string => {
   const pay = p.amount != null && p.per ? `: ${p.currency ? `${p.currency} ` : ''}${p.amount.toLocaleString('en-US')} ${PER_WORDS[p.per]}` : '';
   const basis = p.basis === 'unknown' ? '' : ` (${p.basis === 'net' ? 'take-home' : p.basis} pay)`;
   return `${KIND_WORDS[p.kind]}${p.employer ? ` from ${p.employer}` : ''}${pay}${pay ? basis : ''}, file ${p.page}`;
};

/** What coeSalary.ts readCoeSalary gives back (combineCoeReads). */
type Combined = Omit<CoeRead, 'v' | 'doc' | 'model'>;

/** One combined COE read of one page → the summary kept, or null when it is not a pay paper (other / unreadable). Pure. */
export const paperSummary = (page: number, read: Combined | null): PayPaper | null => {
   if (!read || !read.readable || !read.kind || !PAPER_KINDS.has(read.kind)) return null;
   return {
      page,
      kind: read.kind as PayPaper['kind'],
      agreed: read.agreed,
      name_matches: read.name_matches,
      employer: read.employer,
      amount: read.amount,
      currency: read.currency,
      per: read.per,
      basis: read.basis,
      issued_on: read.issued_on,
      effective_on: read.effective_on,
      warnings: read.warnings
   };
};

/** What each page's read came to, for the admin action's dry output (never a name or a figure). */
export type PaperSeen = {
   page: number;
   kind: string | null;
   readable: boolean | null;
   agreed: boolean | null;
   name_matches: boolean | null;
   reads: number | null;
   problem: string | null;
};

/** Reads one file as a COE / salary notice / contract. Injected in tests; defaults to coeSalary.ts readCoeSalary (loaded then). */
export type PaperReader = (key: string, name: string, file: { mime: string; bytes: Uint8Array }, definitions: boolean) => Promise<Combined>;

/**
 * Reads the candidate pages, all at once, under one time budget. Never throws: any failure or the budget running out
 * gives [] (the send is saved exactly as it would have been). `pages` are 1-based into `files`. No key, or no name to
 * hold the paper against (a paper is only theirs when the name matches), reads nothing.
 */
export const readPayPapers = async (
   key: string,
   name: string,
   files: Array<{ mime: string; bytes: Uint8Array }>,
   pages: number[],
   definitions: boolean,
   opts: { reader?: PaperReader; budgetMs?: number; onRead?: (seen: PaperSeen) => void } = {}
): Promise<PayPaper[]> => {
   if (!pages.length || !key || !name.trim()) return [];
   let timer: ReturnType<typeof setTimeout> | undefined;
   const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), opts.budgetMs ?? PAPERS_BUDGET_MS);
   });
   try {
      // A contract counts here too (shown to the team only); the ladder's own reads keep to a COE or salary notice.
      const reader: PaperReader = opts.reader ?? (await shownPaperReader());
      const work = Promise.all(
         pages.map(async (page) => {
            const file = files[page - 1];
            if (!file || file.bytes.length > MAX_PAPER_BYTES) return null;
            let failed: string | null = null;
            const read = await reader(key, name, { mime: file.mime, bytes: file.bytes }, definitions).catch((err) => {
               failed = err instanceof Error ? err.message.slice(0, 120) : String(err);
               console.warn('pay paper read failed', page, failed);
               return null;
            });
            opts.onRead?.({
               page,
               kind: read?.kind ?? null,
               readable: read?.readable ?? null,
               agreed: read?.agreed ?? null,
               name_matches: read?.name_matches ?? null,
               reads: read?.reads ?? null,
               problem: failed ?? read?.problem ?? null
            });
            return paperSummary(page, read);
         })
      );
      const done = await Promise.race([work, timeout]);
      if (!done) {
         console.warn('pay paper read: out of time, nothing kept');
         return [];
      }
      return done.filter((p): p is PayPaper => p != null);
   } catch (err) {
      console.warn('pay paper read failed', err instanceof Error ? err.message.slice(0, 120) : err);
      return [];
   } finally {
      if (timer) clearTimeout(timer);
   }
};

const shownPaperReader = async (): Promise<PaperReader> => {
   const coe = await import('./coeSalary.ts');
   return (key, name, file, definitions) => coe.readCoeSalary(key, name, file, definitions, coe.SHOWN_PAPER_KINDS);
};

/**
 * The pipeline's step (analyseIncomeDocument): the Gemini key, their name as the pipeline knows it (the ID check's
 * name, else what they typed in pre-screening: documentScans.ts loadAccountHolderName), then the reads, all under ONE
 * time budget. Never throws; [] on any failure or when time runs out.
 */
export const payPapersInSend = async (
   svc: SupabaseClient,
   args: {
      userId: string;
      kycName: string | null;
      files: Array<{ mime: string; bytes: Uint8Array }>;
      pages: number[];
      definitions: boolean;
   },
   opts: { reader?: PaperReader; budgetMs?: number; on?: boolean } = {}
): Promise<PayPaper[]> => {
   if (!args.pages.length) return [];
   const budgetMs = opts.budgetMs ?? PAPERS_BUDGET_MS;
   let timer: ReturnType<typeof setTimeout> | undefined;
   const timeout = new Promise<PayPaper[]>((resolve) => {
      timer = setTimeout(() => resolve([]), budgetMs);
   });
   const work = (async () => {
      const started = Date.now();
      // Off until switched on (telegram_bot_settings.income_doc_papers = 'on'): the admin action works either way, so
      // real sends can be read dry before the pipeline does it by itself.
      if (opts.on !== true && !(await papersSwitchOn(svc))) return [];
      const key = await geminiKeyOf(svc);
      if (!key) return [];
      const name = (await loadAccountHolderName(svc, args.userId, args.kycName)) ?? '';
      return readPayPapers(key, name, args.files, args.pages, args.definitions, {
         reader: opts.reader,
         budgetMs: Math.max(1, budgetMs - (Date.now() - started))
      });
   })().catch(() => [] as PayPaper[]);
   try {
      return await Promise.race([work, timeout]);
   } finally {
      if (timer) clearTimeout(timer);
   }
};

export const PAPERS_SWITCH = 'income_doc_papers';
/** The pipeline step's switch: only the exact value 'on' turns it on. Never throws. */
export const papersSwitchOn = async (svc: Pick<SupabaseClient, 'from'>): Promise<boolean> =>
   Promise.resolve(svc.from('telegram_bot_settings').select('value').eq('key', PAPERS_SWITCH).maybeSingle()).then(
      (r: { data: { value?: string | null } | null }) =>
         String(r.data?.value ?? '')
            .trim()
            .toLowerCase() === 'on',
      () => false
   );

/** The Gemini key (DB vault, public.gemini_api_key(), as kyc-cross-check's coe_read), or null. Never throws. */
export const geminiKeyOf = async (svc: Pick<SupabaseClient, 'rpc'>): Promise<string | null> =>
   Promise.resolve(svc.rpc('gemini_api_key')).then(
      (r) => (typeof r.data === 'string' && r.data.trim() ? r.data.trim() : null),
      () => null
   );

const IMAGE_MIME = (mime: string | null | undefined, blobType: string) =>
   mime && (mime === 'application/pdf' || IMAGE.has(mime)) ? mime : blobType;

/**
 * Admin only (kyc-cross-check {"income_doc_papers": id}): the same candidate + read step on a saved send, against its
 * STORED read. dry (the default) = read and show. dry false = writes ONLY metrics.pay_papers on that row (the rest of
 * metrics kept as it is; removed when none is found): no status, score, verdict, message or card. The write reads the
 * row's metrics and writes them back with that one key changed (not an atomic jsonb merge). Never throws.
 */
export const payPapersFor = async (
   svc: SupabaseClient,
   id: string,
   opts: { dry?: boolean; reader?: PaperReader; key?: string | null; definitions?: boolean } = {}
): Promise<{
   id: string;
   dry: boolean;
   pages?: number[];
   papers?: PayPaper[];
   seen?: PaperSeen[];
   saved?: boolean;
   skipped?: string;
   error?: string;
}> => {
   const dry = opts.dry !== false;
   try {
      const { data: row, error } = await svc
         .from('income_documents')
         .select('id, user_id, files, status, extracted, metrics')
         .eq('id', id)
         .maybeSingle();
      if (error) return { id, dry, error: error.message };
      if (!row) return { id, dry, skipped: 'not found' };
      if (row.status !== 'done' || !row.extracted || !row.metrics || typeof row.metrics !== 'object')
         return { id, dry, skipped: `not a finished read (${row.status})` };
      const files = (row.files ?? []) as Array<{ path: string; name?: string; mime?: string }>;
      // Their files as the reader got them (mime as analyseIncomeDocument decides it).
      const loaded: Array<{ mime: string; bytes: Uint8Array }> = [];
      for (const f of files) {
         const { data: blob, error: dlError } = await svc.storage.from('income-docs').download(f.path);
         if (dlError || !blob) return { id, dry, error: `download failed: ${f.path}` };
         loaded.push({ mime: IMAGE_MIME(f.mime, blob.type), bytes: new Uint8Array(await blob.arrayBuffer()) });
      }
      const pages = paperCandidatePages(loaded, row.extracted as Extracted);
      if (!pages.length) return { id, dry, pages, papers: [], skipped: 'no unused page in an all-image history send' };
      const key = opts.key !== undefined ? opts.key : await geminiKeyOf(svc);
      if (!key) return { id, dry, pages, error: 'no Gemini key' };
      const [{ data: kyc }, definitions] = await Promise.all([
         svc
            .from('kyc_identities')
            .select('full_name')
            .eq('user_id', row.user_id)
            .not('full_name', 'is', null)
            .order('session_created_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
         opts.definitions !== undefined ? Promise.resolve(opts.definitions) : loadIncomeDefinitions(svc)
      ]);
      const name = (await loadAccountHolderName(svc, row.user_id, (kyc as { full_name?: string | null } | null)?.full_name ?? null)) ?? '';
      if (!name.trim()) return { id, dry, pages, papers: [], skipped: 'no name to hold the paper against' };
      const seen: PaperSeen[] = [];
      const papers = await readPayPapers(key, name, loaded, pages, definitions, { reader: opts.reader, onRead: (r) => seen.push(r) });
      if (dry) return { id, dry, pages, papers, seen, saved: false };
      const metrics = { ...(row.metrics as Record<string, unknown>) };
      if (papers.length) metrics.pay_papers = papers;
      else if ('pay_papers' in metrics) delete metrics.pay_papers;
      else return { id, dry, pages, papers, saved: false };
      const { error: upError } = await svc.from('income_documents').update({ metrics }).eq('id', id);
      return upError ? { id, dry, pages, papers, saved: false, error: upError.message } : { id, dry, pages, papers, saved: true };
   } catch (err) {
      return { id, dry, error: err instanceof Error ? err.message : String(err) };
   }
};
