// Evidence spec phase 5: the team's "Evidence" section on /admin/user/:id (src/app/admin/user/EvidenceSection.tsx).
// Everything the section shows that is worked out, worked out here in code (never by an AI):
//   - evidenceReading   how much is shown vs checked ("Shown 4 of 6 · Checked 2"), team only
//   - incomeParts       the four parts of income proof (docMeaning.ts INCOME_DEFINITIONS) and incomeProofLine
//   - under4Months      "said" band or "paper says" months under 4: a note only, never a decision
//   - parseScanFacts    document_scans.facts (supabase/functions/_shared/scanFacts.ts shape), read defensively
//   - pathsOf           which stored files back one claim, so the page can open them
//
// Pure: no I/O, no clock, no browser. Nothing here is shown to a borrower, and no rule, score, limit or decision
// reads it.
import {
   APPS_KEYS,
   type Claim,
   type ClaimsEvidenceRow,
   type ClaimsIncomeDoc,
   type ClaimsStatement,
   type ClaimStatus,
   EVIDENCE_KEYS,
   FOLLOWUP_KEY
} from '@/lib/evidence/claims';
import { docMeaningOf, type IncomeDoc, incomeProofLine, type IncomeStrength, incomeStrength, pesos } from '@/lib/evidence/docMeaning';
import { CLAIM_TEAM_LABEL } from '@/lib/evidence/labels';
import { BANDS, type IntakeAnswers, type IntakeRead, type IntakeReads, usable } from '@/lib/intake/cards';

import { oneTimeLines } from '../../../supabase/functions/_shared/oneTimePay';
import { reconcilePayslip } from '../../../supabase/functions/_shared/payslipMath';

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const obj = (v: unknown): Record<string, unknown> =>
   v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** A claim id as a team label; an id this file does not know yet (a new claim kind) is still shown, humanised. */
export const claimLabel = (id: string): string =>
   (CLAIM_TEAM_LABEL as Record<string, string>)[id] ?? (id.charAt(0).toUpperCase() + id.slice(1)).replace(/_/g, ' ');

// ── How much is shown vs checked ─────────────────────────────────────────────────────────────────────────────
export type EvidenceReading = {
   /** Claims that count for this borrower and are not 'off'. */
   total: number;
   /** shown or checked. */
   shown: number;
   checked: number;
   /** Read, and it does not fit: listed apart, neither missing nor shown. */
   off: number;
   /** One status per counted claim, in claim order (the small bar). */
   segments: Array<{ id: string; status: ClaimStatus }>;
   label: string;
};

/**
 * Team-only strength reading (owner 2026-12-07: a meter is for the team, not borrowers). Only claims that count for
 * this borrower (Claim.counts). A claim that is 'off' counts as neither missing nor shown: it leaves the "of" total
 * and is named apart ("Doesn't fit 1"). Unlike claims.ts completeness(), which counts 'off' as missing. Pure.
 */
export function evidenceReading(claims: Claim[]): EvidenceReading {
   const counted = claims.filter((c) => c.counts);
   const off = counted.filter((c) => c.status === 'off').length;
   const live = counted.filter((c) => c.status !== 'off');
   const shown = live.filter((c) => c.status === 'shown' || c.status === 'checked').length;
   const checked = live.filter((c) => c.status === 'checked').length;
   const label = [`Shown ${shown} of ${live.length}`, `Checked ${checked}`, ...(off ? [`Doesn’t fit ${off}`] : [])].join(' · ');
   return { total: live.length, shown, checked, off, segments: counted.map((c) => ({ id: c.id, status: c.status })), label };
}

// ── document_scans.facts ─────────────────────────────────────────────────────────────────────────────────────
export type DeductionKind = 'tax_contribution' | 'loan_advance' | 'other';
export type ScanFactsView = {
   top_in: Array<{ php: number; date: string | null; sender: string | null; text: string }>;
   cash_in: Array<{ php: number; date: string | null; text: string; via: string | null }>;
   senders: Array<{ sender: string; total_php: number; count: number; months: string[] }>;
   pay_sender: string | null;
   months_with_pay: string[];
   /** Every payslip of a send with several, each with its own deductions; [] = one, or a read from before 2027-01-02. */
   payslips: Array<NonNullable<ScanFactsView['payslip']>>;
   payslip: null | {
      employer: string | null;
      gross_pay: number | null;
      net_pay: number | null;
      /** 13th month and bonuses inside the pay above, not part of a normal month (oneTimePay.ts); [] = none read. */
      one_time_pay: Array<{ label: string; amount: number }>;
      total_deductions: number | null;
      deductions: Array<{ label: string; amount: number; kind: DeductionKind }>;
      hire_date: string | null;
      ytd_gross: number | null;
      period_start: string | null;
      period_end: string | null;
   };
   sss: null | { employer: string | null; months: number; first: string | null; last: string | null };
};

