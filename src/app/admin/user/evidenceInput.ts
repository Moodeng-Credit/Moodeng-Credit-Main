import { moneyText } from '@/app/admin/scorecard/incomePicture';
import { allRowsOf } from '@/lib/docAccounts';
import type { ClaimsEvidenceRow, ClaimsIncomeDoc, ClaimsInput, ClaimsProofRequest, ClaimsStatement } from '@/lib/evidence/claims';
import { docMeaningOf } from '@/lib/evidence/docMeaning';
import { PAPER_KIND_LABEL, paperMonthlyPhp, payPapersOf, usablePaper } from '@/lib/evidence/payPapers';
import { isPayLine, paperFigure } from '@/lib/evidence/teamView';
import type { IntakeAnswers, IntakeReads } from '@/lib/intake/cards';

import { othersPaper } from '../../../../supabase/functions/_shared/notAddingUp';
import type { MarkedFile } from '../../../../supabase/functions/_shared/photoGambling';
import { saidPay } from '../../../../supabase/functions/_shared/saidPay';

// The Evidence section's raw data (evidenceApi.ts) turned into buildClaims' input. Pure: no I/O, no clock.

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => {
   const n = typeof v === 'string' && v.trim() ? Number(v) : v;
   return typeof n === 'number' && Number.isFinite(n) ? n : null;
};

/** The newest pre-screening's income questions: final answers when sent, else the draft. */
export type EvidencePrescreen = { intake: unknown; draft_intake: unknown; intake_reads: unknown } | null;

/** The dossier fields this needs (admin_user_dossier). */
export type EvidenceDossierPart = {
   user: {
      is_didit: string | null;
      is_world_id: boolean;
      monthly_income?: number | string | null;
      market?: string | null;
      loan_checkin?: unknown;
   };
   income_docs: Array<{
      created_at: string;
      doc_type: string | null;
      metrics: Json | null;
      verdict?: string | null;
      risk?: string | null;
      decision?: string | null;
      /** From the read itself (withReads), not the dossier: its currency, and whether a line in it says payroll. */
      currency?: string | null;
      pay_line?: boolean;
      /** In somebody else's name (withReads): its pay is not their pay, so it carries none here. */
      other_name?: boolean;
   }>;
   kyc?: ReadonlyArray<{ session_status: string | null; full_name: string | null }> | null;
};

/** The name on their approved ID check, the one every paper is held against. Pure. */
export const idNameOf = (d: Pick<EvidenceDossierPart, 'kyc'> | null | undefined): string | null =>
   str(d?.kyc?.find((k) => k.session_status === 'Approved' && str(k.full_name))?.full_name);

/** A paper's figures without the pay on it: what stays is how long it covers and what moved. Pure. */
export const withoutPay = (metrics: Json | null): Json | null => {
   if (!metrics) return metrics;
   const { net_pay: _net, gross_pay: _gross, pay: _pay, pay_month: _month, pay_papers: _papers, ...rest } = metrics;
   return rest;
};

/** The dossier's documents with what only the income_documents rows carry, matched on the instant. Pure. */
export function withReads<D extends EvidenceDossierPart>(
   d: D,
   rows: Array<{ created_at: string; extracted?: unknown }> | null | undefined
): D {
   if (!rows?.length) return d;
   const at = new Map(rows.map((r) => [Date.parse(r.created_at), obj(r.extracted)]));
   const idName = idNameOf(d);
   return {
      ...d,
      income_docs: d.income_docs.map((x) => {
         const ex = at.get(Date.parse(x.created_at));
         if (!ex) return x;
         const lines = allRowsOf(ex);
         if (othersPaper({ doc_type: x.doc_type, decision: x.decision, extracted: ex }, idName))
            return { ...x, currency: str(ex.currency), pay_line: false, other_name: true, metrics: withoutPay(x.metrics) };
         return {
            ...x,
            currency: str(ex.currency),
            pay_line: lines.some((t) => (num(t.amount) ?? 0) > 0 && isPayLine(str(t.description)))
         };
      })
   };
}

