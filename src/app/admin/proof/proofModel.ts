import type { BentoTone } from '@/app/admin/bento/Bento';
import { allWorries, paperWorries, type Worry } from '@/app/admin/proof/paperWorries';
import { COE_DAYS, namesEmployer, PAYSLIP_RECENT_DAYS, saysJobEnded } from '@/app/admin/scorecard/answerChecks';
import { buildEmmaChecklist } from '@/app/admin/scorecard/emmaChecklist';
import { buildEvidenceCard, type EvidenceRow } from '@/app/admin/scorecard/evidenceRows';
import { householdMoney } from '@/app/admin/scorecard/householdBudget';
import { doubtInput, withJobDoubt, withSender } from '@/app/admin/scorecard/notAddingUpInput';
import { buildScorecard, claimsFor, type ScorecardIncomeDoc } from '@/app/admin/scorecard/scorecardModel';
import type { EvidenceLoad } from '@/app/admin/user/evidenceApi';
import { idNameOf, profileBand } from '@/app/admin/user/evidenceInput';
import { bestKyc, jobText, kycConflict, verifiedConflict } from '@/app/admin/user/personFacts';
import { landedPays } from '@/app/admin/user/proofOfIncome/proofOfIncomeModel';
import { aboutVsId, bkkDate, type Dossier } from '@/app/admin/user/userDossierModel';
import { PAPER_KIND_LABEL, type PayPaperKind, payPapersOf } from '@/lib/evidence/payPapers';
import { parseScanFacts } from '@/lib/evidence/teamView';
import { payAnswersFrom, paySaid } from '@/lib/payAnswers';

import { notAddingUp, othersScan, payslipNotTheirs, whoseName } from '../../../../supabase/functions/_shared/notAddingUp';

// The three boxes at the top of a person (George, 2026-12-22): their job, their income and who they are, each proven or
// not, with the reason. Team only, display only. Income and identity are worded from what the evidence card and the ID
// check already worked out, so the top of the page never says something else than the rest of it.
//
// Income (George, 2026-12-07): a payslip alone is not proof. Proven = a paper says the pay AND that pay is seen arriving.
// Job: a recent paper in THEIR name that names the employer. It shows where they work, never that the title is right.
// Red (look) is only for what we can show: a stamp in a file, two IDs that differ, a linked account. Something that is not
// where we expect it, or two amounts that differ, is a question for them (ask), in amber.
// "Not proven" is a gap in what we hold, not a doubt about them; a read that failed says so and is never a gap. Pure.

export type ProofKey = 'job' | 'income' | 'identity';
export type ProofState = 'proven' | 'part' | 'look' | 'ask' | 'no' | 'loading' | 'failed';
export type ProofPart = { state: 'yes' | 'no' | 'look' | 'ask' | 'unknown'; title: string; fact: string; worry?: Worry };
export type ProofItem = {
   key: ProofKey;
   label: string;
   /** The job, the pay, the ID: what is proven or not. */
   big: string;
   small: string | null;
   state: ProofState;
   word: string;
   /** One short sentence: why. */
   line: string | null;
   parts: ProofPart[];
   /** What would prove it. */
   todo: string | null;
};

export const PROOF_WORD: Record<ProofState, string> = {
   proven: 'Proven',
   part: 'Partly proven',
   look: 'Does not match',
   ask: 'Ask about it',
   no: 'Not proven yet',
   loading: 'Loading',
   failed: 'Could not load'
};
export const PROOF_TONE: Record<ProofState, BentoTone> = {
   proven: 'good',
   part: 'warn',
   look: 'bad',
   ask: 'warn',
   no: 'plain',
   loading: 'plain',
   failed: 'warn'
};
/** The trouble is with a paper, not between two things they told us. */
const PAPER_LOOK = 'Check the paper';
const LABEL: Record<ProofKey, string> = { job: 'Job', income: 'Income', identity: 'Identity' };

