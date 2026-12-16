import { accountsOf, currencyOf } from '@/lib/docAccounts';
import { pesos } from '@/lib/evidence/docMeaning';
import { isPayLine, parseScanFacts, type ScanRow, typeLabel } from '@/lib/evidence/teamView';

import { reconcilePayslip } from '../../../../supabase/functions/_shared/payslipMath';
import { unseenDays } from '../../../../supabase/functions/_shared/photoGaps';

// The scorecard's income picture (docs/deductions/README.md): what one person's papers say about their pay, read
// across every paper we hold, not one. A payslip's gross pay split by kind of deduction, the pay seen landing in a
// money history, how many days of history we hold, and what is still missing. Team only and display only: no stored
// number, rule, limit or decision reads it. Built from reads the card already makes (income_documents and the
// document_scans facts): no extra database read. Pure: no I/O, no clock, no React.

export type DeductionType = 'government' | 'loans' | 'attendance' | 'company' | 'unexplained';
export type BarKey = DeductionType | 'left';

export const BAR_LABEL: Record<BarKey, string> = {
   government: 'Government and tax',
   loans: 'Loans and advances',
   attendance: 'Late and absent',
   company: 'Company and savings',
   unexplained: 'Not explained',
   left: 'Left for them'
};

/** The bar's order, left to right: what is taken first, what is left last. */
export const BAR_ORDER: readonly BarKey[] = ['government', 'loans', 'attendance', 'company', 'unexplained', 'left'];

// Loans first: "SSS Loan" and "Pag-IBIG Loan" are loans, not contributions (same order as _shared/scanFacts.ts).
const LOAN =
   /\bloans?\b|\bsal(?:ary)?\.?\s*loan|\bcalamity\b|\bcash\s*adv(?:ance)?\.?|\badvances?\b|(?:^|[^a-z])c\.?\s?\/?\s?a\.?(?:$|[^a-z])|\bvale\b|\bamorti[sz]ation\b|\bamort\.?(?:$|[^a-z])|\bmpl\b|\butang\b|\bpautang\b/i;
const ATTENDANCE =
   /\blate\b|\btard(?:y|iness)\b|\bunder\s?time\b|\babsen(?:t|ce|ces)\b|\bawol\b|\bl\.?w\.?o\.?p\b|(?:^|[^a-z])lop(?:$|[^a-z])|\bleave without pay\b/i;
const SAVINGS = /\bmp2\b|\bsavings?\b|\bshare\b|\bprovident\b/i;
const GOVERNMENT =
   /\bsss\b|\bgsis\b|\bphil\s*health\b|\bphic\b|\bpag[\s-]?ibig\b|\bhdmf\b|\bwithholding\b|\bw[\s/-]?tax\b|\bwht\b|\btax(?:es)?\b|\bbir\b|\bcontributions?\b|\bpremiums?\b|\bgovernment\b|\bgov'?t\b|\bstatutory\b|\bmandatory\b/i;
/** What an employer takes for itself or its plans. Any other label we do not know is "not explained": it may be a lender. */
const COMPANY =
   /\bmeals?\b|\bcanteen\b|\bfood\b|\buniforms?\b|\bid\b|\btools?\b|\bhmo\b|\binsurance\b|\bunion\b|\bdues\b|\bparking\b|\bshuttle\b/i;
/** A printed total read as a line, or the one block that IS the total. */
const TOTAL = /\btotal\b|^deductions?(?:\s*\(.*\))?$/i;
/** Pay, sometimes read as a deduction block. */
const NOT_A_DEDUCTION = /\bde\s?minimis\b|\ballowances?\b/i;

/** A deduction line's kind, by its label; null = not a deduction line at all (a total, or pay). Pure. */
export function deductionType(label: string): DeductionType | null {
   const s = label.trim();
   if (!s || TOTAL.test(s) || NOT_A_DEDUCTION.test(s)) return null;
   if (LOAN.test(s)) return 'loans';
   if (ATTENDANCE.test(s)) return 'attendance';
   if (SAVINGS.test(s)) return 'company';
   if (GOVERNMENT.test(s)) return 'government';
   if (COMPANY.test(s)) return 'company';
   return 'unexplained';
}

