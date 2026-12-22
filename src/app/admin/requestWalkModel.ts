// Admin → Requests, an opened request (George, 2026-12-22): how many times they borrowed and how each loan went, then
// one row for each thing we asked: what they answered, the paper they sent for it, and what state that is in.
// Pure: it only words what the pipeline, the files and the dossier already say. Nothing here decides anything.
import type { LinkAnswer } from '@/app/admin/askPapers';
import type { BentoTone } from '@/app/admin/bento/Bento';
import type { PaperFiles } from '@/app/admin/documentChecks';
import { type CallSheet, requestCall } from '@/app/admin/requestCall';
import { groupOf, howLong, money, type PipelineRow, SHORT_PAPER } from '@/app/admin/requestPipeline';
import { payRouteViewOf } from '@/app/admin/scorecard/payRouteView';
import type { SentItem } from '@/app/admin/user/files/filesModel';
import { jobText } from '@/app/admin/user/personFacts';
import { bkkDay, repayRows, rowResult, shortDay } from '@/app/admin/user/repayments/repaymentCalendarModel';
import type { Dossier } from '@/app/admin/user/userDossierModel';

/** undefined = still loading; null = could not be read. Never shown as "no loans" or "no answer". */
export type DossierLoad = Dossier | null | undefined;

// ── Their loans ──────────────────────────────────────────────────────────────────────────────────────────────
export type LoanState = 'good' | 'late' | 'overdue' | 'open' | 'unknown';
export type LoanLine = { id: string; day: string; amount: string; state: LoanState; words: string };
export type LoanHistory = { count: number; summary: string; lines: LoanLine[] };

const SUMMARY: ReadonlyArray<[LoanState, string]> = [
   ['good', 'paid on time'],
   ['late', 'paid late'],
   ['unknown', 'paid with no day saved'],
   ['open', 'open'],
   ['overdue', 'overdue now']
];

/** How many times they borrowed, and each loan with its day: funded loans only, newest first. Pure. */
export function loanHistory(loans: Dossier['loans'], now: number): LoanHistory {
   const today = bkkDay(now) as string;
   const lines = repayRows(loans, now).map((r): LoanLine => {
      const { tone, label } = rowResult(r, today);
      const due = r.dueDay ? shortDay(r.dueDay, today) : null;
      const daysLate = r.early != null && r.early < 0 ? -r.early : null;
      const said: Record<typeof tone, [LoanState, string]> = {
         on_time: ['good', 'Paid on time'],
         late: ['late', daysLate ? `Paid ${daysLate} day${daysLate === 1 ? '' : 's'} late` : 'Paid late'],
         overdue: ['overdue', label === 'Part missed' ? 'Missed a part' : due ? `Overdue, was due ${due}` : 'Overdue'],
         open: ['open', due ? `Open, due ${due}` : 'Open'],
         unknown: ['unknown', 'Paid, the day was not saved']
      };
      const [state, words] = said[tone];
      return { id: r.id, day: r.sentDay ? shortDay(r.sentDay, today) : 'Day not saved', amount: money(r.amount), state, words };
   });
   const parts = SUMMARY.flatMap(([state, words]) => {
      const n = lines.filter((l) => l.state === state).length;
      return n ? [`${n} ${words}`] : [];
   });
   return { count: lines.length, summary: parts.join(', '), lines };
}

/** Their loans, or why we can't say: only a list that was really read may say "First time borrowing". Pure. */
export const loansOf = (d: DossierLoad, now: number): LoanHistory | 'loading' | 'failed' =>
   d === undefined ? 'loading' : d?.loans ? loanHistory(d.loans, now) : 'failed';

/** Their ID went through (the same rule as "ID verified" on the person page). Not loaded or not done = we don't say it. Pure. */
export const idChecked = (d: DossierLoad): boolean => Boolean(d && (d.user.is_didit === 'ACTIVE' || d.user.is_world_id));

// ── The request ──────────────────────────────────────────────────────────────────────────────────────────────
/** "Jan 6": the day they pay back, as the calendar date it is. Pure. */
export function dueWords(due: string | null): string | null {
   const day = due?.slice(0, 10) ?? '';
   return /^\d{4}-\d{2}-\d{2}$/.test(day) ? shortDay(day, day) : null;
}

/** Whose move it is and for how long; for one that is over, how it ended. Pure. */
export function moveOf(row: PipelineRow, now: number): { tone: BentoTone; words: string } {
   const group = groupOf(row);
   if (group === 'funded') return { tone: 'good', words: 'Funded' };
   if (group === 'removed') return { tone: 'bad', words: 'Removed' };
   if (row.whose === 'nobody') return { tone: 'bad', words: 'Can’t borrow now' };
   if (row.closesItself) return { tone: 'plain', words: 'Turned down by a rule' };
   const time = howLong(row.since, now);
   const who = row.whose === 'us' ? 'Our move' : row.whose === 'lenders' ? 'Lenders can fund it' : 'Their move';
   return { tone: row.whose === 'us' ? 'warn' : 'plain', words: time ? `${who}, waiting ${time}` : who };
}

// ── What they answered, and what they sent ───────────────────────────────────────────────────────────────────
/**
 * need = a person on the team must look · missing = asked and not there · theirs = they must fix or answer something ·
 * wait = nothing to do yet · ok = good · plain = nothing known (never asked, no answer saved, or not loaded): never
 * "missing", because that would blame them for our gap.
 */