/** A statement-step history as read for the page: the claims fields, plus what the account page's proof cards show. */
export type EvidenceStatement = Omit<ClaimsStatement, 'files'> & {
   id?: string;
   /** All money in over the history (not only pay). */
   income_in_php?: number | null;
   submitted_at?: string | null;
   created_at?: string | null;
   /** The files themselves (income-docs bucket), and how a locked PDF was opened: 'typed' = with their password. */
   files?: Array<MarkedFile & { path: string; from?: string | null; to?: string | null }>;
   unlock?: string | null;
   problems?: string[] | null;
};

export type EvidenceRaw = {
   rows: ClaimsEvidenceRow[];
   prescreen: EvidencePrescreen;
   statements: EvidenceStatement[];
   proofRequests: Array<{
      status: string;
      items: Array<{ id: string; label?: string }> | null;
      ai_read?: { worry?: string } | null;
      /** Betting found in the files (_shared/betFind.ts), and who said the send is fine. */
      bet_find?: unknown;
      files?: unknown;
      review?: string | null;
      reviewed_by?: string | null;
      reviewed_at?: string | null;
   }>;
   /** Betting on photos from Messenger that were not proof of income (_shared/receiptBets.ts). */
   receiptBets?: Array<{ bet_find: unknown }>;
   /** Whose betting it looks like (public.bet_whose, _shared/betWhose.ts). */
   betWhose?: unknown;
};

/**
 * An income document's monthly PAY: net pay, or the pay line the reader found (incomeDocs.ts metrics). Never
 * `monthly_in` (all money in, not pay), so a history alone can never make the income line "agree". A payslip for part
 * of a month, or pay in a currency that is not `home`, has no monthly figure: `pay_text` says it as printed. A net pay
 * on a history is a payslip sent in the same file (slipInside), never pay seen landing.
 */
function docPay(x: EvidenceDossierPart['income_docs'][number], home: string): Pick<ClaimsIncomeDoc, 'monthly_php' | 'pay_text'> {
   const currency = (x.currency ?? home).toUpperCase();
   const fig = paperFigure(x.doc_type, x.metrics);
   const pay = fig?.kind === 'pay' ? fig : null;
   const monthly = pay ? (pay.span ? null : pay.amount) : num(obj(obj(x.metrics).pay).monthly);
   if (pay?.span) return { monthly_php: null, pay_text: `${moneyText(currency, pay.amount)} for ${pay.span}` };
   if (monthly == null || !(monthly > 0) || currency === 'PHP') return { monthly_php: currency === home ? monthly : null };
   return { monthly_php: currency === home ? monthly : null, pay_text: `${moneyText(currency, monthly)} a month` };
}

/** A payslip sent inside a history (its net pay is on the history's metrics): its own paper that says the pay. Pure. */
function slipInside(x: EvidenceDossierPart['income_docs'][number], home: string): ClaimsIncomeDoc[] {
   const fig = paperFigure(x.doc_type, x.metrics);
   if (fig?.kind !== 'slip_inside' || !x.doc_type || x.doc_type === 'remittance') return [];
   return [
      {
         doc_type: 'payslip',
         label: `payslip in the ${docMeaningOf(x.doc_type).label}`,
         readable: true,
         // How long it is for is not on the dossier, so it is never compared with a month.
         monthly_php: null,
         pay_text: `${moneyText((x.currency ?? home).toUpperCase(), fig.amount)} on the payslip`,
         set_aside: setAside(x),
         holder_match: null,
         created_at: x.created_at
      }
   ];
}
const setAside = (x: EvidenceDossierPart['income_docs'][number]) => x.verdict === 'resend' || x.decision === 'declined' || x.risk === 'red';

/**
 * A usable pay paper found in a history send (metrics.pay_papers, lib/evidence/payPapers.ts) as its own "says" paper:
 * meaning type `coe`, its label by kind, its monthly pay (PHP only), the same time as the send it came in. Pure.
 */
const papersAsDocs = (x: EvidenceDossierPart['income_docs'][number]): ClaimsIncomeDoc[] =>
   payPapersOf(x.metrics)
      .filter(usablePaper)
      .map((p) => ({
         doc_type: 'coe',
         label: PAPER_KIND_LABEL[p.kind],
         readable: true,
         monthly_php: paperMonthlyPhp(p),
         holder_match: null,
         created_at: x.created_at
      }));