/** A work certificate sent at pre-screening (pre_screenings): what the reader saved, or null when it was never read. */
export type SignUpCertificate = { sentAt: string; read: unknown };

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const DAY = 86_400_000;
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const isDay = (v: unknown): string | null => {
   const s = str(v)?.slice(0, 10);
   return s && Number.isFinite(Date.parse(s)) ? s : null;
};

const item = (key: ProofKey, state: ProofState, over: Partial<ProofItem> = {}): ProofItem => ({
   key,
   label: LABEL[key],
   big: '',
   small: null,
   state,
   word: PROOF_WORD[state],
   line: null,
   parts: [],
   todo: null,
   ...over
});

/** The job as they gave it, without where the answer came from. */
function jobTitle(d: Dossier): { big: string; from: string } | null {
   const text = jobText(d);
   if (!text) return null;
   const from = ' (from pre-screening)';
   return text.endsWith(from) ? { big: text.slice(0, -from.length), from: 'at pre-screening' } : { big: text, from: 'to us' };
}

// ── Identity ─────────────────────────────────────────────────────────────────────────────────────────────────
export function identityProof(d: Dossier, now: number): ProofItem {
   const u = d.user;
   const passed = u.is_didit === 'ACTIVE' || Boolean(u.is_world_id);
   const kyc = bestKyc(d.kyc);
   const on = kyc?.session_created_at ? ` on ${bkkDate(kyc.session_created_at)}` : '';
   const declines = d.kyc_declines.filter((k) => !k.voided_at).length;
   const linked = d.linked_alert && !d.linked_alert.team_cleared_at;
   const about = aboutVsId(d, now);
   // Marked verified, while no check we saved was approved: the pass itself is what is in doubt, so it gets no tick.
   const unbacked = passed && u.is_didit === 'ACTIVE' && Boolean(verifiedConflict(u, d.kyc));
   const conflicts = [kycConflict(d.kyc), unbacked ? null : verifiedConflict(u, d.kyc)].filter((c): c is string => Boolean(c));
   if (about?.mismatches.length) conflicts.push(`They told us: ${about.said}. ${about.mismatches.map(upper).join('. ')}.`);
   const parts: ProofPart[] = [
      unbacked
         ? {
              state: 'look',
              title: 'No approved ID check saved',
              fact: `Marked verified, but the newest check we saved says: ${(d.kyc[0].session_status ?? 'no result').toLowerCase()}${d.kyc[0].session_created_at ? `, ${bkkDate(d.kyc[0].session_created_at)}` : ''}`
           }
         : passed
           ? {
                state: 'yes',
                title: 'ID check passed',
                fact: u.is_world_id && u.is_didit !== 'ACTIVE' ? 'Checked with World ID' : `Their ID and their face, checked by Didit${on}`
             }
           : {
                state: 'no',
                title: 'ID check not passed',
                fact: d.kyc.length ? `Last try: ${(d.kyc[0].session_status ?? 'no result').toLowerCase()}` : 'They have not done it'
             },
      ...(kyc?.full_name
         ? [{ state: passed && !unbacked ? 'yes' : 'unknown', title: 'Name on the ID', fact: kyc.full_name } as const]
         : []),
      ...conflicts.map((fact) => ({ state: 'look', title: 'Does not match', fact }) as const),
      ...(declines
         ? [
              {
                 state: 'look',
                 title: 'Declined before',
                 fact: `An ID check was declined ${declines === 1 ? 'once' : `${declines} times`}`
              } as const
           ]
         : []),
      ...(linked
         ? [{ state: 'look', title: 'Another account', fact: 'Linked to an account we turned down. Nobody has cleared it' } as const]
         : []),
      u.messenger_verified_at
         ? { state: 'yes', title: 'Facebook confirmed', fact: u.facebook_name ?? 'Their own account' }
         : { state: 'no', title: 'Facebook not confirmed', fact: 'It does not change the ID check' }
   ];
   const big = !passed ? 'No ID yet' : u.is_didit === 'ACTIVE' ? (str(kyc?.document_type) ?? 'ID checked') : 'World ID';
   const trouble = parts.filter((p) => p.state === 'look');
   if (!passed) return item('identity', 'no', { big, line: parts[0].fact, parts, todo: 'They finish the ID check in the app.' });
   if (trouble.length)
      return item('identity', 'look', {
         big,
         word: unbacked ? 'Check the ID' : 'ID passed, but look',
         line: trouble[0].title === 'Does not match' ? 'Something about them does not match' : trouble[0].fact,
         parts,
         todo: unbacked ? 'Open their check in Didit before you decide.' : 'Look at the parts marked here before you decide.'
      });
   return item('identity', 'proven', { big, line: `ID and face checked${on}`, parts });
}