/** Money as text: pesos, or a plain number after the code for another currency. Pure. */
export const moneyText = (currency: string, n: number): string =>
   currency === 'PHP' ? pesos(n) : `${currency} ${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const round = (n: number) => Math.round(n * 100) / 100;

/** One payslip read, from either store, in one shape. */
type SlipRead = {
   at: number;
   employer: string | null;
   gross: number | null;
   net: number | null;
   total: number | null;
   period: string | null;
   /** Days the payslip covers, when both dates were read and make sense (1 to 62). */
   periodDays: number | null;
   lines: Array<{ label: string; amount: number }>;
};

export type BarPart = { key: BarKey; label: string; php: number; share: number; lines: Array<{ label: string; php: number }> };

export type PayslipPicture = {
   employer: string | null;
   period: string | null;
   /** Days the payslip covers; null = not read, or the dates make no sense. Under 20 = a half-month payslip. */
   periodDays: number | null;
   gross: number;
   net: number;
   /** Deductions as a share of gross, 0-1. */
   taken: number;
   /** Each kind with money in it, in BAR_ORDER; shares of gross add up to 1. */
   bar: BarPart[];
   /** 'lines' = the kinds are read; 'total' = one total only, so everything taken is "not explained". */
   detail: 'lines' | 'total';
   /** The loan lines by name ("Coop Loan", "Pag-IBIG Loan"). */
   lenders: string[];
};

export type PayLanding = { php: number; date: string | null; text: string; paper: string; named: boolean };
export type HistoryWindow = { days: number; paper: string };
export type MissingItem = { key: string; text: string; why: string };

export type IncomePicture = {
   /** The payslip we read best; null = none, or none that adds up. */
   payslip: PayslipPicture | null;
   /** A payslip was sent but no read of it adds up (net above gross, or gross minus deductions is not net). */
   payslipUnreadable: boolean;
   /** Pay seen arriving in a money history. `named` = the line itself says payroll or salary. */
   landing: PayLanding | null;
   /** The longest money history we hold. */
   history: HistoryWindow | null;
   /** The payslip's net pay is the amount seen landing (within 2%). null = cannot compare. */
   agree: boolean | null;
   missing: MissingItem[];
   /** The papers' currency (PHP unless a paper says otherwise). */
   currency: string;
};

/** An income_documents row, as much of it as the picture reads. */
export type PictureDoc = {
   created_at: string;
   doc_type: string | null;
   verdict?: string | null;
   extracted?: unknown;
   metrics?: unknown;
   flags?: unknown;
   questions?: unknown;
   answers?: unknown;
};

export const HISTORY_TYPES = new Set(['bank_statement', 'gcash_history', 'maya_history']);
/** A history under this many days cannot show a pay cycle (15th and 30th). */
export const HISTORY_ENOUGH_DAYS = 30;
/** From this share of gross, deductions with no kinds read are worth a question (docs/deductions/UNEXPLAINED.md). */
export const HEAVY_SHARE = 0.25;

const cleanLines = (raw: unknown): Array<{ label: string; amount: number }> =>
   list(raw)
      .map(obj)
      .map((x) => ({ label: str(x.label) ?? '', amount: num(x.amount) ?? 0 }))
      .filter((x) => x.label && x.amount > 0);

/** A payslip's days: both dates read, in order, and no longer than two months (a longer one is a misread). */
function slipDays(from: string | null, to: string | null): number | null {
   const a = from ? Date.parse(from) : NaN;
   const b = to ? Date.parse(to) : NaN;
   if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
   const days = Math.round((b - a) / 86_400_000) + 1;
   return days <= 62 ? days : null;
}

function slipFromDoc(doc: PictureDoc): SlipRead | null {
   const ex = obj(doc.extracted);
   const p = ex.payslip && typeof ex.payslip === 'object' ? obj(ex.payslip) : null;
   if (!p) return null;
   const lines = cleanLines(p.deduction_lines);
   const from = str(ex.period_start);
   const to = str(ex.period_end);
   // The same sum the document checks use: tax printed under its own heading is part of what was taken.
   const pay = reconcilePayslip({
      employer: str(p.employer),
      gross_pay: num(p.gross_pay),
      net_pay: num(p.net_pay),
      total_deductions: num(p.total_deductions),
      deduction_sections: cleanLines(p.deduction_sections)
   });
   return {
      at: Date.parse(doc.created_at) || 0,
      employer: pay.employer,
      gross: pay.gross_pay,
      net: pay.net_pay,
      total: pay.total_deductions,
      period: to ?? from,
      periodDays: slipDays(from, to),
      lines: lines.length ? lines : cleanLines(p.deduction_sections)
   };
}

function slipFromScan(scan: ScanRow): SlipRead | null {
   const p = parseScanFacts(scan.facts).payslip;
   if (!p) return null;
   return {
      at: Date.parse(scan.created_at) || 0,
      employer: p.employer,
      gross: p.gross_pay,
      net: p.net_pay,
      total: p.total_deductions,
      period: p.period_end ?? p.period_start,
      periodDays: slipDays(p.period_start, p.period_end),
      lines: p.deductions.filter((d) => d.amount > 0).map((d) => ({ label: d.label, amount: d.amount }))
   };
}

/** Gross, net and what was taken, when the read adds up (within ₱1 or 1% of gross); else null. */
function sums(s: SlipRead): { gross: number; net: number; taken: number } | null {
   const gross = s.gross;
   if (gross == null || gross <= 0) return null;
   const slack = Math.max(1, gross * 0.01);
   const net = s.net ?? (s.total != null ? gross - s.total : null);
   if (net == null || net <= 0 || net > gross + slack) return null;
   const taken = s.total ?? gross - net;
   if (Math.abs(gross - taken - net) > slack) return null;
   return { gross, net: Math.min(net, gross), taken: Math.max(0, gross - Math.min(net, gross)) };
}

function pictureOf(s: SlipRead, ok: { gross: number; net: number; taken: number }): PayslipPicture {
   const byKind = new Map<DeductionType, Array<{ label: string; php: number }>>();
   for (const l of s.lines) {
      const kind = deductionType(l.label);
      if (!kind) continue;
      byKind.set(kind, [...(byKind.get(kind) ?? []), { label: l.label, php: round(l.amount) }]);
   }
   const sumOf = (k: DeductionType) => (byKind.get(k) ?? []).reduce((n, l) => n + l.php, 0);
   let read = [...byKind.keys()].reduce((n, k) => n + sumOf(k), 0);
   const slack = Math.max(1, ok.gross * 0.01);
   // Lines that come to more than was taken (a block read twice) cannot be trusted: show the total only.
   if (read > ok.taken + slack) {
      byKind.clear();
      read = 0;
   }
   const gap = ok.taken - read;
   if (gap > slack) byKind.set('unexplained', [...(byKind.get('unexplained') ?? []), { label: 'No line for it', php: round(gap) }]);
   const named = [...byKind.keys()].some((k) => k !== 'unexplained');
   const part = (key: BarKey, php: number, lines: BarPart['lines']): BarPart => ({
      key,
      label: BAR_LABEL[key],
      php: round(php),
      share: php / ok.gross,
      lines
   });
   const taken = (['government', 'loans', 'attendance', 'company', 'unexplained'] as const)
      .filter((k) => sumOf(k) > 0)
      .map((k) => part(k, sumOf(k), byKind.get(k) ?? []));
   return {
      employer: s.employer,
      period: s.period,
      periodDays: s.periodDays,
      gross: ok.gross,
      net: ok.net,
      taken: ok.taken / ok.gross,
      bar: [...taken, part('left', ok.net, [])],
      detail: named ? 'lines' : 'total',
      lenders: (byKind.get('loans') ?? []).map((l) => l.label)
   };
}

/** The one payslip to draw: a read that adds up, the kinds read before a total only, then the newest. Pure. */
function bestPayslip(reads: SlipRead[]): { payslip: PayslipPicture | null; unreadable: boolean } {
   const good = reads
      .map((s) => ({ s, ok: sums(s) }))
      .filter((x): x is { s: SlipRead; ok: NonNullable<ReturnType<typeof sums>> } => x.ok !== null)
      .map((x) => ({ at: x.s.at, pic: pictureOf(x.s, x.ok) }))
      .sort((a, b) => Number(b.pic.detail === 'lines') - Number(a.pic.detail === 'lines') || b.at - a.at);
   return { payslip: good[0]?.pic ?? null, unreadable: reads.length > 0 && good.length === 0 };
}

/** First day to last, without the days between two photos that no photo shows (photoGaps.ts). */
const daysBetween = (from: string | null, to: string | null, unseen?: unknown): number | null => {
   const a = from ? Date.parse(from) : NaN;
   const b = to ? Date.parse(to) : NaN;
   if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
   const days = Math.round((b - a) / 86_400_000) + 1 - unseenDays(unseen, from as string, to as string);
   // A misread year gives a window of a year or more from one screenshot: not believed.
   return days < 1 || days > 366 ? null : days;
};

function landingOf(docs: PictureDoc[], scans: ScanRow[], reads: Json, currency: string): PayLanding | null {
   const found: Array<PayLanding & { at: number }> = [];
   for (const d of docs) {
      const at = Date.parse(d.created_at) || 0;
      // Two accounts in one send: the pay can land in either one (the other one only in the same currency).
      for (const a of accountsOf(d)) {
         if (!a.doc_type || !HISTORY_TYPES.has(a.doc_type) || (a !== d && currencyOf(a.extracted) !== currencyOf(d.extracted))) continue;
         for (const t of list(obj(a.extracted).transactions).map(obj)) {
            const php = num(t.amount);
            const text = str(t.description) ?? '';
            if (php != null && php > 0 && isPayLine(text)) found.push({ php, date: str(t.date), text, paper: typeLabel(a.doc_type), named: true, at });
         }
      }
      if (!d.doc_type || !HISTORY_TYPES.has(d.doc_type)) continue;
      const paper = typeLabel(d.doc_type);
      const pay = obj(obj(d.metrics).pay);
      const regular = obj(list(obj(d.metrics).regular_deposits)[0]);
      const php = num(pay.amount) ?? num(regular.amount);
      if (php != null && php > 0)
         found.push({
            php,
            date: null,
            text: str(pay.description) ?? str(regular.description) ?? 'A repeating deposit',
            paper,
            named: false,
            at
         });
   }
   for (const s of scans) {
      const f = parseScanFacts(s.facts);
      // A history's biggest deposits: one that says payroll is named pay, like a line in an income document.
      if (s.doc_type && HISTORY_TYPES.has(s.doc_type) && s.readable !== false)
         for (const t of f.top_in)
            if (t.text && isPayLine(t.text))
               found.push({
                  php: t.php,
                  date: t.date,
                  text: t.text,
                  paper: typeLabel(s.doc_type),
                  named: true,
                  at: Date.parse(s.created_at) || 0
               });
      if (!f.pay_sender) continue;
      const top = f.top_in.find((t) => t.sender === f.pay_sender);
      if (top)
         found.push({
            php: top.php,
            date: top.date,
            text: `From ${f.pay_sender}`,
            paper: typeLabel(s.doc_type),
            named: false,
            at: Date.parse(s.created_at) || 0
         });
   }
   // The histories sent at sign-up: the read keeps its biggest deposits.
   for (const slot of ['proof', 'gcash', 'extra']) {
      const r = obj(reads[slot]);
      const type = str(r.doc_type);
      if (r.readable !== true || !type || !HISTORY_TYPES.has(type) || (str(r.currency) ?? currency) !== currency) continue;
      for (const t of list(obj(r.history).largest_in).map(obj)) {
         const php = num(t.php);
         const text = str(t.text);
         if (php != null && php > 0 && isPayLine(text))
            found.push({ php, date: str(t.date), text: text as string, paper: typeLabel(type), named: true, at: 0 });
      }
   }
   // A line that says payroll first, then the bigger amount, then the newer paper.
   found.sort((a, b) => Number(b.named) - Number(a.named) || b.php - a.php || b.at - a.at);
   const best = found[0];
   return best ? { php: best.php, date: best.date, text: best.text, paper: best.paper, named: best.named } : null;
}

function historyOf(
   docs: PictureDoc[],
   statements: Array<{ days_covered?: number | null; source_app?: string | null }>
): HistoryWindow | null {
   const found: HistoryWindow[] = [];
   for (const d of docs) {
      if (!d.doc_type || !HISTORY_TYPES.has(d.doc_type)) continue;
      const ex = obj(d.extracted);
      const days = daysBetween(str(ex.period_start), str(ex.period_end), ex.unseen);
      if (days != null) found.push({ days, paper: typeLabel(d.doc_type) });
   }
   for (const s of statements) {
      if (typeof s.days_covered === 'number' && s.days_covered > 0) found.push({ days: s.days_covered, paper: '30-day money history' });
   }
   return found.sort((a, b) => b.days - a.days)[0] ?? null;
}

/** Was a payslip asked for on one of their papers, and did they answer? */
function payslipAsk(docs: PictureDoc[]): 'asked' | 'answered' | null {
   let asked = false;
   for (const d of docs) {
      const ids = list(d.questions)
         .map(obj)
         .filter((q) => /payslip|pay slip/i.test(str(q.team) ?? str(q.en) ?? ''))
         .map((q) => str(q.id));
      if (!ids.length) continue;
      asked = true;
      if (list(d.answers).some((a) => ids.includes(str(obj(a).id)))) return 'answered';
   }
   return asked ? 'asked' : null;
}

export type PictureInput = {
   /** income_documents rows; null = could not load. Ones asked to send again are left out. */
   docs: PictureDoc[] | null;
   /** document_scans rows (evidenceApi.ts loadScans); null = could not load. */
   scans: ScanRow[] | null;
   statements?: Array<{ days_covered?: number | null; source_app?: string | null }> | null;
   /** The sign-up reads (pre_screenings.intake_reads), for the pay lines in a history sent there. */
   intakeReads?: unknown;
   /** The currency when no paper names one (a payslip known only from scan facts): 'IDR' for Indonesia. Default PHP. */
   currency?: string | null;
};

/** The income picture for one person. null = nothing about income could be loaded. Pure. */
export function buildIncomePicture(input: PictureInput): IncomePicture | null {
   if (input.docs == null && input.scans == null) return null;
   const docs = (input.docs ?? []).filter((d) => d.verdict !== 'resend');
   const scans = input.scans ?? [];
   const currency = docs.map((d) => str(obj(d.extracted).currency)).find(Boolean) ?? input.currency ?? 'PHP';
   const money = (n: number) => moneyText(currency, n);

   const reads = [...docs.map(slipFromDoc), ...scans.map(slipFromScan)].filter((s): s is SlipRead => s !== null);
   const { payslip, unreadable } = bestPayslip(reads);
   const landing = landingOf(docs, scans, obj(input.intakeReads), currency);
   const history = historyOf(docs, input.statements ?? []);
   const agree = payslip && landing ? Math.abs(payslip.net - landing.php) <= Math.max(50, payslip.net * 0.02) || null : null;

   const missing: MissingItem[] = [];
   if (!payslip && !unreadable) {
      const ask = payslipAsk(docs);
      missing.push({
         key: 'payslip',
         text: 'A payslip',
         why:
            ask === 'asked'
               ? 'A question for it was written, no answer yet'
               : ask === 'answered'
                 ? 'Asked, they answered without one'
                 : 'No ask for one on their papers'
      });
   }
   if (unreadable) missing.push({ key: 'payslip_clear', text: 'A payslip we can read', why: 'The one they sent does not add up' });
   if (payslip?.detail === 'total' && payslip.taken > 0.01) {
      missing.push({
         key: 'deduction_lines',
         text: 'What the deductions are for',
         why: `${Math.round(payslip.taken * 100)}% of gross is taken and only the total was read${payslip.taken >= HEAVY_SHARE ? ': worth asking' : ''}`
      });
   } else {
      const gap = payslip?.bar.find((b) => b.key === 'unexplained');
      if (gap)
         missing.push({
            key: 'unexplained',
            text: `What ${money(gap.php)} of deductions is for`,
            why: 'The lines read do not reach the total taken'
         });
   }
   if (!history) missing.push({ key: 'history', text: 'A money history', why: 'No bank or e-wallet history read' });
   else if (history.days < HISTORY_ENOUGH_DAYS) {
      missing.push({
         key: 'history_long',
         text: `A full month of money history`,
         why: `Only ${history.days} day${history.days === 1 ? '' : 's'} shown (${history.paper})`
      });
   }
   if (history && !landing)
      missing.push({ key: 'landing', text: 'Their pay arriving', why: 'No payroll line or repeating deposit in the history' });
   // A deposit we picked that no paper names as pay (a transfer from a person, a repeating cash-in) is a guess, not proof.
   if (landing && !landing.named)
      missing.push({
         key: 'landing_named',
         text: 'Their pay arriving under a pay name',
         why: 'The deposit shown is not named as payroll or salary'
      });

   return { payslip, payslipUnreadable: unreadable, landing, history, agree, missing, currency };
}

// ── The numbers stored for the Users tab's Compare view (public.borrower_scorecards.income) ─────────────────────

/** Numbers only (no names, labels or employers), as of when the card was worked out. Shares are whole percents of gross. */
export type StoredIncome = {
   v: 1;
   /** The papers' currency. Money is only ranked against other PHP rows. */
   currency: string;
   /** Gross and net ON THE PAYSLIP (a half-month or a month: see period_days), not per month. */
   gross: number | null;
   net: number | null;
   /** Left for them, % of gross; null = no payslip that adds up. */
   left: number | null;
   government: number | null;
   loans: number | null;
   attendance: number | null;
   company: number | null;
   unexplained: number | null;
   /** How many loan lines the payslip names. */
   lenders: number;
   /** 'total' = only the total was read: the kinds are null (unknown, never 0) and everything taken is in `unexplained`. */
   detail: 'lines' | 'total' | null;
   /** Days the payslip covers; under 20 = a half-month payslip. null = not read. */
   period_days: number | null;
   landing: number | null;
   landing_named: boolean;
   history_days: number | null;
   /** The keys of what is missing (MissingItem.key). */
   missing: string[];
};

/** The four things about income we can know: a payslip, what its deductions are, the pay landing, a month of history. */
export const INCOME_KNOWN_MAX = 4;

/** The picture as stored numbers. Pure. */
export function incomeNumbers(pic: IncomePicture): StoredIncome {
   const p = pic.payslip;
   const share = (k: DeductionType): number | null => (p ? Math.round((p.bar.find((b) => b.key === k)?.share ?? 0) * 100) : null);
   // Only the total read: what kind each peso is, is not known. null, so nobody ranks as "no loans" on a guess.
   const kind = (k: DeductionType): number | null => (p?.detail === 'lines' ? share(k) : null);
   return {
      v: 1,
      currency: pic.currency,
      gross: p ? Math.round(p.gross) : null,
      net: p ? Math.round(p.net) : null,
      left: p ? Math.round((p.net / p.gross) * 100) : null,
      government: kind('government'),
      loans: kind('loans'),
      attendance: kind('attendance'),
      company: kind('company'),
      unexplained: share('unexplained'),
      lenders: p?.lenders.length ?? 0,
      detail: p?.detail ?? null,
      period_days: p?.periodDays ?? null,
      landing: pic.landing ? Math.round(pic.landing.php) : null,
      landing_named: pic.landing?.named ?? false,
      history_days: pic.history?.days ?? null,
      missing: pic.missing.map((m) => m.key)
   };
}

/** How many of the four income things we know for stored numbers. Pure. */
export function incomeKnown(s: StoredIncome): number {
   return (
      Number(s.gross != null) +
      Number(s.detail === 'lines' && !s.missing.includes('unexplained')) +
      Number(s.landing != null && s.landing_named) +
      Number(s.history_days != null && s.history_days >= HISTORY_ENOUGH_DAYS)
   );
}

/** Stored numbers read back from the database: anything that is not this shape is null (never throws). Pure. */
export function parseStoredIncome(raw: unknown): StoredIncome | null {
   const o = obj(raw);
   if (o.v !== 1) return null;
   const n = (v: unknown) => num(v);
   return {
      v: 1,
      currency: typeof o.currency === 'string' && o.currency ? o.currency : 'PHP',
      gross: n(o.gross),
      net: n(o.net),
      left: n(o.left),
      government: n(o.government),
      loans: n(o.loans),
      attendance: n(o.attendance),
      company: n(o.company),
      unexplained: n(o.unexplained),
      lenders: n(o.lenders) ?? 0,
      detail: o.detail === 'lines' || o.detail === 'total' ? o.detail : null,
      period_days: n(o.period_days),
      landing: n(o.landing),
      landing_named: o.landing_named === true,
      history_days: n(o.history_days),
      missing: list(o.missing).filter((m): m is string => typeof m === 'string')
   };
}

/** Under this many days a payslip is a half-month one: its gross is half a month's, and its deductions can be lopsided. */
export const HALF_MONTH_DAYS = 20;
export const isHalfMonth = (s: StoredIncome): boolean => s.period_days != null && s.period_days < HALF_MONTH_DAYS;
