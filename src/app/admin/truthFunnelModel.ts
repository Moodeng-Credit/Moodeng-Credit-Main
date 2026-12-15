import type { AdminProofRequest, AdminRiskCheck } from '@/app/admin/adminSupabase';
import { moneyText } from '@/app/admin/scorecard/incomePicture';
import { aboutVsId, type Dossier, loanStats } from '@/app/admin/user/userDossierModel';
import { type PaperFigure, paperFigure } from '@/lib/evidence/teamView';

// The truth funnel (call sheet + Admin → Users → a person): what a borrower TOLD us at the top, then each
// benchmark that checks it, weakest to strongest, down to the only one that can't be faked — paying us
// back. Every layer says what we actually have and colours it: proven, to check, red flag, or nothing yet.
// Team only. Pure.
//
// The colours come from the ONE risk check (supabase/functions/_shared/riskVerdict.ts, the 12 checks behind the
// 🟢/🟡/🔴 on the call post and in the Fund window), so the funnel can never disagree with them: each layer takes
// the worst of the checks under it (LAYER_CHECKS) for red and yellow — green still needs evidence of its own —
// and a check no layer claims shows under "Also checked". The
// words on each bar come from admin_user_dossier() + their proof requests. Without the risk check (it failed or
// is switched off) the layers fall back to their own simple reading of the dossier.

export type TruthStatus = 'said' | 'proven' | 'check' | 'flag' | 'none';

export interface TruthStep {
   key: 'said' | 'prescreen' | 'identity' | 'income' | 'call' | 'asked' | 'repaid';
   icon: string;
   label: string;
   status: TruthStatus;
   /** One short line of what we have (or don't). */
   evidence: string;
   /** Why it isn't proven, from the risk checks under it (watch / stop lines). */
   reasons?: string[];
   /** The risk checks this layer is made of. */
   sources?: AdminRiskCheck[];
}

/** Which of the risk check's 12 checks make up each layer. Anything else goes under "Also checked". */
export const LAYER_CHECKS: Partial<Record<TruthStep['key'], string[]>> = {
   prescreen: ['prescreen'],
   identity: ['account', 'identity', 'shared', 'linked_bad', 'linked_new', 'mule', 'device'],
   income: ['income'],
   call: ['call'],
   repaid: ['loans']
};

const RISK_STATUS: Record<AdminRiskCheck['status'], TruthStatus> = { ok: 'proven', watch: 'check', stop: 'flag', none: 'none' };
const WORST: TruthStatus[] = ['flag', 'check', 'proven', 'none'];

/** The worst status among the checks (none only when every one is none). */
export const worstOf = (checks: AdminRiskCheck[]): TruthStatus =>
   WORST.find((w) => checks.some((c) => RISK_STATUS[c.status] === w)) ?? 'none';

export interface TruthSummary {
   proven: number;
   check: number;
   flag: number;
   none: number;
}

type ProofRequestLite = Pick<AdminProofRequest, 'status' | 'created_at' | 'submitted_at' | 'review' | 'ai_read'>;

/** What they said they earn, as pesos a month (low end, high end or null). Bands from the bio + intake forms. */
const CLAIM_PHP: Record<string, { lo: number; hi: number | null; label: string }> = {
   under_200: { lo: 0, hi: 12_000, label: 'under ₱12k' },
   '200_400': { lo: 12_000, hi: 23_000, label: '₱12k–23k' },
   '400_700': { lo: 23_000, hi: 41_000, label: '₱23k–41k' },
   '700_plus': { lo: 41_000, hi: null, label: '₱41k+' },
   under_10k: { lo: 0, hi: 10_000, label: 'under ₱10k' },
   '10_14k': { lo: 10_000, hi: 14_000, label: '₱10k–14k' },
   '14_20k': { lo: 14_000, hi: 20_000, label: '₱14k–20k' },
   '20_25k': { lo: 20_000, hi: 25_000, label: '₱20k–25k' },
   '25k_plus': { lo: 25_000, hi: null, label: '₱25k+' }
};

export const claimedIncome = (v: unknown) => (v == null ? null : (CLAIM_PHP[String(v)] ?? null));

const php = (n: number) => `₱${n >= 1000 ? `${Math.round(n / 1000)}k` : Math.round(n)}`;
const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'Asia/Bangkok', month: 'short', day: 'numeric' });
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