// ── Job ──────────────────────────────────────────────────────────────────────────────────────────────────────
type JobPaper = {
   what: string;
   employer: string | null;
   day: string | null;
   /** null = no name on it that we could hold against their ID. */
   whose: 'theirs' | 'other' | null;
   problem: 'ended' | 'flagged' | 'doubt' | 'unread' | null;
   /** What our check found on it, with the evidence. */
   worry?: Worry;
   recentDays: number;
};

function certificatePaper(raw: unknown): JobPaper | null {
   const r = obj(raw);
   const kind = str(r.kind);
   if (!kind || !(kind in PAPER_KIND_LABEL)) return null;
   return {
      what: upper(PAPER_KIND_LABEL[kind as PayPaperKind]),
      employer: str(r.employer),
      day: isDay(r.issued_on) ?? isDay(r.effective_on),
      whose: r.name_matches === true ? 'theirs' : null,
      problem: r.agreed === true ? null : 'unread',
      recentDays: COE_DAYS
   };
}

function jobPapers(
   d: Dossier,
   docs: ScorecardIncomeDoc[],
   evidence: EvidenceLoad,
   certificates: SignUpCertificate[],
   today: string
): JobPaper[] {
   const idName = idNameOf(d);
   const sent = docs.filter((x) => x.decision !== 'declined' && x.verdict !== 'resend');
   const fromDocs = sent.flatMap((x): JobPaper[] => {
      const approved = x.decision === 'approved';
      const worry = paperWorries(x).find((w) => w.code !== 'gambling' && !w.code.startsWith('name_mismatch'));
      // An AI stamp is amber (maybe an enhancer), but the paper still proves nothing until the original is here.
      const flagged = worry?.level === 'red' || worry?.stamped ? 'flagged' : worry && !approved && x.risk === 'red' ? 'doubt' : null;
      const letters = payPapersOf(x.metrics)
         .map(certificatePaper)
         .filter((p): p is JobPaper => p !== null)
         .map(
            (p) =>
               ({
                  ...p,
                  worry: flagged ? worry : undefined,
                  problem: flagged ?? (saysJobEnded(x, today) ? 'ended' : p.problem)
               }) satisfies JobPaper
         );
      if (x.doc_type !== 'payslip') return letters;
      const e = obj(x.extracted);
      const slips = list(e.slips).map(obj);
      const days = [e.period_end, ...slips.map((s) => s.period_end)].map(isDay).filter((v): v is string => v !== null && v <= today);
      return [
         ...letters,
         {
            what: 'Payslip',
            employer: [obj(e.payslip).employer, ...slips.map((s) => s.employer)].map(str).find(namesEmployer) ?? null,
            day: days.sort().at(-1) ?? null,
            whose: approved ? 'theirs' : whoseName(str(e.holder_name), 'payslip', idName),
            problem: flagged,
            worry: flagged ? worry : undefined,
            recentDays: PAYSLIP_RECENT_DAYS
         }
      ];
   });
   const inDocs = new Set(sent.flatMap((x) => list(x.files).map((f) => str(obj(f).path))));
   const fromScans = evidence.scans.flatMap((s): JobPaper[] => {
      const slip = s.doc_type === 'payslip' && !s.paths.some((p) => inDocs.has(p)) ? parseScanFacts(s.facts).payslip : null;
      if (!slip) return [];
      return [
         {
            what: 'Payslip',
            employer: slip.employer,
            day: isDay(slip.period_end),
            whose: othersScan(s, docs, idName) ? 'other' : whoseName(str(obj(s.facts).holder_name), 'payslip', idName),
            problem: null,
            recentDays: PAYSLIP_RECENT_DAYS
         }
      ];
   });
   const fromSignUp = certificates.map(
      (c): JobPaper =>
         certificatePaper(c.read) ?? {
            what: 'Work certificate',
            employer: null,
            day: null,
            whose: null,
            problem: 'unread',
            recentDays: COE_DAYS
         }
   );
   return [...fromDocs, ...fromScans, ...fromSignUp];
}

