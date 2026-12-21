// Pay papers found among the pages of a money-history send (income_documents.metrics.pay_papers): a salary notice or
// certificate of employment sent in the same Messenger send as GCash screenshots. Also a pay paper sent ALONE (a COE,
// salary notice or contract by itself: its row has doc_type 'other', no score, and the paper here). The server reads them and saves a
// small summary (supabase/functions/_shared/incomeDocPapers.ts); this is the admin page's copy of its two rules,
// usablePaper and paperMonthly. src cannot import from supabase/functions, so the two copies are kept in step by
// hand: src/test/payPapers.test.ts and supabase/functions/_shared/incomeDocPapers.test.ts test the same cases.
//
// Team only, shown only. No rule, score, limit or decision reads this. Pure: no I/O, no clock.

export type PayPaperKind = 'coe' | 'salary_notice' | 'contract' | 'payslip';
export type PayPaperPer = 'month' | 'half_month' | 'year' | 'day' | 'hour';
export type PayPaperBasis = 'basic' | 'gross' | 'net' | 'unknown';

/** One saved summary (never the holder's name). */
export type PayPaper = {
   page: number;
   kind: PayPaperKind;
   agreed: boolean;
   name_matches: boolean;
   employer: string | null;
   amount: number | null;
   currency: string | null;
   per: PayPaperPer | null;
   basis: PayPaperBasis;
   issued_on: string | null;
   effective_on: string | null;
   warnings: string[];
};

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[]): T | null =>
   typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : null;

const KINDS = ['coe', 'salary_notice', 'contract', 'payslip'] as const;
const PERS = ['month', 'half_month', 'year', 'day', 'hour'] as const;
const BASES = ['basic', 'gross', 'net', 'unknown'] as const;

/** metrics.pay_papers read defensively: anything odd is dropped (never throws). Absent or not a list = []. Pure. */
export function payPapersOf(metrics: unknown): PayPaper[] {
   const list = obj(metrics).pay_papers;
   if (!Array.isArray(list)) return [];
   const out: PayPaper[] = [];
   for (const raw of list) {
      const p = obj(raw);
      const kind = oneOf(p.kind, KINDS);
      const page = num(p.page);
      if (!kind || page == null) continue;
      out.push({
         page,
         kind,
         agreed: p.agreed === true,
         name_matches: p.name_matches === true,
         employer: str(p.employer),
         amount: num(p.amount),
         currency: str(p.currency),
         per: oneOf(p.per, PERS),
         basis: oneOf(p.basis, BASES) ?? 'unknown',
         issued_on: str(p.issued_on),
         effective_on: str(p.effective_on),
         warnings: Array.isArray(p.warnings) ? p.warnings.filter((w): w is string => typeof w === 'string' && !!w.trim()) : []
      });
   }
   return out;
}

/** Can be shown as "says the pay": the reads agreed, it is theirs, a pay figure, its period and currency are printed. Pure. */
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
   (KINDS as readonly string[]).includes(p.kind);

/**
 * The pay for a month, as printed: month as is, half a month ×2, a year ÷13, a day or an hour none. Mirrors
 * app_private.prescreen_coe_monthly_php WITHOUT its ×0.85: shown only, with its basis. Pure.
 */
export const paperMonthly = (p: Pick<PayPaper, 'amount' | 'per'> | null | undefined): number | null => {
   if (!p || p.amount == null || !(p.amount > 0)) return null;
   if (p.per === 'month') return p.amount;
   if (p.per === 'half_month') return p.amount * 2;
   if (p.per === 'year') return Math.round((p.amount / 13) * 100) / 100;
   return null;
};

/** The monthly pay in pesos, for the four parts: PHP papers only for now. Pure. */
export const paperMonthlyPhp = (p: PayPaper): number | null => ((p.currency ?? '').toUpperCase() === 'PHP' ? paperMonthly(p) : null);

export const PAPER_KIND_LABEL: Record<PayPaperKind, string> = {
   salary_notice: 'salary notice',
   coe: 'certificate of employment',
   contract: 'contract',
   payslip: 'payslip'
};

/** Why a paper found in the send could not be used, in plain words; null when it can. Pure. */
export function paperWhyNot(p: PayPaper): string | null {
   if (usablePaper(p)) return null;
   if (!p.name_matches) return 'the name does not match';
   if (p.amount == null || !p.currency) return 'no pay printed';
   if (!p.per) return 'it does not say what period the pay is for';
   // The paper reads agree on a certificate of employment, a salary notice or a contract (coeSalary.ts
   // SHOWN_PAPER_KINDS), never on a payslip: that goes through the payslip reader, sent as its own send.
   if (p.kind === 'payslip') return `a ${PAPER_KIND_LABEL[p.kind]} is not read for pay here yet`;
   return 'the reads did not agree';
}