const KINDS: DeductionKind[] = ['tax_contribution', 'loan_advance', 'other'];

const payslipView = (ps: Record<string, unknown>): NonNullable<ScanFactsView['payslip']> => ({
   employer: str(ps.employer),
   gross_pay: num(ps.gross_pay),
   net_pay: num(ps.net_pay),
   one_time_pay: oneTimeLines(
      list(ps.one_time_pay)
         .map(obj)
         .map((l) => ({ label: str(l.label) ?? '', amount: num(l.amount) ?? 0 }))
   ),
   total_deductions: num(ps.total_deductions),
   deductions: list(ps.deductions)
      .map(obj)
      .filter((d) => num(d.amount) != null)
      .map((d) => ({
         label: str(d.label) ?? 'deduction',
         amount: num(d.amount) as number,
         kind: (KINDS as string[]).includes(String(d.kind)) ? (d.kind as DeductionKind) : 'other'
      })),
   hire_date: str(ps.hire_date),
   ytd_gross: num(ps.ytd_gross),
   period_start: str(ps.period_start),
   period_end: str(ps.period_end)
});

/** document_scans.facts as the shape scanFacts.ts writes; anything odd is dropped (never throws). Pure. */
export function parseScanFacts(raw: unknown): ScanFactsView {
   const f = obj(raw);
   const ps = f.payslip && typeof f.payslip === 'object' ? obj(f.payslip) : null;
   const sss = f.sss && typeof f.sss === 'object' ? obj(f.sss) : null;
   return {
      top_in: list(f.top_in)
         .map(obj)
         .filter((r) => num(r.php) != null)
         .map((r) => ({ php: num(r.php) as number, date: str(r.date), sender: str(r.sender), text: str(r.text) ?? '' })),
      cash_in: list(f.cash_in)
         .map(obj)
         .filter((r) => num(r.php) != null)
         .map((r) => ({ php: num(r.php) as number, date: str(r.date), text: str(r.text) ?? '', via: str(r.via) })),
      senders: list(f.senders)
         .map(obj)
         .filter((r) => str(r.sender) && num(r.total_php) != null)
         .map((r) => ({
            sender: str(r.sender) as string,
            total_php: num(r.total_php) as number,
            count: num(r.count) ?? 0,
            months: list(r.months)
               .map(str)
               .filter((m): m is string => m !== null)
         })),
      pay_sender: str(f.pay_sender),
      months_with_pay: list(f.months_with_pay)
         .map(str)
         .filter((m): m is string => m !== null),
      payslip: ps ? payslipView(ps) : null,
      payslips: list(f.payslips).map(obj).map(payslipView),
      sss: sss ? { employer: str(sss.employer), months: num(sss.months) ?? 0, first: str(sss.first), last: str(sss.last) } : null
   };
}

export const DEDUCTION_KIND_LABEL: Record<DeductionKind, string> = {
   tax_contribution: 'Tax and contributions',
   loan_advance: 'Loans and advances (debt)',
   other: 'Other'
};

/** A document_scans row as the page reads it (never `extracted`: up to ~2 MB a row). */
export type ScanRow = {
   id: string;
   origin: string;
   slot: string | null;
   paths: string[];
   doc_type: string | null;
   readable: boolean | null;
   facts: unknown;
   model: string | null;
   created_at: string;
};