function said(d: Dossier): TruthStep {
   const u = d.user;
   const claim = claimedIncome(u.monthly_income);
   const why = d.access_requests.find((r) => r.reason?.trim())?.reason?.trim();
   const parts = [
      u.profession?.trim(),
      claim ? `${claim.label}/month` : null,
      why ? `for “${why.slice(0, 40)}${why.length > 40 ? '…' : ''}”` : null
   ].filter(Boolean);
   return {
      key: 'said',
      icon: '🗣️',
      label: 'What they told us',
      status: parts.length ? 'said' : 'none',
      evidence: parts.length ? parts.join(' · ') : 'No job or income on their bio'
   };
}

function prescreen(d: Dossier): TruthStep {
   const base = { key: 'prescreen' as const, icon: '🎥', label: 'Recorded answers' };
   const p = d.prescreens[0];
   if (!p) return { ...base, status: 'none', evidence: 'No pre-screening' };
   if (p.status === 'open') return { ...base, status: 'check', evidence: `Started ${shortDate(p.created_at)}, not finished` };
   const flags = (p.flags ?? []).length;
   const bits = [
      p.score != null ? `Score ${p.score}` : null,
      p.team_decision ? `team: ${p.team_decision === 'not_fit' ? 'not a fit' : p.team_decision}` : p.verdict ? `AI: ${p.verdict}` : null,
      flags ? plural(flags, 'flag') : null
   ]
      .filter(Boolean)
      .join(' · ');
   const call = p.team_decision ?? p.verdict;
   const status: TruthStatus = call === 'not_fit' || call === 'weak' ? 'flag' : call === 'good' && !flags ? 'proven' : 'check';
   return { ...base, status, evidence: bits || 'Graded' };
}

function identity(d: Dossier, now: number): TruthStep {
   const base = { key: 'identity' as const, icon: '🪪', label: 'Real person' };
   const u = d.user;
   const id = u.is_didit === 'ACTIVE' || Boolean(u.is_world_id);
   const fb = Boolean(u.messenger_verified_at);
   const linked = d.linked_alert && !d.linked_alert.team_cleared_at;
   const declines = d.kyc_declines.filter((k) => !k.voided_at).length;
   const about = aboutVsId(d, now);
   const have = [id ? 'ID check ✓' : 'ID check not done', fb ? 'Facebook ✓' : 'Facebook not confirmed'];
   if (linked) return { ...base, status: 'flag', evidence: `Linked to another account we turned down · ${have.join(' · ')}` };
   if (declines) return { ...base, status: 'flag', evidence: `ID check declined ${declines}× · ${have.join(' · ')}` };
   if (about?.mismatches.length)
      return { ...base, status: 'check', evidence: `Said ${about.said}, ${about.mismatches.join(', ')} · ${have.join(' · ')}` };
   return { ...base, status: id && fb ? 'proven' : id || fb ? 'check' : 'none', evidence: have.join(' · ') };
}

/**
 * The income document the funnel reads (newest first in, as the dossier lists them): the newest send that wasn't
 * sent back for a redo; a decided one beats an undecided one. Null when there is none (or every send was a redo).
 * Shared with the borrower scorecard. Pure.
 */
export function pickIncomeDoc<T extends { verdict: string | null; decision: string | null }>(docs: T[]): T | null {
   const read = docs.filter((x) => x.verdict !== 'resend');
   return read.find((x) => x.decision) ?? read[0] ?? null;
}

/**
 * What a paper shows, in words: a month as "/mo", anything shorter as money over its days (never scaled up to a
 * month), in the paper's own currency. Pure.
 */
function shownText(f: PaperFigure, currency: string): string {
   const amount = currency === 'PHP' ? `~${php(f.amount)}` : moneyText(currency, f.amount);
   if (f.kind === 'slip_inside') return `a payslip in it says ${amount}`;
   if (!f.span) return `shows ${amount}/mo`;
   return f.kind === 'pay' ? `shows ${amount} for ${f.span}` : `shows ${amount} coming in for ${f.span}`;
}

