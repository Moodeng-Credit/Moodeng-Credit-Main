// Income interview, engine 2 and 3 (George, 2026-12-24): what our AI is told when it reads an explanation or picks the
// open question, and what we do with its reply. Pure: the calls themselves are in intakeInterviewAi.ts, who asks and
// where it is saved in intakeInterviewServer.ts.
//   - Our AI never sees betting, health, linked accounts, scores or how a video looked. (Betting only when it IS the subject.)
//   - Every figure is worked out here from their own papers; our AI only says which days they meant.
import { BANDS, type IntakeAnswers, type IntakeReads, OPTIONS, payHistoryRead, proofRead, readFor } from './intakeCards.ts';
import {
   type Evidence,
   type ExplainRead,
   type InterviewState,
   MAX_EXTRA,
   maxTurns,
   type Question,
   type RawAnswer,
   storyOf
} from './intakeInterview.ts';
import { type ExplainFacts, type ExplainOut, PAYDAY_FACT } from './intakeInterviewAi.ts';
import { type ContraId, findContradictions } from './intakeInterviewSignals.ts';
import { payOnDays } from './paydayPay.ts';

type Ask = Extract<Question, { done: false }>;
const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;

/** Our AI gave nothing usable: the rules go on without it. */
export const NO_EXPLAIN: ExplainRead = { failed: true, reason: 'unclear', pick: null, ask: null, choices: [], fix: null };

/** The words we showed for a question, when our AI wrote or changed them (intake_interviews.asked). */
export type AskedWords = { text: string; options?: Array<{ id: string; label: string }>; skip?: boolean; note?: string };
export const askedKey = (q: Pick<Ask, 'id' | 'level'>) => `${q.id}:${q.level}`;
export const shownWords = (q: Ask, asked: Record<string, AskedWords> | null | undefined): { text: string; options: Array<{ id: string; label: string }> } => {
   const a = asked?.[askedKey(q)];
   return a?.text ? { text: a.text, options: a.options ?? q.options } : { text: q.text, options: q.options };
};
/** One answer in words, for our AI and the team. */
export const answerWords = (raw: RawAnswer, options: ReadonlyArray<{ id: string; label: string }>): string => {
   if (raw.kind === 'option') return options.find((o) => o.id === raw.id)?.label ?? raw.id.replace(/_/g, ' ');
   if (raw.kind === 'text') return raw.text.trim();
   if (raw.kind === 'photo') return raw.ok ? 'sent a photo' : 'sent a photo we could not read';
   const r = raw.read;
   if (!r || r.heard === false) return '';
   // Line 1 is what they said. Line 2 is for the team (how the video looked): our AI does not get it.
   const english = r.english?.split('\n')[0].trim();
   return [r.transcript, english ? `(in English: ${english})` : ''].filter(Boolean).join(' ');
};

/** What does not fit on this subject, in one team line ("Said ₱20,000, proof shows ₱12,000"). */
export const gapLine = (s: InterviewState, ev: Evidence, id: ContraId): string | null =>
   findContradictions(storyOf(s, ev)).find((c) => c.id === id)?.line ?? s.contras[id]?.line ?? null;

/** Follow-on questions still allowed on this subject after this answer: the same sum as the engine's own (applyTurn). */
export const turnsLeft = (s: InterviewState, q: Ask): number => {
   const on: ContraId | 'open' = q.contra ?? 'open';
   const turn = q.turn ?? 1;
   const extra = (s.extra ?? 0) + (turn === 1 && on !== 'open' ? 0 : 1);
   return Math.max(0, Math.min(maxTurns(on) - turn, MAX_EXTRA - extra));
};

const label = (opts: ReadonlyArray<{ id: string; label: { en: string } }>, id: string | null | undefined) =>
   id ? (opts.find((o) => o.id === id)?.label.en ?? id) : null;

