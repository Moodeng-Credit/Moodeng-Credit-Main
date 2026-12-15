import type { ClaimsEvidenceRow, ClaimsIncomeDoc, ClaimsInput, ClaimsProofRequest, ClaimsStatement } from '@/lib/evidence/claims';
import { PAPER_KIND_LABEL, paperMonthlyPhp, payPapersOf, usablePaper } from '@/lib/evidence/payPapers';
import type { IntakeAnswers, IntakeReads } from '@/lib/intake/cards';

// The Evidence section's raw data (evidenceApi.ts) turned into buildClaims' input. Pure: no I/O, no clock.

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const num = (v: unknown): number | null => {
   const n = typeof v === 'string' && v.trim() ? Number(v) : v;
   return typeof n === 'number' && Number.isFinite(n) ? n : null;
};

/** The newest pre-screening's income questions: final answers when sent, else the draft. */
export type EvidencePrescreen = { intake: unknown; draft_intake: unknown; intake_reads: unknown } | null;

/** The dossier fields this needs (admin_user_dossier). */
export type EvidenceDossierPart = {
   user: { is_didit: string | null; is_world_id: boolean; monthly_income?: number | string | null };
   income_docs: Array<{ created_at: string; doc_type: string | null; metrics: Json | null }>;
};

/** A statement-step history as read for the page: the claims fields, plus what the account page's proof cards show. */
export type EvidenceStatement = ClaimsStatement & {
   id?: string;
   /** All money in over the history (not only pay). */
   income_in_php?: number | null;
   submitted_at?: string | null;
   created_at?: string | null;
   /** The files themselves (income-docs bucket), and how a locked PDF was opened: 'typed' = with their password. */
   files?: Array<{ path: string; mime?: string | null; from?: string | null; to?: string | null }>;
   unlock?: string | null;
   problems?: string[] | null;
};

export type EvidenceRaw = {
   rows: ClaimsEvidenceRow[];
   prescreen: EvidencePrescreen;
   statements: EvidenceStatement[];
   proofRequests: Array<{ status: string; items: Array<{ id: string }> | null; ai_read?: { worry?: string } | null }>;
};

/**
 * An income document's monthly PAY: net pay, or the pay line the reader found (incomeDocs.ts metrics). Never
 * `monthly_in` (all money in, not pay), so a history alone can never make the income line "agree".
 */
const docMonthly = (m: Json | null): number | null => num(obj(m).net_pay) ?? num(obj(obj(m).pay).monthly);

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
   const incomeDocs: ClaimsIncomeDoc[] = d.income_docs.flatMap((x) => [
      {
         doc_type: x.doc_type,
         // A document the reader could not type is not readable; the dossier carries no name match.
         readable: Boolean(x.doc_type) && x.doc_type !== 'other',
         monthly_php: docMonthly(x.metrics),
         holder_match: null,
         created_at: x.created_at
      },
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