/** Does a payslip's gross minus its deductions give its net (within ₱1 or 1% of gross)? null = cannot tell. Pure. */
export function payslipAddsUp(p: ScanFactsView['payslip']): { ok: boolean; text: string } | null {
   if (!p || p.gross_pay == null || p.net_pay == null) return null;
   // Tax printed under its own heading is part of what was taken: the same sum the document checks use.
   const total = reconcilePayslip({
      employer: p.employer,
      gross_pay: p.gross_pay,
      net_pay: p.net_pay,
      total_deductions: p.total_deductions,
      deduction_sections: p.deductions
   }).total_deductions;
   const ded = total ?? (p.deductions.length ? p.deductions.reduce((s, d) => s + d.amount, 0) : null);
   if (ded == null) return null;
   const diff = Math.abs(p.gross_pay - ded - p.net_pay);
   const ok = diff <= Math.max(1, 0.01 * p.gross_pay);
   const sum = `gross ${pesos(p.gross_pay)} − deductions ${pesos(ded)} ${ok ? '=' : '≠'} net ${pesos(p.net_pay)}`;
   return { ok, text: `Payslip: ${sum}` };
}

// ── How long a paper's figure is for ────────────────────────────────────────────────────────────────────────
const DAYS_A_MONTH = 30.4;
/** A paper covering less than this share of a month never has its figure written or compared as a month. */
export const WHOLE_MONTH_SHARE = 0.9;

/**
 * How long a paper covers when it is less than a month ("15 days"), from income_documents.metrics; null = about a
 * month or more, or not known. Payslips already added up to a whole month (pay_month full) are a month. The reader
 * never saves less than a quarter of a month, so that reads "up to 7 days". Pure.
 */
export function partMonth(metrics: unknown): string | null {
   const m = obj(metrics);
   const joined = obj(m.pay_month).status;
   if (joined === 'full') return null;
   const months = num(m.months_covered);
   if (months != null && months > 0 && months < WHOLE_MONTH_SHARE)
      return months <= 0.25 ? 'up to 7 days' : `${Math.round(months * DAYS_A_MONTH)} days`;
   return joined === 'part' ? 'less than a month' : null;
}

/**
 * The one figure a paper shows. pay = its own take-home pay; slip_inside = the pay on a payslip found in a history
 * send (how long it is for is not known); money_in = all money in. `span` = null for a month, else how long it is for.
 */
export type PaperFigure = { amount: number; kind: 'pay' | 'slip_inside' | 'money_in'; span: string | null };

/** The figure on an income document, never a short paper scaled up to a month (monthly_in is). null = none. Pure. */
export function paperFigure(docType: string | null | undefined, metrics: unknown): PaperFigure | null {
   const m = obj(metrics);
   const net = num(m.net_pay) ?? 0;
   const span = partMonth(m);
   if (docMeaningOf(docType ?? 'other').role === 'lands') {
      const slip = net > 0 ? net : (num(m.gross_pay) ?? 0);
      if (slip > 0) return { amount: slip, kind: 'slip_inside', span: null };
   } else if (net > 0) return { amount: net, kind: 'pay', span };
   const moneyIn = num(span ? m.total_in : m.monthly_in) ?? 0;
   return moneyIn > 0 ? { amount: moneyIn, kind: 'money_in', span } : null;
}

const PAYROLL = /\b(payroll|salary|sahod|gaji)\b/i;
/** Money in that is borrowed, not earned: a "salary loan" or "salary advance" deposit is not pay (as LOAN_IN in _shared/incomeDocs.ts). */
const LOAN_IN = /\b(gloan|ggives|gcredit|loan|lending|lender|disbursement|advance)\b/i;
/** A money-in line that itself says payroll or salary (and is not a loan). Pure. */
export const isPayLine = (text: string | null | undefined): boolean => !!text && PAYROLL.test(text) && !LOAN_IN.test(text);

// ── Income: the four parts ──────────────────────────────────────────────────────────────────────────────────
export type IncomePartKey = 'stated' | 'says' | 'lands' | 'adds_up';
export type IncomePart = {
   key: IncomePartKey;
   label: string;
   ok: boolean;
   text: string;
   /** On `lands` only: a line named as pay was found (or the amounts agree), not just a history on file. */
   payFound?: boolean;
};
export type IncomeView = { line: string; parts: IncomePart[]; strength: IncomeStrength; docs: IncomeDoc[] };

const PART_LABEL: Record<IncomePartKey, string> = {
   stated: 'Stated income',
   says: 'A paper that says the pay',
   lands: 'Money seen landing',
   adds_up: 'Numbers add up'
};

