// Evidence record, phase 1: the claims model. One list of 14 claims per borrower, each with ONE status:
//   none    = nothing yet
//   said    = they told us
//   shown   = a readable paper / photo / video is on file
//   checked = read, and it fits what they said
//   off     = read, and it does not fit
// Built from data that already exists (income-question answers and reads, income documents, statements, proof
// requests, the identity check) plus public.borrower_evidence rows (migration 20261207100000) for the new answers
// that have no other home. Later phases pass the data in (sign-up, dashboard cards, the team page).
//
// Pure: no I/O, no clock, no browser. It only DESCRIBES what is on file: no rule, limit, score or decision reads it.
// Undecided rules (under 4 months in this work, gaming, betting apps on the phone) are team flags only and never
// change any other claim. Gaming is never betting.
import { billTotalOf } from '@/lib/evidence/billTotal';
import { stockNote } from '@/lib/evidence/bizStock';
import { docMeaningOf } from '@/lib/evidence/docMeaning';
import { BIZ_TYPES, bizNotes, PERMIT_OPTIONS } from '@/lib/intake/business';
import {
   BANDS,
   bettingRead,
   debtLate,
   doesNotAddUp,
   history30,
   HISTORY_MIN_DAYS,
   historyDays,
   type IntakeAnswers,
   type IntakeRead,
   type IntakeReads,
   isFamily,
   OPTIONS,
   proofIsHistory,
   proofRead,
   readFor,
   saidLowPhp,
   sideNamed,
   usable
} from '@/lib/intake/cards';
import { FOLLOWUP_OPTIONS, SOMETHING_ELSE } from '@/lib/intake/followups';

import { bettingFound, bettingView, type MarkedFile, notCheckedWords } from '../../../supabase/functions/_shared/photoGambling';

export const CLAIM_IDS = [
   'identity',
   'job',
   'job_start',
   'pay',
   'pay_lands',
   'payday',
   'business',
   'side_income',
   'bills',
   'debts',
   'betting',
   'gaming',
   'apps',
   'need'
] as const;
export type ClaimId = (typeof CLAIM_IDS)[number];

export type ClaimStatus = 'none' | 'said' | 'shown' | 'checked' | 'off';

export type ClaimSource = {
   kind: 'answer' | 'document' | 'statement' | 'proof_request' | 'video' | 'identity' | 'evidence_row';
   label: string;
   ref?: string | null;
};

/** Which AI / reader read it, and what it read, in plain words. */
export type ClaimRead = { by: string; summary: string };

export type Claim = {
   id: ClaimId;
   status: ClaimStatus;
   said: string | null;
   sources: ClaimSource[];
   reads: ClaimRead[];
   flags: string[];
   /** This claim applies to this borrower and counts in the completeness meter. */
   counts: boolean;
};

export type ClaimsIncomeDoc = {
   doc_type: string | null;
   /** Team wording when it differs from the type's (a pay paper found in a history send: "salary notice"). Shown only. */
   label?: string | null;
   readable: boolean;
   monthly_php: number | null;
   /** The pay as printed when it is not a month in pesos ("₱9,000 for 15 days"): shown, never compared with what they said. */
   pay_text?: string | null;
   /** Asked to send again, declined by the team, or red-flagged: it never takes the place of a sign-up read. */
   set_aside?: boolean;
   /** A history with a line that says payroll or salary. */
   pay_line?: boolean;
   holder_match: boolean | null;
   created_at: string;
};
export type ClaimsStatement = {
   source_app: string | null;
   status: string;
   days_covered: number | null;
   bet_total_php: number | null;
   bet_names: string[];
   holder_match: boolean | null;
   /** With each photo's gambling mark (photoGambling.ts). Absent = nothing is said about the photos. */
   files?: Array<MarkedFile & { path: string }>;
};
export type ClaimsProofRequest = { status: string; item_ids: string[]; worry: 'none' | 'some' | 'serious' | null };
export type ClaimsEvidenceRow = { claim: ClaimId; key: string; value: Record<string, unknown>; source: string };

/** Everything later phases pass in. Every field may be missing. */
export type ClaimsInput = {
   answers?: IntakeAnswers | null;
   reads?: IntakeReads | null;
   identityVerified?: boolean | null;
   incomeDocs?: ClaimsIncomeDoc[] | null;
   statements?: ClaimsStatement[] | null;
   proofRequests?: ClaimsProofRequest[] | null;
   evidenceRows?: ClaimsEvidenceRow[] | null;
   /** Carried for later phases (approved borrowers' cards); no claim reads it yet. */
   hasFundedLoan?: boolean | null;
   /**
    * When the rows were read (ms since 1970). A server read still pending after PENDING_STALE_MS is shown as failed
    * (settlePending). Missing = no clock: a pending read with a start time is shown as still being read.
    */
   now?: number | null;
};

// ── Server reads still running ──────────────────────────────────────────────────────────────────────────────
// The apps recording read and the business "Something else" video read can outlast the phone's wait, so the server
// writes the team row first as pending ({status: 'pending', started_at} on apps:recording; {ai_read: 'pending',
// started_at} on a business:photo:<slot> video row) and overwrites it when the read finishes. A read that died
// leaves the pending row: after 10 minutes it is shown as failed, with a line for the call.
export const PENDING_STALE_MS = 10 * 60_000;
/** Is a pending read started at `startedAt` dead by `now`? A missing or bad start time = yes. No clock = no. Pure. */
export const pendingStale = (startedAt: unknown, now: number | null | undefined): boolean => {
   const t = typeof startedAt === 'string' ? Date.parse(startedAt) : NaN;
   if (!Number.isFinite(t)) return true;
   return typeof now === 'number' && Number.isFinite(now) && now - t > PENDING_STALE_MS;
};
/** The line for a recording read that never finished (claims flag and call sheet). */
export const APPS_UNREAD_LINE = 'Recording sent but not read: look at it or ask to see the apps on their phone';
/**
 * The rows as the team should see them at `now`: a pending read older than 10 minutes becomes a failed one, marked
 * `unread: true` (apps:recording status 'failed'; a business video's ai_read 'failed'). Other rows unchanged. Pure.
 */