function income(d: Dossier): TruthStep {
   const base = { key: 'income' as const, icon: '💵', label: 'Income papers' };
   const docs = d.income_docs;
   if (!docs.length) return { ...base, status: 'none', evidence: 'No payslip or statement' };
   const doc = pickIncomeDoc(docs);
   if (!doc) return { ...base, status: 'check', evidence: `${plural(docs.length, 'send')}, all asked to send again` };
   let status: TruthStatus =
      doc.decision === 'declined' || doc.risk === 'red'
         ? 'flag'
         : doc.decision === 'approved' || doc.verdict === 'looks_good'
           ? 'proven'
           : 'check';
   const bits = [
      doc.decision
         ? `team ${doc.decision}`
         : doc.verdict === 'looks_good'
           ? 'AI: looks good'
           : doc.verdict === 'needs_review'
             ? 'needs a look'
             : null,
      doc.risk === 'red' ? '🚨 fraud signs' : null,
      doc.score != null ? `${doc.score}/100` : null
   ];
   // What the paper shows, in its own currency. That is not on the dossier: evidenceInput.ts withReads adds it, and
   // until then no amount is written. Their claim (in pesos) is only compared with a whole month in pesos.
   const claim = claimedIncome(d.user.monthly_income);
   const read = (doc as { currency?: string | null }).currency;
   const currency = read ? read.toUpperCase() : read === null && d.user.market !== 'id' ? 'PHP' : null;
   const shown = paperFigure(doc.doc_type, doc.metrics);
   if (shown && currency) {
      const month = currency === 'PHP' && !shown.span && shown.kind !== 'slip_inside';
      bits.push(`${shownText(shown, currency)}${claim && month ? ` vs said ${claim.label}` : ''}`);
      if (claim && month && claim.lo > 0 && shown.amount < claim.lo * 0.5 && status === 'proven') {
         status = 'check';
         bits.push('well under what they said');
      }
   }
   return { ...base, status, evidence: [plural(docs.length, 'send'), ...bits].filter(Boolean).join(' · ') };
}

function call(d: Dossier, now: number): TruthStep {
   const base = { key: 'call' as const, icon: '📞', label: 'Call' };
   const u = d.user;
   const sheet = d.call_screenings[0];
   const redFlags = sheet?.red_flags?.trim();
   const risk = d.call_transcripts[0]?.risk_level?.toLowerCase();
   const rejected =
      u.loan_access_status === 'rejected'
         ? `rejected${u.loan_access_reject_reason ? `: ${u.loan_access_reject_reason.replace(/_/g, ' ').slice(0, 50)}` : ''}`
         : null;
   // Showed up or not, as the scorecard's call box reads it: a no-show may only be a row (kind 'attended' is not one).
   const rows = d.no_shows ?? [];
   const attended = u.video_call_outcome === 'attended' || Boolean(sheet) || rows.some((n) => n.kind === 'attended');
   if (!attended) {
      if (u.video_call_outcome === 'no_show' || rows.some((n) => n.active && (n.kind ?? 'no_show') === 'no_show'))
         return { ...base, status: 'flag', evidence: ['No-show', rejected].filter(Boolean).join(' · ') };
      const at = u.video_call_starts_at ? Date.parse(u.video_call_starts_at) : NaN;
      if (rejected) return { ...base, status: 'flag', evidence: rejected };
      return {
         ...base,
         status: 'none',
         evidence: !Number.isNaN(at) && at > now ? `Booked ${shortDate(u.video_call_starts_at as string)}` : 'No call yet'
      };
   }
   const bits = [
      sheet?.score != null ? `sheet ${sheet.score}` : null,
      redFlags ? `🚩 ${redFlags.slice(0, 60)}${redFlags.length > 60 ? '…' : ''}` : null,
      risk ? `AI risk ${risk}` : null,
      rejected,
      u.loan_access_status === 'approved' ? 'approved' : null
   ].filter(Boolean);
   const status: TruthStatus = rejected || risk === 'high' ? 'flag' : redFlags || risk === 'medium' ? 'check' : 'proven';
   return { ...base, status, evidence: ['Showed up', ...bits].join(' · ') };
}