/** A history where pay can land (a remittance is family support, not pay). */
const landsPay = (type: string) => type !== 'remittance' && docMeaningOf(type).role === 'lands';
const STATEMENT_TYPE = (app: string | null) => (app === 'gcash' ? 'gcash_history' : app === 'maya' ? 'maya_history' : 'bank_statement');

/** A read's monthly pay, only when it really is a month of PAY (a half-month payslip or "all money in" is not). */
function readMonthly(r: IntakeRead): number | null {
   if (r.pay_halves && !r.pay_halves.full) return null;
   const payday = Object.values(r.payday_php ?? {}).filter((n): n is number => typeof n === 'number' && n > 0);
   if (payday.length) return Math.max(...payday);
   if (r.history && r.pay_source !== 'pay_line') return null;
   return typeof r.monthly_php === 'number' && r.monthly_php > 0 ? r.monthly_php : null;
}

export type IncomeInput = {
   answers?: IntakeAnswers | null;
   reads?: IntakeReads | null;
   scans?: ScanRow[] | null;
   incomeDocs?: ClaimsIncomeDoc[] | null;
   statements?: ClaimsStatement[] | null;
   /** The profile's monthly income figure, when there are no income-question answers. */
   profileMonthly?: number | null;
   /** The income band picked on the profile, as a label ("₱12k–23k"), when there is no figure. Only what they said. */
   profileBand?: string | null;
};

/**
 * The papers read, as docMeaning IncomeDoc entries (type, a MONTHLY pay figure only when it is one, the employer a
 * payslip names, the sender the history pays from), then incomeStrength / incomeProofLine and the four parts in
 * the definitions' words. Code only. Pure.
 */