/** What our AI may know: their own answers about work and money, and what we read in their papers. */
export const explainFacts = (a: IntakeAnswers, reads: IntakeReads, s: InterviewState, ev: Evidence, job: string | null): ExplainFacts => {
   const lines: string[] = [];
   const add = (name: string, v: string | null | undefined) => (v ? void lines.push(`${name}: ${v}`) : undefined);
   add('Work', label(OPTIONS.work, a.work));
   add('Job in their own words', job ? job.replace(/\s+/g, ' ').trim().slice(0, 160) : null);
   if (a.worktime?.type) add('Hours', a.worktime.type === 'full' ? 'full-time' : 'part-time');
   add(PAYDAY_FACT, label(OPTIONS.payday, a.payday));
   add('How long in this work', label(OPTIONS.jobstart, a.jobstart));
   add('What they say they get a month', a.band ? BANDS[a.band].label.en : null);
   if (s.story.saidMonthly) add('Lowest figure in what they said', peso(s.story.saidMonthly));
   if (a.sales) add('Sales a month they told us', peso(a.sales));
   const shown = proofRead(a, reads);
   const from = payHistoryRead(a, reads);
   const paper = readFor(a, reads, 'proof');
   if (shown?.monthly_php)
      add(
         'Pay a month WE read from their papers',
         `${peso(shown.monthly_php)}${from ? ' (counted from money coming into their account)' : paper?.doc_type ? ` (from a ${paper.doc_type.replace(/_/g, ' ')})` : ''}`
      );
   if (s.story.shownFix) add('Pay a month on the paydays they told us', `${peso(s.story.shownFix)} (day ${(s.story.payDays ?? []).join(' and ')})`);
   const seen = from?.read.pay_seen ?? [];
   if (seen.length) add('Dates their papers show', seen.slice(0, 6).map((r) => `${r.from} to ${r.to}`).join('; '));
   if (paper?.age_months != null && paper.age_months > 0) add('Their proof ends', `${paper.age_months} month(s) ago`);
   if (a.side) add('Side income', a.side.has === 'yes' ? `yes${a.side.amount ? `, about ${peso(a.side.amount)} a month` : ''}: ${a.side.from.map((f) => label(OPTIONS.sidefrom, f)).join(', ')}` : 'no');
   if (a.rent) add('Rent', a.rent.mode === 'none' ? 'none' : `${peso(a.rent.amount ?? 0)} a month${a.rent.mode === 'share' ? ' (shared)' : ''}`);
   if (a.bills) add('Bills', a.bills.none ? 'none' : `${peso(a.bills.amount ?? 0)} a month`);
   if (a.debts) add('Debts', a.debts.has === 'yes' ? `pays ${peso(a.debts.monthly ?? 0)} a month` : 'none');
   add('People living on this money', label(OPTIONS.people, a.people));
   add('What the loan is for', a.purpose?.v ? label(OPTIONS.purpose, a.purpose.v) : null);
   add('How they will pay it back', a.payback ? String(a.payback) : null);
   const rows = from?.read.pay_rows ?? [];
   const big = rows.length
      ? rows.map((r) => `${r.d} ${peso(r.php)}${r.n ? ' (says payroll)' : ''}`)
      : (readFor(a, reads, 'gcash')?.history?.largest_in ?? paper?.history?.largest_in ?? []).map((r) => `${r.date.slice(0, 10)} ${peso(r.php)}`);
   if (ev.lumpPhp && !rows.length && !big.length) big.push(peso(ev.lumpPhp));
   return { lines, money_in: big.slice(0, 24) };
};

/** The pay a month on the days they told us, found in the paper our figure came from; null = not there, or no more than we read. Pure. */
export const payFix = (a: IntakeAnswers, reads: IntakeReads, ev: Evidence, days: readonly number[]): { php: number; days: number[] } | null => {
   const from = days.length ? payHistoryRead(a, reads) : null;
   const found = from ? payOnDays(from.read, days) : null;
   return found && ev.provenPhp && found.php > ev.provenPhp ? { php: found.php, days: [...days] } : null;
};
/** Our AI's checked reply as what the engine follows (the same on the phone). Pure. */
export const toRead = (out: ExplainOut, fix: { php: number; days: number[] } | null): ExplainRead => ({
   reason: out.reason,
   pick: out.pick,
   ask: out.ask,
   choices: out.choices,
   fix
});

/** For the team, under the interview summary: what they explained, one line a subject. Pure. */
export const explainedLines = (steps: ReadonlyArray<{ qid: string; server: Record<string, unknown> | null }>): string[] => {
   const last = new Map<string, string>();
   for (const s of steps) {
      const note = s.server?.note;
      if (s.qid.startsWith('follow:') && typeof note === 'string' && note.trim()) last.set(s.qid.split(':')[1], note.trim());
   }
   return [...last.values()].slice(0, 3).map((n) => `💬 They explained: ${n}`.slice(0, 240));
};