function asked(requests: ProofRequestLite[]): TruthStep {
   const base = { key: 'asked' as const, icon: '📎', label: 'Proof we asked for' };
   if (!requests.length) return { ...base, status: 'none', evidence: 'Nothing asked after the call' };
   const back = requests.filter((r) => r.submitted_at);
   const waiting = requests.filter((r) => r.status === 'open' && !r.submitted_at).length;
   if (!back.length) return { ...base, status: 'check', evidence: `Asked ${shortDate(requests[0].created_at)}, nothing back yet` };
   // The team's "looks good" settles a send; the AI's worry only counts on ones nobody has passed.
   const open = back.filter((r) => r.review !== 'ok');
   const worst = open.some((r) => r.ai_read?.worry === 'serious')
      ? 'serious'
      : open.some((r) => r.ai_read?.worry === 'some')
        ? 'some'
        : null;
   const unread = open.filter((r) => !r.ai_read).length;
   const bits = [
      `${back.length} of ${requests.length} sent back`,
      worst === 'serious' ? '🔴 AI worried' : worst === 'some' ? '🟡 AI: check' : null,
      unread ? `${unread} not read yet` : null,
      back.length > open.length ? 'team ✓' : null,
      waiting ? `${waiting} waiting` : null
   ].filter(Boolean);
   const status: TruthStatus = worst === 'serious' ? 'flag' : worst === 'some' || unread ? 'check' : 'proven';
   return { ...base, status, evidence: bits.join(' · ') };
}

function repaid(d: Dossier, now: number): TruthStep {
   const base = { key: 'repaid' as const, icon: '💸', label: 'Paid us back' };
   const s = loanStats(d.loans, now);
   if (!s.count) return { ...base, status: 'none', evidence: 'No loans yet' };
   const bits = [
      `${s.onTime} of ${s.onTime + s.late} on time`,
      s.overdue ? `${s.overdue} overdue` : null,
      s.open ? `${s.open} open` : null,
      s.borrowed ? `$${Math.round(s.borrowed)} lent` : null
   ].filter(Boolean);
   const status: TruthStatus = s.overdue ? 'flag' : s.late ? 'check' : s.onTime ? 'proven' : 'check';
   return { ...base, status, evidence: s.onTime + s.late ? bits.join(' · ') : [`First loan open`, ...bits.slice(1)].join(' · ') };
}

/** The risk check's line when there is no income paper at all (supabase/functions/_shared/riskVerdict.ts). */
export const NO_PROOF_LINE = 'no proof of income anywhere yet';

/**
 * Top (what they said) to bottom (what they did with our money). With `risk` (the live risk checks), each layer
 * takes its colour from the checks under it; `extra` gets the checks no layer claims.
 */
export function truthFunnel(d: Dossier, requests: ProofRequestLite[], now = Date.now(), risk?: AdminRiskCheck[] | null): TruthStep[] {
   const steps = [said(d), prescreen(d), identity(d, now), income(d), call(d, now), asked(requests), repaid(d, now)];
   if (!risk?.length) return steps;
   return steps.map((step) => {
      const keys = LAYER_CHECKS[step.key];
      const sources = keys ? risk.filter((c) => keys.includes(c.key)) : [];
      if (!sources.length) return step;
      const bad = sources.filter((c) => c.status === 'stop' || c.status === 'watch');
      // No papers yet is "Not yet", not something to check.
      if (
         step.key === 'income' &&
         step.status === 'none' &&
         bad.length &&
         bad.every((c) => c.status === 'watch' && c.lines.length > 0 && c.lines.every((l) => l === NO_PROOF_LINE))
      )
         return { ...step, sources };
      const reasons = bad.flatMap((c) => (c.lines.length ? c.lines : [c.title]).map((l) => `${c.status === 'stop' ? '🔴' : '🟡'} ${l}`));
      // Red and yellow come from the risk check, so the funnel never disagrees with the call post or Fund window.
      // Green still needs evidence (no red lines isn't proof); our own red without theirs shows as yellow.
      const rs = worstOf(sources);
      const status: TruthStatus = rs === 'flag' || rs === 'check' ? rs : step.status === 'flag' ? 'check' : step.status;
      return { ...step, status, sources, reasons };
   });
}

/** The risk checks no layer of the funnel is made of (e.g. the AI borrower read), shown under the funnel. */
export const otherChecks = (risk: AdminRiskCheck[] | null | undefined): AdminRiskCheck[] => {
   const claimed = new Set(Object.values(LAYER_CHECKS).flat());
   return (risk ?? []).filter((c) => !claimed.has(c.key));
};

export function truthSummary(steps: TruthStep[]): TruthSummary {
   const out: TruthSummary = { proven: 0, check: 0, flag: 0, none: 0 };
   for (const s of steps) if (s.status !== 'said') out[s.status] += 1;
   return out;
}