export type AnswerTone = 'need' | 'missing' | 'theirs' | 'wait' | 'ok' | 'plain';
export type AnswerRow = {
   key: string;
   /** What we asked, in a word or two. */
   label: string;
   /** What they answered, else what the paper has to be. */
   answer: string | null;
   /** The answer is not theirs but ours: "No answer saved", "Not loaded". */
   dim?: boolean;
   loading?: boolean;
   tone: AnswerTone;
   words: string | null;
   /** The paper on the loan form this row is about. */
   paperId: string | null;
   /** What they sent for it, newest first. null = this row has no paper. */
   files: SentItem[] | null;
   /** What the host wrote after the call. */
   note?: { from: string; text: string };
   /** Where the full detail is, under the rows. */
   go: string | null;
};

export const PAY_PAPER = 'papers_payslips';
const JOB_PAPERS = ['coe', 'job_paper'];
const CALL = '[data-full="call"]';

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** "Sent, our read failed: a person must look" next to the paper itself: that it was sent is plain to see. Pure. */
const said = (words: string) => upper(words.replace(/^Sent, /, ''));
/** "Your electric bill" under "Electric bill" says nothing new. */
const adds = (label: string, short: string) => (label.replace(/^(your|the) /i, '').toLowerCase() === short.toLowerCase() ? null : label);

const BASE = { answer: null, words: null, paperId: null, files: null, go: null } as const;

/** Something only the dossier knows. */
const known = (d: DossierLoad, read: (d: Dossier) => string | null): Pick<AnswerRow, 'answer' | 'dim' | 'loading'> => {
   if (d === undefined) return { answer: null, loading: true };
   const answer = d ? read(d) : 'Not loaded';
   return answer && d ? { answer } : { answer: answer ?? 'No answer saved', dim: true };
};

type State = Pick<AnswerRow, 'tone' | 'words'>;
function paperState({ paper, items }: PaperFiles, closed: boolean): State {
   if (paper.tone === 'good') return { tone: 'ok', words: paper.words };
   if (paper.tone === 'warn') return { tone: 'theirs', words: said(paper.words) };
   if (paper.tone === 'wait')
      return paper.words === 'Sent, being read'
         ? { tone: 'wait', words: 'Being read now' }
         : { tone: closed ? 'wait' : 'need', words: said(paper.words) };
   return { tone: 'missing', words: items.length ? 'They sent this, but it does not count for this loan' : null };
}

function callRow(d: DossierLoad, now: number): AnswerRow {
   const row = { ...BASE, key: 'call', label: 'Video call', go: CALL };
   if (!d) return { ...row, ...known(d, () => null), tone: 'plain' };
   const { status, detail, sheets } = requestCall(d, now);
   const tone: Record<typeof status.tone, AnswerTone> = { good: 'ok', bad: 'missing', warn: 'wait', default: 'plain' };
   return detail
      ? { ...row, answer: detail, tone: tone[status.tone], words: status.words, note: noteOf(sheets[0]) }
      : { ...row, answer: status.words, dim: status.tone === 'default', tone: tone[status.tone], note: noteOf(sheets[0]) };
}
function noteOf(sheet: CallSheet | undefined): AnswerRow['note'] {
   if (sheet?.flags) return { from: 'Red flags', text: sheet.flags };
   return sheet?.notes ? { from: sheet.by ? `${sheet.by}’s note` : 'Note from the call', text: sheet.notes } : undefined;
}

const ORDER: Record<AnswerTone, number> = { need: 0, missing: 1, theirs: 2, wait: 3, ok: 3, plain: 3 };

type Sent = { papers: readonly PaperFiles[]; answers: readonly LinkAnswer[]; items: readonly SentItem[] };
/**
 * Every thing we asked, with what they answered and sent for it. What needs someone first, the rest in the order we ask
 * it. `closed` = the request is over, so nothing on it needs us any more. Pure.
 */
export function answerRows({ papers, answers, items }: Sent, d: DossierLoad, now: number, closed = false): AnswerRow[] {
   const slips = papers.find((p) => p.paper.id === PAY_PAPER);
   const paperRow = (p: PaperFiles): AnswerRow => {
      const label = SHORT_PAPER[p.paper.id] ?? p.paper.label;
      return {
         ...BASE,
         key: p.paper.id,
         label,
         answer: adds(p.paper.label, label),
         paperId: p.paper.id,
         files: p.items,
         go: `[data-paper="${p.paper.id}"]`,
         ...paperState(p, closed)
      };
   };
   // A work certificate says what they do; it stands with the job unless it is already the paper shown for their pay.
   const letter = items.find((i) => JOB_PAPERS.includes(i.label ?? '') && i.key !== slips?.items[0]?.key);
   const rows: AnswerRow[] = [
      // The data can't say if they were ever asked how they get paid, so no answer is plain, never missing.
      {
         ...(slips ? paperRow(slips) : { ...BASE, tone: 'plain' as const }),
         key: 'pay',
         label: 'Pay',
         ...known(d, (x) => payRouteViewOf(x.user)?.said ?? null)
      },
      ...answers
         .filter((a) => !a.looked && !closed)
         .map((a): AnswerRow => ({
            ...BASE,
            key: a.key,
            label: a.asked,
            answer: `“${a.text}”`,
            tone: 'need',
            words: a.cant ? 'They can’t send it, nobody has answered' : 'They wrote back, nobody has answered',
            go: '[data-full="answers"]'
         })),
      ...papers.filter((p) => p !== slips).map(paperRow),
      { ...BASE, key: 'job', label: 'Job', ...known(d, jobText), tone: 'plain', files: letter ? [letter] : null },
      callRow(d, now)
   ];
   return rows
      .map((r, i) => ({ r, i }))
      .sort((a, b) => ORDER[a.r.tone] - ORDER[b.r.tone] || a.i - b.i)
      .map(({ r }) => r);
}

/** "2 needs you", "1 missing": how many rows are in each state that matters. Pure. */
export const countRows = (rows: readonly AnswerRow[], tone: AnswerTone): number => rows.filter((r) => r.tone === tone).length;