/**
 * buildClaims' input. Identity = the same test as the Truth funnel (Didit active or World ID). `payPapers` (default
 * off): a usable pay paper found in a history send also counts as a paper that says the pay, right after its send.
 * Off for the scorecard (its numbers stay as they are); on for the account page's income parts. Pure.
 */
export function toClaimsInput(d: EvidenceDossierPart, raw: EvidenceRaw, opts: { payPapers?: boolean } = {}): ClaimsInput {
   const ps = raw.prescreen;
   const sent = ps && ps.intake && typeof ps.intake === 'object' ? ps.intake : ps?.draft_intake;
   const answers = obj(sent) as IntakeAnswers;
   const reads = obj(ps?.intake_reads) as IntakeReads;
   const home = d.user.market === 'id' ? 'IDR' : 'PHP';
   const incomeDocs: ClaimsIncomeDoc[] = d.income_docs.flatMap((x) => [
      {
         doc_type: x.doc_type,
         // A document the reader could not type is not readable.
         // One in somebody else's name says nothing about their pay either.
         readable: Boolean(x.doc_type) && x.doc_type !== 'other' && !x.other_name,
         ...docPay(x, home),
         set_aside: setAside(x),
         pay_line: x.pay_line,
         holder_match: null,
         created_at: x.created_at
      },
      ...slipInside(x, home),
      ...(opts.payPapers ? papersAsDocs(x) : [])
   ]);
   const proofRequests: ClaimsProofRequest[] = raw.proofRequests.map((p) => {
      const worry = p.ai_read?.worry;
      return {
         status: p.status,
         item_ids: (p.items ?? []).map((i) => i.id),
         worry: worry === 'none' || worry === 'some' || worry === 'serious' ? worry : null
      };
   });
   return {
      answers,
      reads,
      identityVerified: d.user.is_didit === 'ACTIVE' || Boolean(d.user.is_world_id),
      incomeDocs,
      statements: raw.statements,
      proofRequests,
      evidenceRows: raw.rows
   };
}

export const profileMonthly = (d: EvidenceDossierPart): number | null => num(d.user.monthly_income);

/**
 * The income band they said, as words: their sign-up answer, else the one picked on the profile (users.monthly_income
 * holds a code like "200_400"); null = none, a plain number, or only the band we placed them in (saidPay.ts). Only what
 * they said, never proof. Outside the Philippines the band is in dollars, as picked. Pure.
 */
export function profileBand(d: EvidenceDossierPart): string | null {
   const claim = saidPay(d.user.monthly_income, obj(d.user.loan_checkin).sign_up);
   if (!claim || d.user.market !== 'id' || claim.from === 'sign_up') return claim?.label ?? null;
   const m = /^(?:(under)_(\d+)|(\d+)_(?:(\d+)|plus))$/.exec(String(d.user.monthly_income));
   if (!m) return claim.label;
   return m[1] ? `under $${m[2]}` : m[4] ? `$${m[3]}–${m[4]}` : `$${m[3]}+`;
}

/**
 * What is on file for someone with no evidence rows and no document copies, in one line ("2 income documents, ID
 * passed"); null = nothing at all. Pure.
 */
export function onFileLine(d: EvidenceDossierPart, raw: EvidenceRaw): string | null {
   const n = (count: number, one: string) => (count ? `${count} ${one}${count === 1 ? '' : 's'}` : null);
   const ps = raw.prescreen;
   const sent = raw.statements.filter((s) => s.submitted_at || s.status === 'complete' || s.status === 'partial');
   const answered = [ps?.intake, ps?.draft_intake].some((x) => Object.keys(obj(x)).length > 0);
   const parts = [
      n(d.income_docs.length, 'income document'),
      n(sent.length, 'statement'),
      n(raw.proofRequests.length, 'proof request'),
      answered ? 'sign-up answers' : null,
      d.user.is_didit === 'ACTIVE' || d.user.is_world_id ? 'ID passed' : null
   ].filter(Boolean);
   return parts.length ? parts.join(', ') : null;
}