const gapLine = (x: { p: JobPaper; gap: { why: string } | null }) =>
   `${x.p.what}: ${(x.gap?.why ?? '').replace(/^(It|Our|No|We|The|Another|Sent|Made|A) /, (m) => m.toLowerCase())}`;
const isOld = (p: JobPaper, now: number) => p.day != null && now - Date.parse(p.day) > p.recentDays * DAY;
/** What keeps one paper from proving the job; null = it proves it. */
function paperGap(p: JobPaper, now: number): { state: 'no' | 'look' | 'ask'; why: string } | null {
   if (p.whose === 'other') return { state: 'ask', why: 'It is in another person’s name' };
   if (p.problem === 'flagged') return { state: 'look', why: p.worry?.title ?? 'Our check marked it' };
   if (p.problem === 'doubt') return { state: 'no', why: p.worry?.title ?? 'Our check marked it' };
   if (p.problem === 'ended') return { state: 'ask', why: 'It says the job has ended, or may have' };
   if (p.problem === 'unread') return { state: 'no', why: 'Our reader is not sure of it. A person must look' };
   if (p.whose === null) return { state: 'no', why: 'No name on it that we could match to their ID' };
   if (!namesEmployer(p.employer)) return { state: 'no', why: 'It does not name the employer' };
   if (!p.day) return { state: 'no', why: 'We could not read its date' };
   if (isOld(p, now)) return { state: 'no', why: 'It is too old to show the job they have now' };
   return null;
}
const paperFact = (p: JobPaper) =>
   [namesEmployer(p.employer) ? p.employer : null, p.day ? bkkDate(p.day) : null].filter(Boolean).join(', ');