export function incomeParts(input: IncomeInput): IncomeView {
   const a = input.answers ?? {};
   const reads = input.reads ?? {};
   const scans = input.scans ?? [];
   const factsByPath = new Map<string, ScanFactsView>();
   for (const s of scans) for (const p of s.paths ?? []) if (!factsByPath.has(p)) factsByPath.set(p, parseScanFacts(s.facts));

   const docs: IncomeDoc[] = [];
   const halfOnly: string[] = [];
   const readPaths = new Set<string>();
   // A line named as pay seen in any history. Wording only.
   let payFound = false;
   for (const slot of ['proof', 'gcash', 'extra'] as const) {
      const r = reads[slot];
      if (!r || !usable(r) || !r.doc_type) continue;
      readPaths.add(r.path);
      const facts = factsByPath.get(r.path);
      if (r.pay_halves && !r.pay_halves.full) halfOnly.push(r.pay_halves.need ? `waiting for ${r.pay_halves.need}` : 'one cut-off');
      if (landsPay(r.doc_type) && (r.pay_source === 'pay_line' || (r.history?.largest_in ?? []).some((t) => isPayLine(t.text))))
         payFound = true;
      docs.push({
         type: r.doc_type,
         monthly_php: readMonthly(r),
         employer: facts?.payslip?.employer ?? null,
         sender: facts?.pay_sender ?? null
      });
   }
   // Scans not tied to a read above still tell which kind of paper is on file (no monthly figure: a scan's payslip
   // figures are per cut-off).
   for (const s of scans) {
      if (!s.doc_type || s.readable === false) continue;
      const f = parseScanFacts(s.facts);
      if (landsPay(s.doc_type) && f.top_in.some((t) => isPayLine(t.text))) payFound = true;
      if ((s.paths ?? []).some((p) => readPaths.has(p))) continue;
      docs.push({ type: s.doc_type, monthly_php: null, employer: f.payslip?.employer ?? null, sender: f.pay_sender });
   }
   // A paper with its own wording (a pay paper found in a history send: "salary notice") is named so in the parts.
   const labelOf = new Map<IncomeDoc, string>();
   for (const d of input.incomeDocs ?? [])
      if (d.readable && d.doc_type) {
         const doc: IncomeDoc = { type: d.doc_type, monthly_php: d.monthly_php };
         if (d.label) labelOf.set(doc, d.label);
         if (landsPay(d.doc_type) && d.pay_line) payFound = true;
         docs.push(doc);
      }
   // A statement's money in is ALL money in, not pay: it shows money landing, not how much of it is pay.
   for (const s of input.statements ?? [])
      if (s.status === 'complete' || s.status === 'partial') docs.push({ type: STATEMENT_TYPE(s.source_app), monthly_php: null });

   const read = incomeStrength(docs);
   // "Certificate of employment" in the sentences becomes the paper's own name when every such paper carries one.
   const coeNames = saysNames(
      read.says.filter((t) => t === 'coe'),
      docs,
      labelOf
   ).join(', ');
   const renamed = (s: string) =>
      coeNames && labelOf.size
         ? s.replace(/certificate of employment/gi, (m) => (/^C/.test(m) ? coeNames : coeNames.charAt(0).toLowerCase() + coeNames.slice(1)))
         : s;
   const strength: IncomeStrength = read.gap ? { ...read, gap: renamed(read.gap) } : read;
   const line = renamed(incomeProofLine(read));
   if (strength.level === 'agrees') payFound = true;

   const band = a.band ? BANDS[a.band] : null;
   const stated = band
      ? `${band.label.en} a month`
      : input.profileMonthly && input.profileMonthly > 0
        ? `${pesos(input.profileMonthly)} a month`
        : input.profileBand
          ? `${input.profileBand} a month (only what they said)`
          : null;

   const payslipFacts = scans.map((s) => parseScanFacts(s.facts).payslip).filter((p) => p != null);
   const sums = payslipFacts.map(payslipAddsUp).filter((x): x is { ok: boolean; text: string } => x !== null);
   const badSum = sums.find((x) => !x.ok);
   const payLands = strength.lands.filter((t) => t !== 'remittance');

   let addsUp: IncomePart;
   if (badSum) addsUp = { key: 'adds_up', label: PART_LABEL.adds_up, ok: false, text: badSum.text };
   else if (strength.level === 'agrees')
      addsUp = {
         key: 'adds_up',
         label: PART_LABEL.adds_up,
         ok: !strength.gap,
         text: strength.gap ?? ['The paper and the money landing agree', ...sums.map((x) => x.text)].join('. ')
      };
   else if (halfOnly.length && strength.says.length && payLands.length)
      addsUp = {
         key: 'adds_up',
         label: PART_LABEL.adds_up,
         ok: false,
         text: `Half-month payslip only (${halfOnly[0]}): not compared with a month yet`
      };
   else addsUp = { key: 'adds_up', label: PART_LABEL.adds_up, ok: false, text: strength.gap ?? 'Not compared yet' };

   const parts: IncomePart[] = [
      { key: 'stated', label: PART_LABEL.stated, ok: Boolean(stated), text: stated ?? 'They have not said what they earn' },
      {
         key: 'says',
         label: PART_LABEL.says,
         ok: strength.says.length > 0,
         text: strength.says.length
            ? saysNames(strength.says, docs, labelOf).join(', ')
            : 'No payslip, certificate or platform earnings yet'
      },
      {
         key: 'lands',
         label: PART_LABEL.lands,
         ok: payLands.length > 0,
         payFound,
         text: payLands.length
            ? `${payLands.map(typeLabel).join(', ')}${payFound ? '' : ', no line named as pay'}`
            : strength.lands.length
              ? 'Only a remittance (family support, not pay)'
              : 'Not yet seen landing in an account'
      },
      addsUp
   ];
   return { line, parts, strength, docs };
}

/** The "says" types as names: a type whose papers all carry their own label is named by those labels. Pure. */
function saysNames(types: string[], docs: IncomeDoc[], labelOf: Map<IncomeDoc, string>): string[] {
   const out: string[] = [];
   for (const t of types) {
      const ofType = docs.filter((d) => d.type === t);
      const own = ofType.map((d) => labelOf.get(d)).filter((l): l is string => !!l);
      if (own.length < ofType.length) out.push(typeLabel(t));
      for (const l of own) {
         const name = l.charAt(0).toUpperCase() + l.slice(1);
         if (!out.includes(name)) out.push(name);
      }
   }
   return out;
}