export function settlePending(rows: ClaimsEvidenceRow[], now: number | null | undefined): ClaimsEvidenceRow[] {
   return rows.map((r) => {
      const v = r.value && typeof r.value === 'object' && !Array.isArray(r.value) ? r.value : null;
      if (!v) return r;
      if (r.key === 'apps:recording' && v.status === 'pending' && pendingStale(v.started_at, now))
         return { ...r, value: { ...v, status: 'failed', unread: true } };
      if (r.key.startsWith('business:photo:') && v.ai_read === 'pending' && pendingStale(v.started_at, now))
         return { ...r, value: { ...v, ai_read: 'failed', unread: true } };
      return r;
   });
}

// ── small helpers ───────────────────────────────────────────────────────────────────────────────────
/** ₱12,345 without the runtime's locale (deterministic everywhere). */
const php = (n: number) =>
   `₱${Math.round(n)
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
const optLabel = (list: readonly { id: string; label: { en: string } }[], id: string | undefined | null) =>
   id ? (list.find((x) => x.id === id)?.label.en ?? null) : null;
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter((x): x is string => x !== null) : []);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const obj = (v: unknown): Record<string, unknown> =>
   v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const docLabel = (t: string | null | undefined) => (t ? t.replace(/_/g, ' ') : 'document');
/** Start of the betting claim's line for a name only the AI calls betting; "… checked for gambling" = photos not checked. */
export const MAYBE_BETTING = 'May be betting';
export const PHOTOS_NOT_CHECKED = /couldn[’']t be checked for gambling/;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** A statement step that ended with a file read (complete, or partial = fewer days than asked). */
const statementRead = (s: ClaimsStatement) => s.status === 'complete' || s.status === 'partial';
const rowSource = (r: ClaimsEvidenceRow): ClaimSource => ({ kind: 'evidence_row', label: r.key, ref: r.source });

const claim = (id: ClaimId, counts: boolean, parts: Partial<Omit<Claim, 'id' | 'counts'>> = {}): Claim => ({
   id,
   status: parts.status ?? 'none',
   said: parts.said ?? null,
   sources: parts.sources ?? [],
   reads: parts.reads ?? [],
   flags: parts.flags ?? [],
   counts
});

const readSummary = (r: IntakeRead) =>
   [docLabel(r.doc_type), typeof r.monthly_php === 'number' && r.monthly_php > 0 ? `${php(r.monthly_php)} a month` : null]
      .filter(Boolean)
      .join(' · ');

/** The pay an income document states, in words; null = no figure. */
const docPayText = (d: ClaimsIncomeDoc): string | null =>
   d.pay_text ?? (d.monthly_php != null && d.monthly_php > 0 ? `${php(d.monthly_php)} a month` : null);
const newestOf = (docs: ClaimsIncomeDoc[]) =>
   docs.reduce<ClaimsIncomeDoc | null>((best, d) => (!best || d.created_at > best.created_at ? d : best), null);

// Row keys and shapes written at sign-up by public.evidence_signup_save (migration 20261207120000) and, for a GScore
// read, by the reader itself (supabase/functions/_shared/gscoreRead.ts).
export const EVIDENCE_KEYS = {
   jobStart: 'job_start:band',
   payLands: 'pay_lands:where',
   gcredit: 'debts:gcredit',
   gscore: 'debts:gscore',
   /** A bill read from the approved borrower's dashboard (server-written, supabase/functions/_shared/evidenceCardRead.ts). */
   bill: 'bills:bill',
   seenProof: 'seen:proof',
   /** "This is wrong" on the recap after the statement step (a GCash history): its own row, never the proof's. */
   seenGcash: 'seen:gcash',
   /** A start date printed on a read paper, written by the server (never the phone): {date, months, card, path, doc_type}. */
   jobStartPaper: 'job_start:paper',
   /** "How do you pay it?" under the rent (public.save_rent_how): {via: 'bank' | 'cash', at}. */
   rentVia: 'bills:rent_via',
   /** A rent receipt or agreement the server read (evidenceCardRead.ts card 'rent'): {readable, kind, amount, dated_on, path, …}. */
   rentPaper: 'bills:rent_paper'
} as const;
// The sign-up apps screen recording (migration 20261207180000): apps:recording is written by the server's reader only
// (supabase/functions/_shared/appsRead.ts: {via, status, quality, banks_wallets, lending, betting, games, other_count,
// counts, path | paths, ...}); apps:call by public.evidence_apps_save ({status: 'call', shown_in_call_needed: true}).
export const APPS_KEYS = { recording: 'apps:recording', call: 'apps:call' } as const;
const APPS_GROUP_LABEL: ReadonlyArray<[string, string]> = [
   ['banks_wallets', 'Banks and wallets'],
   ['lending', 'Lending apps'],
   ['betting', 'Betting apps'],
   ['games', 'Games']
];
/** One read line per group (count: names), then the other apps as a count. Team only. */
const appsGroupLines = (v: Record<string, unknown>): ClaimRead[] => {
   const counts = obj(v.counts);
   const lines = APPS_GROUP_LABEL.map(([k, by]) => {
      const names = strList(v[k]);
      const n = num(counts[k]) ?? names.length;
      return { by, summary: n ? `${n}: ${names.join(', ')}` : 'none seen' };
   });
   const other = num(counts.other) ?? num(v.other_count);
   return other ? [...lines, { by: 'Other apps', summary: String(other) }] : lines;
};
// The sign-up business branch (public.evidence_business_save, migration 20261207160000; photos by the server's reader,
// supabase/functions/_shared/bizRead.ts). Each is a key prefix except type and permit.
export const BUSINESS_KEYS = {
   type: 'business:type',
   permit: 'business:permit',
   photo: 'business:photo:',
   ask: 'business:ask:',
   call: 'business:call:'
} as const;
const bizNumbersLine = (v: unknown): string | null => {
   if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
   const parts = Object.entries(v as Record<string, unknown>)
      .filter(([, x]) => x != null && x !== false)
      .map(([k, x]) => `${k} ${Array.isArray(x) ? x.join('/') : String(x)}`);
   return parts.length ? parts.join(', ') : null;
};
/** The "Something else" video: what the video reader saw (team only), or that it is on file for a person. */
const bizVideoLine = (v: Record<string, unknown>): string => {
   const what = str(v.what_it_shows);
   const vr = obj(v.video_read);
   if (v.ai_read === 'failed')
      return v.unread === true ? 'video on file (the video read never finished: look at it)' : 'video on file (the video read failed)';
   if (v.ai_read === 'pending') return 'video on file (the video read is still running)';
   if (v.ai_read === 'not_ok') return `does not show the work (${str(vr.quality) ?? 'not_work'})${what ? `: ${what}` : ''}`;
   if (v.ai_read === 'read' && what)
      return [
         what,
         str(vr.work_kind),
         str(vr.place),
         vr.tools_or_stock_seen === true ? 'tools or stock seen' : null,
         vr.people_or_customers_seen === true ? 'customers seen' : null
      ]
         .filter(Boolean)
         .join(', ');
   return 'video on file';
};
const bizAskLine = (v: Record<string, unknown>): string =>
   [
      typeof v.n === 'number' ? String(v.n) : str(v.v),
      str(v.text),
      typeof v.orders_total === 'number' ? `(photo shows ${php(v.orders_total)} in orders)` : null
   ]
      .filter(Boolean)
      .join(' ');
/**
 * Read-then-ask answers (public.evidence_signup_answer, migration 20261207150000), one row per question, the facts
 * copied by the server from its own saved read: {ask, card, kind, option, php, date, label, path, text?, each_payday?}.
 *   income:sender:<card>:<n>    claim pay
 *   income:cash_in:<card>:<n>   claim pay ("Someone lent it to me": debts)
 *   debts:deduction:<card>:<n>  claim debts
 *   debts:deduction_lump:<card> claim debts
 */
export const FOLLOWUP_KEY = /^(income:sender|income:cash_in|debts:deduction|debts:deduction_lump):/;
const dayText = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const quoted = (v: unknown) => (str(v) ? `"${str(v)}"` : null);
/** What they answered, in plain words for the team: an option's label, or their own words in quotes. */
const followupAnswer = (r: ClaimsEvidenceRow): string => {
   const kind = str(r.value.kind) as keyof typeof FOLLOWUP_OPTIONS | null;
   const option = str(r.value.option);
   if (option === SOMETHING_ELSE.id) return `${SOMETHING_ELSE.label.en}: ${quoted(r.value.text) ?? '""'}`;
   return (kind && FOLLOWUP_OPTIONS[kind] ? optLabel(FOLLOWUP_OPTIONS[kind], option) : null) ?? option ?? 'no answer';
};
/** One read-then-ask row as one team line: the line the read found, then what they answered. */
export const followupLine = (r: ClaimsEvidenceRow): string => {
   const kind = str(r.value.kind);
   const amount = num(r.value.php);
   const peso = amount != null ? php(amount) : 'An amount';
   const date = dayText(r.value.date);
   const label = quoted(r.value.label);
   const answer = followupAnswer(r);
   if (kind === 'sender')
      return `${peso} in${date ? ` on ${date}` : ''}${str(r.value.label) ? ` from ${str(r.value.label)}` : ''}: ${answer}`;
   if (kind === 'cash_in') return `Cash in ${peso}${date ? ` on ${date}` : ''}: ${answer}`;
   if (kind === 'deduct') return `Payslip deduction ${peso} to ${label ?? 'a loan'} each payday. Still paying: ${answer}`;
   const each = num(r.value.each_payday);
   return `Payslip deductions ${peso}, biggest part: ${answer}${each != null ? ` (${php(each)} each payday)` : ''}`;
};
/** A read-then-ask answer that is a debt still being paid (or money lent to them). "It is finished" is not. */
const followupIsDebt = (r: ClaimsEvidenceRow): boolean => {
   const kind = str(r.value.kind);
   const option = str(r.value.option);
   if (kind === 'cash_in') return option === 'lent';
   if (kind === 'deduct') return option === 'ongoing' || option === 'ends_soon';
   if (kind === 'lump') return option === 'loan' || option === 'advance';
   return false;
};
export const JOB_START_BANDS = ['lt4', '4to12', 'gt12'] as const;
export type JobStartBand = (typeof JOB_START_BANDS)[number];
const JOB_START_SAID: Record<JobStartBand, string> = {
   lt4: 'Less than 4 months',
   '4to12': '4 to 12 months',
   gt12: 'More than a year'
};
export const GSCORE_CALL_FLAG = 'Show GScore in the call (screenshot not sent)';
export const GCREDIT_FLAG = 'Uses GCredit or GLoan';
export const SEEN_WRONG_FLAG = 'Said the read of their proof is wrong';
export const SEEN_WRONG_GCASH_FLAG = 'Said the read of their GCash history is wrong';
export const UNDER_4_MONTHS_FLAG = 'Under 4 months in this work';

export const PAY_LANDS = ['gcash', 'maya', 'bank', 'cash'] as const;
export type PayLands = (typeof PAY_LANDS)[number];
const PAY_LANDS_SAID: Record<PayLands, string> = { gcash: 'GCash', maya: 'Maya', bank: 'Bank', cash: 'Cash' };
/** Does a statement from this app back "my pay lands in …"? Bank = any app that is not GCash or Maya. */
const appMatches = (where: PayLands, app: string | null) => {
   if (!app) return false;
   if (where === 'gcash' || where === 'maya') return app === where;
   if (where === 'bank') return app !== 'gcash' && app !== 'maya';
   return false; // cash has no app to match
};

/** Builds all 14 claims, in CLAIM_IDS order. Deterministic. */
export function buildClaims(input: ClaimsInput): Claim[] {
   const a: IntakeAnswers = input.answers ?? {};
   const reads: IntakeReads = input.reads ?? {};
   // Rows and statements come from the database: a jsonb value can be null or not an object, lists can be missing.
   const rows: ClaimsEvidenceRow[] = settlePending(
      (input.evidenceRows ?? []).map((r) => ({
         ...r,
         value: r.value && typeof r.value === 'object' && !Array.isArray(r.value) ? r.value : {}
      })),
      input.now
   );
   const statements: ClaimsStatement[] = (input.statements ?? []).map((s) => ({ ...s, bet_names: strList(s.bet_names) }));
   const row = (key: string) => rows.find((r) => r.key === key);
   const rowsFor = (c: ClaimId) => rows.filter((r) => r.claim === c);

   // Income documents (approved borrowers' uploads): the newest readable one (ISO created_at sorts as text).
   const docs = (input.incomeDocs ?? []).filter((d) => d.readable);
   const newestDoc = newestOf(docs);

   const work = a.work;
   const jobCounts = work !== 'student' && work !== 'none';

   // identity
   const identity = claim(
      'identity',
      true,
      input.identityVerified === true ? { status: 'checked', sources: [{ kind: 'identity', label: 'Identity check passed' }] } : {}
   );

   // job
   const proof = proofRead(a, reads);
   const jobSources: ClaimSource[] = [];
   const jobReads: ClaimRead[] = [];
   const jobFlags: string[] = [];
   const jobSaid = work === 'job' || work === 'sell' || work === 'family' ? optLabel(OPTIONS.work, work) : null;
   if (jobSaid) jobSources.push({ kind: 'answer', label: 'Work answer' });
   if (proof) {
      jobSources.push({ kind: 'document', label: docLabel(proof.doc_type), ref: proof.path });
      jobReads.push({ by: 'Income reader', summary: readSummary(proof) });
   }
   if (newestDoc) {
      jobSources.push({ kind: 'document', label: docLabel(newestDoc.doc_type), ref: newestDoc.created_at });
      jobReads.push({
         by: 'Income document reader',
         summary: [docLabel(newestDoc.doc_type), docPayText(newestDoc)].filter(Boolean).join(' · ')
      });
   }
   // Proof requests after a call: their item ids are free-form, so they are listed without moving the status. A
   // serious AI worry is flagged only while the team has not reviewed the send (as the Truth funnel does).
   for (const pr of input.proofRequests ?? []) {
      if (pr.status !== 'submitted' && pr.status !== 'reviewed') continue;
      const items = Array.isArray(pr.item_ids) ? pr.item_ids.length : 0;
      jobSources.push({ kind: 'proof_request', label: `Proof request (${items} item${items === 1 ? '' : 's'})` });
      if (pr.status === 'submitted' && pr.worry === 'serious') jobFlags.push('Proof request: the AI is worried');
   }
   // "Own" proof: the intake read carries holder_name but no match against the account's name (the interview only
   // knows "own" when it is given that name), so an intake proof alone stays 'shown'. An income document the server
   // matched to their name (holder_match) makes it 'checked'.
   const jobShown = Boolean(proof || newestDoc);
   const jobStatus: ClaimStatus = jobShown ? (newestDoc?.holder_match === true ? 'checked' : 'shown') : jobSaid ? 'said' : 'none';
   const job = claim('job', jobCounts, { status: jobStatus, said: jobSaid, sources: jobSources, reads: jobReads, flags: jobFlags });

   // job_start (evidence row job_start:band {band}); under 4 months is a team flag only, never 'off'.
   const startRow = row(EVIDENCE_KEYS.jobStart);
   const band = str(startRow?.value.band);
   const startBand = (JOB_START_BANDS as readonly string[]).includes(band ?? '') ? (band as JobStartBand) : null;
   // A start date printed on a read paper (server-written): "Paper says" next to what they said. Record only.
   const paperRow = row(EVIDENCE_KEYS.jobStartPaper);
   const paperDate = dayText(paperRow?.value.date);
   const paperMonths = num(paperRow?.value.months);
   const paperReads: ClaimRead[] = paperDate
      ? [
           {
              by: 'Paper says',
              summary: `Started ${paperDate}${paperMonths != null ? ` (${paperMonths} month${paperMonths === 1 ? '' : 's'} before the read)` : ''}`
           }
        ]
      : [];
   const jobStart = claim(
      'job_start',
      jobCounts,
      startRow || paperDate
         ? {
              status: startRow ? 'said' : 'shown',
              said: startBand ? JOB_START_SAID[startBand] : null,
              sources: [...(startRow ? [rowSource(startRow)] : []), ...(paperDate && paperRow ? [rowSource(paperRow)] : [])],
              reads: paperReads,
              flags: startBand === 'lt4' ? [UNDER_4_MONTHS_FLAG] : []
           }
         : {}
   );

   // pay: said = their band; shown = a read monthly figure; checked / off = does it add up (the same test as the
   // income questions).
   const saidBand = a.band ? BANDS[a.band].label.en : null;
   const seenRow = row(EVIDENCE_KEYS.seenProof);
   // An income document that states the pay (a payslip, platform earnings) beats a sign-up wallet history, which only
   // shows money moving. One with a whole month's figure first, then one for part of a month; the newest of each.
   const sayDocs = docs.filter((d) => !d.set_aside && docMeaningOf(d.doc_type ?? 'other').role === 'says' && docPayText(d) !== null);
   const payDoc = newestOf(sayDocs.filter((d) => !d.pay_text)) ?? newestOf(sayDocs);
   // One half-month payslip sent at sign-up is not a month of pay.
   const halves = proof?.pay_halves && !proof.pay_halves.full ? proof.pay_halves : null;
   const proofStates = Boolean(proof) && !halves && docMeaningOf(proof?.doc_type ?? 'other').role === 'says';
   const payProof = proof && (proofStates || !payDoc) ? proof : null;
   // No sign-up read: the newest document, or the payslip sent in the same file when the document has no pay figure.
   const sameFile = newestDoc && !docPayText(newestDoc) ? sayDocs.find((d) => d.created_at === newestDoc.created_at) : undefined;
   const shownDoc = payProof ? null : proof ? payDoc : (sameFile ?? newestDoc);
   /** A whole month of pay in pesos: the only figure compared with what they said. */
   const shownPhp = payProof
      ? halves
         ? null
         : (payProof.monthly_php as number)
      : shownDoc && !shownDoc.pay_text && (shownDoc.monthly_php ?? 0) > 0
        ? shownDoc.monthly_php
        : null;
   const shownText = payProof
      ? halves
         ? `${php(payProof.monthly_php ?? 0)} for ${halves.got.join(' and ') || 'one cut-off'}`
         : `${php(payProof.monthly_php ?? 0)} a month`
      : shownDoc && docPayText(shownDoc);
   const payReads: ClaimRead[] = shownText ? [{ by: payProof ? 'Income reader' : 'Income document reader', summary: shownText }] : [];
   // A figure that is not a peso month is only "shown": it neither fits nor contradicts what they said.
   let payStatus: ClaimStatus = shownText ? 'shown' : saidBand ? 'said' : 'none';
   // "This is wrong" on the read recap at sign-up: a team flag only.
   const payFlags: string[] = str(seenRow?.value.answer) === 'wrong' ? [SEEN_WRONG_FLAG] : [];
   if (shownPhp != null && saidBand) {
      if (doesNotAddUp(saidLowPhp(a), shownPhp)) {
         payStatus = 'off';
         payFlags.push(`Said ${saidBand}, papers show ${php(shownPhp)} a month`);
      } else payStatus = 'checked';
   }
   // Read-then-ask answers about money coming in (who a sender is, where cash put in came from): listed, never scored.
   const payFollowups = rows.filter((r) => r.claim === 'pay' && FOLLOWUP_KEY.test(r.key));
   const pay = claim('pay', jobCounts, {
      status: payStatus,
      said: saidBand,
      sources: [
         ...(saidBand ? [{ kind: 'answer' as const, label: 'Pay answer' }] : []),
         ...payFollowups.map((r) => ({ kind: 'evidence_row' as const, label: followupLine(r), ref: r.key })),
         ...(proof ? [{ kind: 'document' as const, label: docLabel(proof.doc_type), ref: proof.path }] : []),
         ...(shownDoc && shownText
            ? [{ kind: 'document' as const, label: shownDoc.label ?? docLabel(shownDoc.doc_type), ref: shownDoc.created_at }]
            : [])
      ],
      reads: payReads,
      flags: payFlags
   });

   // pay_lands (evidence row pay_lands:where {where}); shown = a money history is on file; checked = a statement from
   // the app they named. Only statements carry the app (source_app); an interview read does not, so it shows only.
   const landsRow = row(EVIDENCE_KEYS.payLands);
   const whereRaw = str(landsRow?.value.where);
   const where = (PAY_LANDS as readonly string[]).includes(whereRaw ?? '') ? (whereRaw as PayLands) : null;
   const gcashRead = readFor(a, reads, 'gcash'); // a read counts only for the file still on the answer
   const historyStatements = statements.filter(statementRead);
   const landsShown = usable(gcashRead) || historyStatements.length > 0;
   const landsMatch = where != null && historyStatements.some((s) => appMatches(where, s.source_app));
   const payLands = claim('pay_lands', jobCounts, {
      status: landsShown ? (landsMatch ? 'checked' : 'shown') : landsRow ? 'said' : 'none',
      said: where ? PAY_LANDS_SAID[where] : null,
      sources: [
         ...(landsRow ? [rowSource(landsRow)] : []),
         ...(usable(gcashRead) && gcashRead
            ? [{ kind: 'document' as const, label: docLabel(gcashRead.doc_type), ref: gcashRead.path }]
            : []),
         ...historyStatements.map((s) => ({ kind: 'statement' as const, label: `${s.source_app ?? 'unknown app'} statement` }))
      ],
      // "This is wrong" on the recap of the GCash history sent at the statement step: a team flag only, next to it.
      flags: str(row(EVIDENCE_KEYS.seenGcash)?.value.answer) === 'wrong' ? [SEEN_WRONG_GCASH_FLAG] : []
   });

   // payday: said = the payday (or family "when") answer; shown = a read that found the paydays or payslip halves.
   const paydaySaid = optLabel(OPTIONS.payday, a.payday) ?? optLabel(OPTIONS.famwhen, a.famwhen);
   const paydayRead = [readFor(a, reads, 'proof'), gcashRead].find(
      (r) => usable(r) && r && ((r.payday_php && Object.keys(r.payday_php).length > 0) || r.pay_halves)
   );
   const payday = claim('payday', work === 'job', {
      status: paydayRead ? 'shown' : paydaySaid ? 'said' : 'none',
      said: paydaySaid,
      sources: [
         ...(paydaySaid ? [{ kind: 'answer' as const, label: 'Payday answer' }] : []),
         ...(paydayRead ? [{ kind: 'document' as const, label: docLabel(paydayRead.doc_type), ref: paydayRead.path }] : [])
      ],
      reads: paydayRead?.pay_halves
         ? [{ by: 'Income reader', summary: `Payslips for ${paydayRead.pay_halves.got.join(', ') || 'one cut-off'}` }]
         : []
   });

   // business (sign-up business branch, src/lib/intake/business.ts; rows from public.evidence_business_save and, for a
   // photo, the server's reader): counts when they sell / freelance or picked a kind of business; shown = a photo was
   // read as what the card asked for. The story checks (bizNotes) are team notes; 2× apart is a flag. Never a decision.
   const bizRow = row(BUSINESS_KEYS.type);
   const bizType = str(bizRow?.value.type);
   const bizPhotos = rows.filter((r) => r.key.startsWith(BUSINESS_KEYS.photo));
   const bizShown = bizPhotos.filter((r) => r.value.status === 'read' && r.value.matches_ask === true);
   const bizAsks = rows.filter((r) => r.key.startsWith(BUSINESS_KEYS.ask));
   const bizCalls = rows.filter((r) => r.key.startsWith(BUSINESS_KEYS.call));
   const bizPermit = str(row(BUSINESS_KEYS.permit)?.value.permit);
   const bizSaid = (bizType ? optLabel(BIZ_TYPES, bizType) : null) ?? (work === 'sell' && !bizRow ? optLabel(OPTIONS.work, 'sell') : null);
   // What they said they make a month: sales when they sell, else the side income amount.
   const bizSaidPhp =
      work === 'sell' && typeof a.sales === 'number' ? a.sales : sideNamed(a, reads) && typeof a.side?.amount === 'number' ? a.side.amount : null;
   const bizNoteList = bizType
      ? [
           ...bizNotes({
              type: bizType,
              photos: bizPhotos.map((r) => ({
                 photo: str(r.value.photo) ?? '',
                 matches_ask: r.value.matches_ask === true,
                 read_on: str(r.value.read_on),
                 numbers: r.value.numbers && typeof r.value.numbers === 'object' ? (r.value.numbers as Record<string, unknown>) : {}
              })),
              asks: Object.fromEntries(
                 bizAsks.map((r) => [r.key.slice(BUSINESS_KEYS.ask.length), r.value as { v?: unknown; n?: unknown }])
              ),
              saidPhp: bizSaidPhp,
              saidWhat: work === 'sell' ? 'said sales a month' : 'said side income a month'
           }),
           // Near-empty shelves vs high sales (src/lib/evidence/bizStock.ts): a team note only, never a decision.
           ...stockNote({
              photos: bizPhotos.map((r) => ({
                 photo: str(r.value.photo) ?? '',
                 matches_ask: r.value.matches_ask === true,
                 stock_level: str(r.value.stock_level),
                 numbers: obj(r.value.numbers)
              })),
              saidPhp: bizSaidPhp,
              // The band is their income only when the business is their work (a job-holder's band is their salary).
              band: work === 'sell' && a.band ? BANDS[a.band] : null
           })
        ]
      : [];
   const business = claim('business', work === 'sell' || Boolean(bizRow), {
      status: bizShown.length ? 'shown' : bizRow || bizSaid ? 'said' : 'none',
      said: bizSaid,
      sources: [
         ...(bizRow ? [rowSource(bizRow)] : work === 'sell' ? [{ kind: 'answer' as const, label: 'Work answer' }] : []),
         ...bizPhotos.map(rowSource)
      ],
      reads: [
         ...bizPhotos.map((r) => ({
            by:
               r.value.status === 'sent'
                  ? r.value.ai_read
                     ? 'Video reader (a person looks too)'
                     : 'Video (a person looks)'
                  : 'Photo reader',
            summary: [
               str(r.value.photo) ?? r.key,
               r.value.status === 'read'
                  ? str(r.value.what_it_shows)
                  : r.value.status === 'sent'
                    ? bizVideoLine(r.value)
                    : 'not what was asked',
               bizNumbersLine(r.value.numbers),
               r.value.status === 'read' && str(r.value.stock_level) && r.value.stock_level !== 'cannot_tell'
                  ? `stock ${String(r.value.stock_level).replace(/_/g, ' ')}`
                  : null
            ]
               .filter(Boolean)
               .join(' · ')
         })),
         ...bizAsks.map((r) => ({ by: 'Answer', summary: `${r.key.slice(BUSINESS_KEYS.ask.length)}: ${bizAskLine(r.value)}` })),
         ...(bizPermit ? [{ by: 'Answer', summary: `Permit: ${optLabel(PERMIT_OPTIONS, bizPermit) ?? bizPermit}` }] : []),
         ...bizNoteList.filter((n) => !n.far).map((n) => ({ by: 'Story check', summary: n.line }))
      ],
      flags: [
         ...bizNoteList.filter((n) => n.far).map((n) => n.line),
         ...bizPhotos.flatMap((r) => strList(r.value.warnings)),
         ...bizCalls.map((r) => {
            const slot = r.key.slice(BUSINESS_KEYS.call.length);
            const which = /^[0-3]$/.test(slot) ? `photo ${Number(slot) + 1}` : slot === 'cash' ? 'sales notebook' : slot;
            return r.value.status === 'skip'
               ? `Business ${which}: says they don't keep one`
               : `Business ${which}: not sent, ask in the call`;
         })
      ]
   });

   // side_income: informational.
   // Sign-up full list (rules.full_list): side income is asked in every band.
   const side = sideNamed(a, reads) ? a.side : undefined;
   const sideSaid = side
      ? [
           (side.from ?? []).map((f) => optLabel(OPTIONS.sidefrom, f) ?? f).join(', ') || null,
           side.amount ? `${php(side.amount)} a month` : null
        ]
           .filter(Boolean)
           .join(' · ') || 'Yes'
      : null;
   const sideIncome = claim('side_income', false, {
      status: sideSaid ? 'said' : 'none',
      said: sideSaid,
      sources: sideSaid ? [{ kind: 'answer', label: 'Side income answer' }] : []
   });

   // bills: said = rent or bills answered; shown = the bill photo was read at sign-up, or a bill sent from the
   // dashboard was read (bills:bill, written by the server only, readable = an amount due or a due date is printed).
   const billRead = readFor(a, reads, 'bill');
   const billsSaid = a.rent || a.bills ? [rentSaid(a), billsAmountSaid(a)].filter(Boolean).join(' · ') || null : null;
   const billRow = row(EVIDENCE_KEYS.bill);
   const dashBill = billRow && billRow.value.readable === true ? billRow.value : null;
   const dashBillPath = dashBill ? str(dashBill.path) : null;
   const dashBillAmount = dashBill ? billTotalOf(dashBill) : null;
   const dashBillDue = dashBill ? dayText(dashBill.due_date) : null;
   // A rent receipt or agreement (bills:rent_paper, server-written): the team can open it; the status stays the bill's.
   const rentPaperRow = row(EVIDENCE_KEYS.rentPaper);
   const rentPaper = rentPaperRow && rentPaperRow.value.readable === true ? rentPaperRow.value : null;
   const rentPaperName = rentPaper?.kind === 'agreement' ? 'rental agreement' : 'rent receipt';
   const bills = claim('bills', true, {
      status: usable(billRead) || dashBill ? 'shown' : a.rent || a.bills ? 'said' : 'none',
      said: billsSaid,
      sources: [
         ...(a.rent || a.bills ? [{ kind: 'answer' as const, label: 'Rent and bills answers' }] : []),
         ...(usable(billRead) && billRead ? [{ kind: 'document' as const, label: docLabel(billRead.doc_type), ref: billRead.path }] : []),
         ...(dashBill ? [{ kind: 'document' as const, label: 'bill', ref: dashBillPath }] : []),
         ...(rentPaper ? [{ kind: 'document' as const, label: rentPaperName, ref: str(rentPaper.path) }] : [])
      ],
      reads: [
         ...(usable(billRead) && billRead && typeof billRead.amount_due === 'number'
            ? [{ by: 'Bill reader', summary: `${php(billRead.amount_due)} due` }]
            : []),
         ...(dashBill
            ? [
                 {
                    by: 'Bill reader (sent from the dashboard)',
                    summary:
                       [
                          str(dashBill.biller),
                          dashBillAmount != null ? `${php(dashBillAmount)} due` : null,
                          dashBillDue ? `due ${dashBillDue}` : null,
                          num(dashBill.months_late) ? `${num(dashBill.months_late)} month(s) late` : null
                       ]
                          .filter(Boolean)
                          .join(' · ') || 'bill read'
                 }
              ]
            : []),
         ...(rentPaper
            ? [
                 {
                    by: 'Rent paper reader',
                    summary: [
                       rentPaperName,
                       num(rentPaper.amount) ? php(num(rentPaper.amount) as number) : null,
                       str(rentPaper.name),
                       dayText(rentPaper.dated_on)
                    ]
                       .filter(Boolean)
                       .join(' · ')
                 }
              ]
            : [])
      ]
   });

   // debts: informational; late debts and debt rows (deductions, "someone lent it to me") are team flags. GCredit use
   // and the GScore screenshot have their own lines: "uses GCredit" is a flag, "no" is not; a GScore read is 'shown'
   // (the reader's own summary, team only); a GScore they could not send is a line for the call.
   const debtRows = rowsFor('debts');
   const gcreditRow = row(EVIDENCE_KEYS.gcredit);
   const gscoreRow = row(EVIDENCE_KEYS.gscore);
   const gscoreStatus = str(gscoreRow?.value.status);
   const gscoreRead = gscoreStatus === 'read';
   const gscoreScore = num(gscoreRow?.value.score);
   const otherDebtRows = debtRows.filter(
      (r) => r.key !== EVIDENCE_KEYS.gcredit && r.key !== EVIDENCE_KEYS.gscore && !FOLLOWUP_KEY.test(r.key)
   );
   // Read-then-ask answers about deductions and money lent: a debt still being paid is a flag; "It is finished",
   // "Tax, SSS, PhilHealth" or "Not sure" are listed as sources only.
   const debtFollowups = debtRows.filter((r) => FOLLOWUP_KEY.test(r.key));
   const debtFlags = [
      ...(debtLate(a) ? ['Late on a debt'] : []),
      ...otherDebtRows.map((r) => `Debt noted: ${str(r.value.label) ?? r.key}`),
      ...debtFollowups.filter(followupIsDebt).map(followupLine),
      ...(str(gcreditRow?.value.uses) === 'yes' ? [GCREDIT_FLAG] : []),
      ...(gscoreStatus === 'cant' || gscoreStatus === 'call' ? [GSCORE_CALL_FLAG] : [])
   ];
   const gscoreSummary = gscoreRead
      ? [
           gscoreScore != null ? `GScore ${gscoreScore}` : 'GScore screen',
           gscoreRow?.value.has_gcredit === true
              ? `GCredit${num(gscoreRow.value.gcredit_limit) != null ? ` limit ${php(num(gscoreRow.value.gcredit_limit) as number)}` : ''}${num(gscoreRow.value.gcredit_used) != null ? `, used ${php(num(gscoreRow.value.gcredit_used) as number)}` : ''}`
              : gscoreRow?.value.has_gcredit === false
                ? 'No GCredit'
                : null
        ]
           .filter(Boolean)
           .join(' · ')
      : null;
   const debtsSaid =
      a.debts?.has === 'no'
         ? 'No debts'
         : a.debts?.has === 'yes'
           ? [
                (a.debts.who ?? []).map((w) => optLabel(OPTIONS.owe, w) ?? w).join(', ') || null,
                a.debts.monthly ? `${php(a.debts.monthly)} a month` : null
             ]
                .filter(Boolean)
                .join(' · ') || 'Has debts'
           : null;
   const debts = claim('debts', false, {
      status: gscoreRead ? 'shown' : a.debts || debtRows.length ? 'said' : 'none',
      said: debtsSaid,
      sources: [
         ...(a.debts ? [{ kind: 'answer' as const, label: 'Debts answer' }] : []),
         ...debtRows.map((r) =>
            FOLLOWUP_KEY.test(r.key) ? { kind: 'evidence_row' as const, label: followupLine(r), ref: r.key } : rowSource(r)
         )
      ],
      reads: gscoreSummary ? [{ by: 'GScore reader', summary: gscoreSummary }] : [],
      flags: debtFlags
   });

   // betting: a month of money history completes it (no betting in it is itself a reading). Only money-history
   // reads and statements feed it; gaming and apps rows never do.
   const historyRead = (() => {
      const main = isFamily(a) || (history30(reads) && proofIsHistory(a, reads)) ? readFor(a, reads, 'proof') : gcashRead;
      return usable(main) ? main : usable(gcashRead) ? gcashRead : undefined;
   })();
   // A month = at least HISTORY_MIN_DAYS of dates (the same test as the income questions). Less = shown, not checked.
   const readIsMonth = historyRead !== undefined && historyDays(historyRead) >= HISTORY_MIN_DAYS;
   const fullStatement = statements.some((s) => s.status === 'complete' && !bettingView(s).unchecked && (s.days_covered == null || s.days_covered >= HISTORY_MIN_DAYS));
   const found = bettingRead(a, reads);
   // A listed name counts without an amount too: it can be printed on a photo whose amount was not read.
   const betStatements = statements.filter((s) => bettingFound(bettingView(s)));
   const betFlags = [
      ...(found ? [`Betting in money history: ${php(found.total_php)} (${found.count} time${found.count === 1 ? '' : 's'})`] : []),
      ...betStatements.map(
         (s) =>
            `Betting on ${s.source_app ?? 'a'} statement: ${s.bet_total_php ? php(s.bet_total_php) : 'amount not read'}${s.bet_names.length ? ` (${s.bet_names.join(', ')})` : ''}`
      )
   ];
   // Not a finding, but not clean either: names only the AI calls betting, and photos nobody could check for it.
   const openFlags = statements.flatMap((s) => {
      const v = bettingView(s);
      const on = `on ${s.source_app ?? 'a'} statement`;
      const words = notCheckedWords(v);
      return [...(v.maybe.length ? [`${MAYBE_BETTING} ${on}, please look: ${v.maybe.slice(0, 3).join(', ')}`] : []), ...(words ? [`${capital(words)} ${on}`] : [])];
   });
   const anyHistory = Boolean(historyRead) || historyStatements.length > 0;
   const bettingStatus: ClaimStatus = betFlags.length ? 'off' : readIsMonth || fullStatement ? 'checked' : anyHistory ? 'shown' : 'none';
   const betting = claim('betting', true, {
      status: bettingStatus,
      sources: [
         ...(historyRead ? [{ kind: 'document' as const, label: docLabel(historyRead.doc_type), ref: historyRead.path }] : []),
         ...historyStatements.map((s) => ({ kind: 'statement' as const, label: `${s.source_app ?? 'unknown app'} statement` }))
      ],
      reads: historyRead?.history
         ? [{ by: 'History reader', summary: `${historyRead.shown_days ?? historyRead.history.span_days} days, ${historyRead.history.lines} lines` }]
         : [],
      flags: [...betFlags, ...openFlags]
   });

   // gaming: informational, its own count, from evidence rows only. A row the system wrote (an AI read) = shown.
   const gamingRows = rowsFor('gaming');
   const gamingFlags = gamingRows.flatMap((r) => {
      const total = num(r.value.total_php);
      const names = strList(r.value.names);
      return total != null && total > 0 ? [`Gaming: ${php(total)}${names.length ? ` (${names.join(', ')})` : ''}`] : [];
   });
   const gaming = claim('gaming', false, {
      status: gamingRows.some((r) => r.source === 'system') ? 'shown' : gamingRows.length ? 'said' : 'none',
      sources: gamingRows.map(rowSource),
      flags: gamingFlags
   });

   // apps: the apps screen recording read (evidence row apps:recording, written by the server's reader; or apps:call,
   // "Show us in your call"). Betting apps seen = a team flag only; games are their own group, never betting. It never
   // counts, never changes betting or any other claim.
   const appRows = rowsFor('apps');
   const recording = appRows.find((r) => r.key === APPS_KEYS.recording);
   const appsCall = appRows.find((r) => r.key === APPS_KEYS.call);
   const recValue = obj(recording?.value);
   const recStatus = str(recValue.status);
   const recRead = recStatus === 'read';
   // Pending = the server is still reading it (a pending row older than 10 minutes was settled to failed + unread).
   const recPending = recStatus === 'pending';
   const recUnread = recStatus === 'failed' && recValue.unread === true;
   const bettingApps = recRead ? strList(recValue.betting) : [];
   const shotsVia = str(recValue.via) === 'screenshots';
   const recPath = str(recValue.path) ?? strList(recValue.paths)[0] ?? undefined;
   const appsQuality = str(recValue.quality);
   const apps = claim('apps', false, {
      status: recRead ? 'shown' : appsCall ? 'said' : 'none',
      said: appsCall ? 'Will show their apps in the call' : null,
      sources: [
         ...(recording
            ? [
                 {
                    kind: shotsVia ? ('document' as const) : ('video' as const),
                    label: shotsVia ? 'Apps screenshots' : 'Apps screen recording',
                    ref: recPath
                 }
              ]
            : []),
         ...(appsCall ? [rowSource(appsCall)] : [])
      ],
      reads: recRead
         ? appsGroupLines(recValue)
         : recPending
           ? [{ by: shotsVia ? 'Apps screenshots' : 'Apps screen recording', summary: 'sent, still being read' }]
           : [],
      flags: [
         ...(bettingApps.length ? [`Betting app on phone: ${bettingApps.join(', ')}`] : []),
         ...(recording && recStatus === 'not_it' && appsQuality === 'looks_edited' ? ['Apps recording looks edited'] : []),
         ...(recUnread
            ? [APPS_UNREAD_LINE]
            : recording && (recStatus === 'not_it' || recStatus === 'failed')
              ? ['Apps recording could not be read: ask to see the apps in the call']
              : [])
      ]
   });

   // need: what the loan is for.
   const needSaid = a.purpose ? (str(a.purpose.other) ?? optLabel(OPTIONS.purpose, a.purpose.v) ?? a.purpose.v) : null;
   const need = claim('need', false, {
      status: needSaid ? 'said' : 'none',
      said: needSaid,
      sources: needSaid ? [{ kind: 'answer', label: 'Loan purpose answer' }] : []
   });

   const byId: Record<ClaimId, Claim> = {
      identity,
      job,
      job_start: jobStart,
      pay,
      pay_lands: payLands,
      payday,
      business,
      side_income: sideIncome,
      bills,
      debts,
      betting,
      gaming,
      apps,
      need
   };
   return CLAIM_IDS.map((id) => byId[id]);
}

function rentSaid(a: IntakeAnswers): string | null {
   if (!a.rent) return null;
   if (a.rent.mode === 'none') return 'No rent';
   return a.rent.amount ? `Rent ${php(a.rent.amount)}${a.rent.mode === 'share' ? ' (shared)' : ''}` : 'Pays rent';
}
function billsAmountSaid(a: IntakeAnswers): string | null {
   if (!a.bills) return null;
   return a.bills.none ? 'No bills' : a.bills.amount ? `Bills ${php(a.bills.amount)}` : 'Pays bills';
}

/**
 * How complete the evidence is: of the claims that count for this borrower, how many are shown or checked. A
 * claim that is 'off' is not counted as shown. Completeness only: never a risk read.
 */
export function completeness(claims: Claim[]): { shown: number; total: number } {
   const counted = claims.filter((c) => c.counts);
   return { shown: counted.filter((c) => c.status === 'shown' || c.status === 'checked').length, total: counted.length };
}