type Seen = { jobStart: ProofPart | null; business: boolean; salaryLine: string | null; noJob: string | null };
function jobProof(d: Dossier, papers: JobPaper[], seen: Seen, certificatesFailed: boolean, now: number): ProofItem {
   const title = jobTitle(d);
   const judged = papers.map((p) => ({ p, gap: paperGap(p, now) }));
   const good = judged
      .filter((x) => !x.gap)
      .map((x) => x.p)
      .sort((a, b) => (b.day ?? '').localeCompare(a.day ?? ''));
   // One of each: the same payslip can come from two places.
   const once = new Map(judged.map(({ p, gap }) => [`${p.what}|${p.employer}|${p.day}|${gap?.why}`, { p, gap }]));
   const parts: ProofPart[] = [
      title
         ? { state: 'yes', title: `They told us${title.from === 'to us' ? '' : ` ${title.from}`}`, fact: title.big }
         : { state: 'no', title: 'They told us', fact: seen.noJob ?? 'No job on their profile, call sheet or pre-screening' },
      ...[...once.values()].map(({ p, gap }): ProofPart => ({
         state: gap ? gap.state : 'yes',
         title: gap || p.whose !== 'theirs' ? p.what : `${p.what} in their name`,
         fact: [paperFact(p), gap?.why].filter(Boolean).join('. '),
         ...(gap && p.worry ? { worry: p.worry } : {})
      })),
      ...(papers.length
         ? []
         : [{ state: 'no', title: 'A paper from their work', fact: 'No payslip or work certificate on file' } satisfies ProofPart]),
      ...(certificatesFailed
         ? [{ state: 'unknown', title: 'Pre-screening certificate', fact: 'Could not load, so there may be one' } satisfies ProofPart]
         : []),
      ...(seen.salaryLine ? [{ state: 'yes', title: 'Salary in their history', fact: seen.salaryLine } satisfies ProofPart] : []),
      ...(seen.business ? [{ state: 'yes', title: 'Their business', fact: 'They sent photos of it' } satisfies ProofPart] : []),
      ...(seen.jobStart ? [seen.jobStart] : [])
   ];
   const base = { big: title?.big ?? 'No job given', parts };
   if (good.length) {
      const p = good[0];
      const time = seen.jobStart?.state === 'ask';
      return item('job', 'proven', {
         ...base,
         small: p.employer,
         line: time ? 'But how long they worked there does not match' : `${p.what}, ${bkkDate(p.day)}`,
         todo: title ? 'The paper shows where they work. Check that the job they told us fits it.' : null
      });
   }
   const trouble = judged.find((x) => x.gap?.state === 'look') ?? judged.find((x) => x.gap?.state === 'ask');
   if (trouble)
      return item('job', trouble.gap?.state ?? 'ask', {
         ...base,
         word: PAPER_LOOK,
         line: gapLine(trouble),
         todo: 'Open the paper, then ask them about it.'
      });
   const todo = seen.business
      ? 'A photo or video of them at work in it, or their sales.'
      : 'A payslip from the last 4 months, or a work certificate, with their name and the employer on it.';
   const half = judged[0];
   if (half) return item('job', 'part', { ...base, line: gapLine(half), todo });
   if (seen.business || seen.salaryLine)
      return item('job', 'part', {
         ...base,
         line: seen.business ? 'Photos of their business, no paper' : 'Salary lands, but no paper names the work',
         todo
      });
   if (certificatesFailed) return item('job', 'failed', { ...base, line: 'One place we look did not load', todo: null });
   return item('job', 'no', { ...base, line: seen.noJob ?? (title ? 'Only what they told us' : null), todo: seen.noJob ? null : todo });
}

// ── Income ───────────────────────────────────────────────────────────────────────────────────────────────────
const PART_OF: Record<EvidenceRow['state'], ProofPart['state']> = {
   covered: 'yes',
   partly: 'no',
   ask: 'ask',
   found: 'ask',
   missing: 'no',
   not_asked: 'no',
   waiting: 'unknown',
   not_needed: 'unknown'
};
const rowPart = (r: EvidenceRow, title: string): ProofPart => ({
   state: PART_OF[r.state],
   title: `${title}${r.state === 'partly' ? ': partly' : ''}`,
   fact: [r.fact, r.more].filter(Boolean).join('. ')
});