const TYPE_LABEL: Record<string, string> = {
   payslip: 'Payslip',
   coe: 'Certificate of employment',
   gig_earnings: 'Rider or driver earnings',
   seller_payout: 'Shop payout',
   freelance_earnings: 'Freelance earnings',
   gcash_history: 'GCash history',
   maya_history: 'Maya history',
   bank_statement: 'Bank statement',
   sss_contributions: 'SSS record',
   business_permit: 'Business permit',
   remittance: 'Remittance',
   bill: 'Bill',
   other: 'Other paper'
};
/** "gcash_history" → "GCash history"; unknown types humanised. Pure. */
export const typeLabel = (t: string | null | undefined): string =>
   t ? (TYPE_LABEL[t] ?? (t.charAt(0).toUpperCase() + t.slice(1)).replace(/_/g, ' ')) : 'Document';

// ── Job start: under 4 months ───────────────────────────────────────────────────────────────────────────────
export type Under4 = { said: boolean; paper: boolean; paperMonths: number | null; paperDate: string | null };
/** Under 4 months in this work, by what they said (band lt4) or what a paper printed (months < 4). Note only. Pure. */
export function under4Months(rows: ClaimsEvidenceRow[]): Under4 {
   const band = rows.find((r) => r.key === EVIDENCE_KEYS.jobStart);
   const paper = rows.find((r) => r.key === EVIDENCE_KEYS.jobStartPaper);
   const months = num(obj(paper?.value).months);
   const date = str(obj(paper?.value).date);
   return { said: str(obj(band?.value).band) === 'lt4', paper: months != null && months < 4, paperMonths: months, paperDate: date };
}

// ── Files behind a claim ────────────────────────────────────────────────────────────────────────────────────
const ISO = /^\d{4}-\d{2}-\d{2}(T|$)/;
/** A storage path (not a date, a row key or 'signup'). */
export const isStoragePath = (v: unknown): v is string => typeof v === 'string' && v.includes('/') && !ISO.test(v) && !/\s/.test(v);

/**
 * The stored files that back one claim: its document sources' paths, and the `path` its evidence rows carry
 * (follow-up answers and the paper start date point at the read's file). Unique, in order. Pure.
 */
export function pathsOf(claim: Claim, rows: ClaimsEvidenceRow[]): string[] {
   const byKey = new Map(rows.map((r) => [r.key, r]));
   const out: string[] = [];
   const add = (p: unknown) => {
      if (isStoragePath(p) && !out.includes(p)) out.push(p);
   };
   for (const s of claim.sources) {
      if (s.kind === 'evidence_row') {
         const row = (s.ref ? byKey.get(s.ref) : undefined) ?? byKey.get(s.label);
         add(obj(row?.value).path);
      } else add(s.ref);
   }
   for (const r of rows)
      if (r.claim === claim.id && (FOLLOWUP_KEY.test(r.key) || r.key === EVIDENCE_KEYS.jobStartPaper)) add(obj(r.value).path);
   // The apps screen recording, or every screenshot of the apps sent instead.
   const apps = claim.id === 'apps' ? byKey.get(APPS_KEYS.recording) : undefined;
   if (apps) {
      add(obj(apps.value).path);
      for (const p of list(obj(apps.value).paths)) add(p);
   }
   return out;
}

/**
 * Which private bucket a stored file lives in. Sign-up files (a 32-hex pre-screening folder, or an intake / pre-screening
 * scan) are in pre-screenings, proof-request scans in proof-requests, the rest in income-docs: income documents and the
 * files an approved borrower sends from the dashboard cards (<user id>/evidence/<card>-<id>.<ext>). Pure.
 */
export function evidenceBucketOf(path: string, origin?: string | null): 'proof-requests' | 'pre-screenings' | 'income-docs' {
   if (origin === 'proof_request') return 'proof-requests';
   if (/^[0-9a-f]{32}\//.test(path) || origin === 'intake_card' || origin === 'prescreen_grade') return 'pre-screenings';
   return 'income-docs';
}

/** The reader that read a file (document_scans.model), newest first, by path. Pure. */
export function modelsByPath(scans: ScanRow[]): Map<string, string> {
   const out = new Map<string, string>();
   for (const s of [...scans].sort((x, y) => (x.created_at < y.created_at ? 1 : -1)))
      for (const p of s.paths ?? []) if (s.model && !out.has(p)) out.set(p, s.model);
   return out;
}