type Pay = { big: string; small: string | null; said: string | null };
type Fit = { state: 'fits' | 'off' | 'not_compared'; text: string };
export function incomeProof(slip: EvidenceRow, landing: EvidenceRow, pay: Pay, fit: Fit, worries: Worry[] = []): ProofItem {
   const paper = rowPart(slip, 'A paper says it');
   const parts: ProofPart[] = [
      ...worries.map((w): ProofPart => ({ state: 'look', title: w.title, fact: '', worry: w })),
      pay.said ? { state: 'yes', title: 'They told us', fact: pay.said } : { state: 'no', title: 'They told us', fact: 'No pay given' },
      // What a doubtful paper says is not a tick.
      worries.length && paper.state === 'yes' ? { ...paper, state: 'unknown' } : paper,
      rowPart(landing, 'The money arrives'),
      { state: fit.state === 'fits' ? 'yes' : fit.state === 'off' ? 'ask' : 'unknown', title: 'The numbers fit', fact: fit.text }
   ];
   const base = { big: pay.big, small: pay.small, parts };
   const has = (r: EvidenceRow) => r.state === 'covered' || r.state === 'partly';
   if (worries.length)
      return item('income', 'look', {
         ...base,
         word: PAPER_LOOK,
         line: worries[0].title,
         todo: 'Look at the paper and ask for the original before you count this pay.'
      });
   if (slip.state === 'ask' || landing.state === 'ask' || fit.state === 'off') {
      const why = fit.state === 'off' ? fit.text : slip.state === 'ask' ? slip.fact : landing.fact;
      return item('income', 'ask', {
         ...base,
         ...(fit.state !== 'off' && slip.state === 'ask' ? { word: PAPER_LOOK } : {}),
         line: why,
         todo: 'Ask them about it before you count this pay.'
      });
   }
   if (slip.state === 'covered' && landing.state === 'covered')
      return item('income', 'proven', { ...base, line: 'A paper says it, and the money arrives' });
   const needs = [
      slip.state === 'covered' || slip.state === 'not_needed' ? null : 'payslips for the whole month',
      landing.state === 'covered' ? null : 'a GCash or bank history where that pay arrives'
   ].filter(Boolean);
   const todo = needs.length ? `${upper(needs.join(', and '))}.` : null;
   // "Waiting" on that card is two things: sent and nobody looked yet, or a check that did not load.
   if (slip.state === 'waiting' && slip.word === 'Not checked')
      return item('income', 'failed', { ...base, word: 'Not checked', line: 'The check of their papers did not load' });
   if (slip.state === 'waiting')
      return item('income', 'part', {
         ...base,
         word: 'Waiting for us',
         line: 'They sent papers. A person must look',
         todo: 'Look at the papers they sent.'
      });
   if (has(slip) || has(landing)) {
      const line = has(slip)
         ? landing.state === 'covered'
            ? 'Pay arrives, but the payslips are not the whole month'
            : 'A payslip, but the pay is not clearly seen arriving'
         : 'Money arrives, but no paper says it is pay';
      return item('income', 'part', { ...base, line, todo });
   }
   return item('income', 'no', { ...base, line: pay.said ? 'Only what they told us' : 'Nothing on file yet', todo });
}

// ── All three ────────────────────────────────────────────────────────────────────────────────────────────────
export type ProofReads = {
   evidence: EvidenceLoad | null;
   /** income_documents rows with their metrics (withMetrics); null = could not load. */
   docs: ScorecardIncomeDoc[] | null;
   /** null = could not load. */
   certificates: SignUpCertificate[] | null;
};

const PAY_FROM = { payslip: 'on the payslip', seen: 'seen arriving', said: 'they told us' } as const;

function jobAndIncome(
   d: Dossier,
   evidence: EvidenceLoad,
   docs: ScorecardIncomeDoc[],
   certificates: SignUpCertificate[] | null,
   now: number
) {
   const dossier = withSender(d, docs);
   const input = { dossier, evidence, incomeDocs: docs, risk: null, aiRead: null, now };
   const card = buildScorecard(input);
   const claims = claimsFor(input);
   const doubts = notAddingUp(doubtInput({ userId: d.user.id, dossier, evidence, docs, risk: null, aiRead: null }, null, [], now));
   const checklist = withJobDoubt(
      buildEmmaChecklist({ dossier, income: card.income, evidenceRows: evidence.rows, checks: { docs, scans: evidence.scans, now } }),
      doubts
   );
   const { rows } = buildEvidenceCard(
      card,
      checklist,
      dossier.user,
      landedPays(docs as Parameters<typeof landedPays>[0]),
      payslipNotTheirs(doubts)
   );
   const row = (key: EvidenceRow['key']) => rows.find((r) => r.key === key) as EvidenceRow;
   const slip = row('payslip');
   const claim = (id: string) => claims.find((c) => c.id === id);

   const start = checklist?.answers.find((a) => a.key === 'jobstart')?.check;
   const land = card.income?.landing;
   const today = new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);
   const job = jobProof(
      d,
      jobPapers(d, docs, evidence, certificates ?? [], today),
      {
         jobStart: start
            ? { state: start.mark === 'not_seen' ? 'ask' : start.mark === 'said' ? 'unknown' : 'yes', title: 'How long', fact: start.text }
            : null,
         business: claim('business')?.status === 'shown',
         salaryLine: land?.named ? `${land.paper}${land.date ? `, ${bkkDate(land.date)}` : ''}` : null,
         noJob: slip.state === 'not_needed' ? upper(slip.fact) : null
      },
      certificates === null,
      now
   );

   const band = profileBand(d as unknown as Parameters<typeof profileBand>[0]);
   const told = d.user.market === 'id' ? null : payAnswersFrom((d.user as { pay_answers?: unknown }).pay_answers);
   const typed = told?.net ?? null;
   const typedText = told ? paySaid(told, 'net') : '';
   const said = typed
      ? [`${typedText} a month received`, band ? `At sign-up: ${band}` : null].filter(Boolean).join('. ')
      : (band ?? claim('pay')?.said ?? null);
   const month = d.user.market === 'id' ? null : (card.household?.payMonth ?? null);
   const from = card.household?.payFrom ?? 'said';
   const off = claim('pay')?.status === 'off' ? claim('pay')?.flags.find((f) => /papers show/.test(f)) : undefined;
   const doubt = doubts.lines.find((l) => l.topic === 'pay')?.text;
   // What they typed next to the month on their own payslip.
   const both = typed && month && from === 'payslip' ? `They typed ${typedText} a month, the payslip shows ${householdMoney(month)}` : null;
   const far = both ? Math.abs((month as number) - (typed as number)) > (month as number) * 0.25 : false;
   const income = incomeProof(
      slip,
      row('landing'),
      month != null
         ? {
              big: householdMoney(month),
              small: `a month, ${PAY_FROM[from]}`,
              said: said ?? (from === 'said' ? `${householdMoney(month)} a month` : null)
           }
         : { big: said ?? 'Pay not known', small: said ? 'a month, they told us' : null, said },
      off || doubt || far
         ? { state: 'off', text: doubt ?? off ?? (both as string) }
         : both
           ? { state: 'fits', text: both }
           : claim('pay')?.status === 'checked'
             ? { state: 'fits', text: 'What they told us fits what the paper says' }
             : { state: 'not_compared', text: 'Not compared yet: we need what they say and a whole month on paper' },
      // Only what is wrong with the paper itself; gambling is about where the money goes.
      allWorries(docs.filter((x) => x.verdict !== 'resend' && x.decision !== 'declined')).filter(
         (w) => (w.level === 'red' || w.stamped) && w.code !== 'gambling'
      )
   );
   return { job, income };
}

/** The three boxes. `d` undefined = still loading, null = could not load; the same for `reads`. Pure. */
export function proofItems(d: Dossier | null | undefined, reads: ProofReads | undefined, now: number): ProofItem[] {
   if (!d) {
      const state = d === undefined ? 'loading' : 'failed';
      return (['job', 'income', 'identity'] as const).map((k) => item(k, state));
   }
   // A surprise in one person's data must never take the page down with it.
   const orFailed = <T>(work: () => T, failed: T): T => {
      try {
         return work();
      } catch {
         return failed;
      }
   };
   const identity = orFailed(() => identityProof(d, now), item('identity', 'failed'));
   // The job is known before anything about it is proven.
   const big = orFailed(() => jobTitle(d)?.big ?? 'No job given', '');
   const without = (state: 'loading' | 'failed') => [item('job', state, { big }), item('income', state), identity];
   if (!reads) return without('loading');
   if (!reads.evidence || !reads.docs) return without('failed');
   const { evidence, docs, certificates } = reads;
   return orFailed(() => {
      const { job, income } = jobAndIncome(d, evidence, docs, certificates, now);
      return [job, income, identity];
   }, without('failed'));
}
