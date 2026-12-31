// Admin → Requests as a pipeline (George, 2026-12-18): every loan request in motion, one row per person, the same
// steps for everyone in order, and the step each one is stuck on, whose move it is and for how long.
// Facts: public.admin_request_pipeline (migration 20261218060000). This file is pure: it only reads those facts.
import { isFreshWork } from '@/app/admin/freshRequest';
import { holdWords } from '@/app/admin/loanRequestHold';
import { type CheckLine, checkLines, failedOn, type NotChecked, type PaperCheck } from '@/app/admin/paperCheckLines';
import { callFirst, paperLine, type PaperLine, type ReadWait, readWaitWords, type StuckFact, type WhyPaper } from '@/app/admin/unsentWhy';
import { loanRequestStopStepLabel } from '@/lib/loanRequestDraftSync';

import { SMALL_BETS_UNDER } from '../../../supabase/functions/_shared/betSize';

export type PipelineFacts = {
   user_id: string;
   username: string | null;
   name: string | null;
   access: string | null;
   /** Where they stand when they are neither approved nor rejected (app_private.request_stuck). */
   stuck?: StuckFact | null;
   limit: number | null;
   market: string | null;
   rule_on: boolean;
   park: boolean;
   pass: { reason: string; ends_at: string; by: string | null } | null;
   papers: WhyPaper[] | null;
   /** What the paper checks found (public.admin_paper_checks). */
   checks?: PaperCheck[];
   /** Papers nobody fully checked: photos not read for betting, a paper our AI could not read (the same read). */
   not_checked?: NotChecked[];
   /** That read failed: the row says so instead of looking clean. */
   checks_failed?: boolean;
   draft: {
      amount: number | null;
      repay: number | null;
      reason: string | null;
      due_date: string | null;
      stopped_at: string | null;
      started_at: string;
      updated_at: string;
   } | null;
   request: {
      id: string;
      amount: number;
      repay: number | null;
      reason: string | null;
      due_date: string | null;
      created_at: string;
      hold: string | null;
      hold_since: string | null;
      /** Sent before we had read their proof of income (migration 20261231235500). */
      read?: ReadWait;
      /** Why a person has to look ('team_check'): what was bet, from public.request_declines. */
      check?: {
         bet_php?: number | null;
         bet_open?: number | null;
         bet_names?: string[] | null;
         bet_hidden?: Array<{ d: string; php: number }> | null;
      } | null;
   } | null;
   link: {
      id: string;
      status: string;
      /** The papers rule filed it by itself and no person has to look: nobody sent anything back on it. */
      own?: boolean;
      review: string | null;
      created_at: string;
      sent_at: string | null;
      opened_at: string | null;
      submitted_at: string | null;
      reviewed_at: string | null;
      reviewed_by: string | null;
      reminded_at: string | null;
      declined_at: string | null;
      removed_at: string | null;
      items: number;
   } | null;
   funded: { id: string; amount: number; created_at: string; funded_at: string } | null;
   removed: { at: string; amount: string | null; why: string | null; via: string | null } | null;
   out: { id: string; amount: number; repay: number | null; due_date: string | null } | null;
};

/** Where a request is, in the order a request moves. */
export type Stage = 'papers' | 'not_sent' | 'our_check' | 'call' | 'board' | 'funded' | 'removed' | 'blocked';

export const STAGES: ReadonlyArray<{ key: Stage; label: string; hint: string }> = [
   { key: 'papers', label: 'Papers missing', hint: 'The form wants a paper they haven’t sent, or our AI asked them something.' },
   { key: 'not_sent', label: 'Didn’t tap Send', hint: 'Everything is in, but they never sent it.' },
   { key: 'our_check', label: 'Our check', hint: 'They sent what we asked for, or our reader failed. A person on the team has to look.' },
   { key: 'call', label: 'Waiting for the call', hint: 'Nothing goes on the board until their video call is done.' },
   { key: 'board', label: 'On the board', hint: 'Lenders can see it. Waiting for money.' },
   { key: 'funded', label: 'Funded', hint: 'Last 7 days.' },
   { key: 'removed', label: 'Removed', hint: 'Last 7 days: by the team, or by the guard after 24 hours with nothing sent.' },
   { key: 'blocked', label: 'Can’t borrow now', hint: 'Rejected, not approved, or still owes a loan.' }
];

/** Whose move it is. */
/** system = our software reads something: nobody has to do anything. */
export type Whose = 'borrower' | 'us' | 'system' | 'lenders' | 'nobody';
export const WHOSE_WORDS: Record<Whose, string> = {
   borrower: 'Their move',
   us: 'Our move',
   system: 'Claude reads it',
   lenders: 'Lenders',
   nobody: 'Done'
};

/** The columns every row has, in order. */
export type StepKey = 'form' | 'papers' | 'sent' | 'check' | 'board' | 'funded';
export const STEP_LABELS: Record<StepKey, string> = {
   form: 'Form',
   papers: 'Papers',
   sent: 'Sent',
   check: 'Team check',
   board: 'On the board',
   funded: 'Funded'
};
export const STEP_KEYS: readonly StepKey[] = ['form', 'papers', 'sent', 'check', 'board', 'funded'];

/** done = passed · now = stuck here · todo = not reached · skip = not needed for them · bad = an exit (removed, rejected). */
export type StepState = 'done' | 'now' | 'todo' | 'skip' | 'bad';
export type Step = { key: StepKey; state: StepState; words: string; at: string | null };

/** One paper the loan form wants, with its id (papersStep.ts PaperId). */
export type RowPaper = PaperLine & { id: string };

export type PipelineRow = {
   userId: string;
   name: string;
   username: string | null;
   /** users.loan_access_status. */
   access: string | null;
   amount: number | null;
   repay: number | null;
   reason: string | null;
   /** The day they pay it back, a calendar date. */
   due: string | null;
   stage: Stage;
   whose: Whose;
   /** Since when it has been sitting at this step. */
   since: string | null;
   /** One line, in words: what is happening. */
   headline: string;
   steps: Step[];
   papers: RowPaper[];
   /** What our checks found on the papers they sent: what nobody checked first, then failed checks and loans on a payslip. */
   checks: CheckLine[];
   /** Their sent request still waiting: opens the request's own panel (Remove is there). */
   requestId: string | null;
   /** Approve = public.admin_request_approve. null = nothing it would change. */
   approve: { label: string; after: string } | null;
   /** Never sent and approved: close the account with the kind message (loanAccess.stopNewLoans). */
   canClose: boolean;
   /** Moodeng started paying it (Indonesia): the payout card must stay one tap away. */
   paying?: boolean;
   /** Waits because of betting: the opened request shows every day and paper of it (RequestBetting.tsx). */
   bet?: true;
   /** A rule turned it down and it closes on its own: on our side, but nothing for us to do. */
   closesItself?: boolean;
   /** Papers still missing on a request that waits: "Ask for them" (public.admin_ask_papers). null = nothing to ask. */
   ask: AskMissing | null;
   /** The proof link, step by step, for the open row. */
   linkLines: string[];
};

export type AskMissing = {
   papers: Array<{ id: string; label: string; words: string }>;
   /** The link we already have out with them, not answered yet: the papers go on it. */
   open: { since: string; seen: boolean } | null;
};
/** What "Ask for them" can ask: only a sent request that waits for papers, as admin_ask_papers checks. Pure. */
export function askMissing(f: PipelineFacts): AskMissing | null {
   const waits = f.request?.hold === 'awaiting_proof' || f.request?.hold === 'over_cap';
   if (!waits || !f.rule_on || f.pass || f.access !== 'approved') return null;
   const papers = (f.papers ?? [])
      .filter((p) => p.state === 'missing' || p.state === 'not_enough')
      .map((p) => ({ id: p.id, label: p.label, words: paperLine(p, f.checks).words }));
   if (!papers.length) return null;
   const l = f.link;
   return { papers, open: l && l.status === 'open' ? { since: l.sent_at ?? l.created_at, seen: Boolean(l.opened_at) } : null };
}

/** "$15", "$14.90". */
export const money = (n: number | string | null | undefined) => {
   if (n === null || n === undefined || n === '') return '—';
   const v = Number(n);
   return `$${v.toLocaleString('en-US', Number.isInteger(v) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

/** "Dec 17, 7:43 PM", Bangkok. */
export const bkk = (iso: string | null | undefined) =>
   iso
      ? new Date(iso).toLocaleString('en-US', {
           timeZone: 'Asia/Bangkok',
           month: 'short',
           day: 'numeric',
           hour: 'numeric',
           minute: '2-digit'
        })
      : '—';
const bkkDay = (iso: string | null | undefined) =>
   iso ? new Date(iso).toLocaleDateString('en-US', { timeZone: 'Asia/Bangkok', month: 'short', day: 'numeric' }) : '—';

/** "14 h", "3 days", "5 months". Pure. */
export function howLong(since: string | null | undefined, now: number): string {
   if (!since) return '';
   const mins = Math.max(0, Math.round((now - new Date(since).getTime()) / 60000));
   if (mins < 60) return `${mins} min`;
   const hours = Math.round(mins / 60);
   if (hours < 48) return `${hours} h`;
   const days = Math.round(hours / 24);
   if (days < 60) return `${days} days`;
   return `${Math.round(days / 30)} months`;
}

/** Sitting this long counts as stale (amber). Pure. */
export const isStale = (since: string | null | undefined, now: number) =>
   Boolean(since) && now - new Date(since as string).getTime() > 3 * 24 * 3600 * 1000;

/** Looked at since they last sent it. After "ask again" the second answer leaves the first look's time in place. */
const isLookedAt = (l: PipelineFacts['link']) =>
   Boolean(l?.reviewed_at && !(l.submitted_at && Date.parse(l.submitted_at) > Date.parse(l.reviewed_at)));
const isAnswered = (l: PipelineFacts['link']) => Boolean(l && l.status === 'submitted' && !l.own && !isLookedAt(l));
const isAsked = (l: PipelineFacts['link']) => Boolean(l && l.status === 'open');

/** The names the app closes a link with. None of them is a person who looked. */
const APP_CLOSERS = new Set(['Papers pass', 'Papers rule', 'Papers last check']);
/** What the app did with the link by itself, or null: a person did it. Pure. */
export function appReview(l: PipelineFacts['link']): string | null {
   if (l?.reviewed_by === 'Papers read clean') return 'Filled out correctly, closed by the app';
   if (l?.reviewed_by === 'Papers ask again') return 'Something missing, the app asked again';
   return l && APP_CLOSERS.has(l.reviewed_by ?? '') ? 'Closed by the app' : null;
}

/** The proof link's story, one line per thing that happened. Pure. */
export function linkLines(l: PipelineFacts['link']): string[] {
   if (!l) return [];
   const out = [`Asked for ${l.items} thing${l.items === 1 ? '' : 's'} ${bkk(l.sent_at ?? l.created_at)}`];
   if (l.opened_at) out.push(`Opened ${bkk(l.opened_at)}`);
   if (l.reminded_at) out.push(`Reminded ${bkk(l.reminded_at)}`);
   const sentBack = l.submitted_at ? [`Sent back ${bkk(l.submitted_at)}`] : [];
   // In the order it happened: a second answer comes after the look that asked for it.
   const again = Boolean(l.reviewed_at) && !isLookedAt(l);
   if (!again) out.push(...sentBack);
   if (l.declined_at) out.push(`Said they can't ${bkk(l.declined_at)}`);
   if (l.reviewed_at)
      out.push(
         `${appReview(l) ?? `${l.review === 'ok' ? 'Looked at, good' : 'Asked again'}: ${l.reviewed_by ?? 'team'}`} ${bkk(l.reviewed_at)}`
      );
   if (again) out.push(...sentBack);
   if (l.removed_at) out.push(`Request removed ${bkk(l.removed_at)}`);
   return out;
}

export const SHORT_PAPER: Record<string, string> = {
   papers_history: 'History',
   papers_payslips: 'Payslips',
   papers_bill: 'Bill',
   papers_electric: 'Electric bill',
   papers_gscore: 'GScore',
   papers_pay_lands: 'Pay landing'
};
/** The first letter only: names on a paper keep theirs. */
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const shortPaper = (p: WhyPaper) => SHORT_PAPER[p.id] ?? p.label;

/** Funded or removed, and nothing new asked: over, whatever their papers say. Never our move. */
export const isOver = (f: PipelineFacts): boolean => !f.request && !f.draft && Boolean(f.funded || f.removed);

/** One person's row. Pure. */
export function pipelineRow(f: PipelineFacts, _now?: number): PipelineRow {
   const papersRaw = f.papers ?? [];
   const line = (p: WhyPaper) => paperLine(p, f.checks);
   const papers = papersRaw.map((p) => ({ ...line(p), id: p.id }));
   const held = papersRaw.some((p) => p.state === 'waiting_team' && failedOn(p.id, f.checks).length);
   const missingP = papersRaw.filter((_p, i) => papers[i].tone === 'bad' || papers[i].tone === 'warn');
   const ourP = papersRaw.filter((_p, i) => papers[i].tone === 'wait');
   const notSent = missingP.filter((p) => p.state === 'missing' && !p.ask?.open?.length);
   const needsFix = missingP.filter((p) => !notSent.includes(p));
   const papersDone = papersRaw.length > 0 && missingP.length === 0 && ourP.length === 0;
   const req = f.request;
   const draft = req ? null : f.draft;
   const amount = req?.amount ?? draft?.amount ?? f.funded?.amount ?? (f.removed?.amount ? Number(f.removed.amount) : null);
   const name = f.name ?? (f.username ? `@${f.username}` : 'Unknown');
   const base = {
      userId: f.user_id,
      name,
      username: f.username,
      access: f.access,
      amount,
      repay: req?.repay ?? draft?.repay ?? null,
      reason: req?.reason ?? draft?.reason ?? null,
      due: req?.due_date ?? draft?.due_date ?? null,
      papers,
      checks: checkLines(f),
      requestId: req?.id ?? null,
      ask: askMissing(f),
      linkLines: linkLines(f.link)
   };
   const papersWords = !papersRaw.length
      ? f.pass
         ? `Pass: “${f.pass.reason}”`
         : f.rule_on
           ? 'None asked'
           : 'Rule off'
      : missingP.length
        ? [
             notSent.length ? `Missing: ${notSent.map(shortPaper).join(', ')}` : '',
             needsFix.length ? `To fix or answer: ${needsFix.map(shortPaper).join(', ')}` : ''
          ]
             .filter(Boolean)
             .join(' · ')
        : ourP.length
          ? `${held ? 'We must look at' : ourP.every((p) => p.state === 'reading' || p.wait === 'claude') ? 'With Claude' : 'Our read failed'}: ${ourP.map(shortPaper).join(', ')}`
          : 'All in';
   const papersState = (stuck: boolean): StepState =>
      !papersRaw.length ? (f.pass ? 'done' : 'skip') : papersDone ? 'done' : stuck ? 'now' : 'todo';

   // Exits first: they are over.
   if (f.funded && !req && !draft) {
      return {
         ...base,
         amount: f.funded.amount,
         stage: 'funded',
         whose: 'nobody',
         since: f.funded.funded_at,
         headline: `Funded ${money(f.funded.amount)} on ${bkkDay(f.funded.funded_at)}.`,
         steps: steps({
            form: ['done', 'Filled', null],
            papers: ['done', papersRaw.length ? papersWords : '—', null],
            sent: ['done', `Sent ${bkkDay(f.funded.created_at)}`, f.funded.created_at],
            check: ['done', f.link ? 'Done' : '—', null],
            board: ['done', 'Listed', null],
            funded: ['done', `Funded ${bkkDay(f.funded.funded_at)}`, f.funded.funded_at]
         }),
         approve: null,
         canClose: false
      };
   }
   if (f.removed && !req && !draft) {
      const by = f.removed.via === 'internal' ? 'by the guard' : 'by the team';
      return {
         ...base,
         stage: 'removed',
         whose: 'nobody',
         since: f.removed.at,
         headline: `Removed ${by} on ${bkkDay(f.removed.at)}${f.removed.why ? `: ${f.removed.why}` : ''}.`,
         steps: steps({
            form: ['done', 'Filled', null],
            papers: [papersRaw.length && !papersDone ? 'bad' : 'skip', papersRaw.length ? papersWords : '—', null],
            sent: ['done', 'Sent', null],
            check: ['bad', `Removed ${bkkDay(f.removed.at)}`, f.removed.at],
            board: ['todo', '', null],
            funded: ['todo', '', null]
         }),
         approve: null,
         canClose: false
      };
   }

   // Can't borrow at all right now: say so before any paper talk. A request waiting for its video call is not
   // "not approved": approval comes after the call, so it shows as waiting for the call below.
   const waitingCall = req?.hold === 'awaiting_call' || req?.hold === 'no_show';
   // A form they never sent, and the team already said yes to a call: the call is the step, not a decision.
   const call = draft && f.access !== 'approved' && f.access !== 'rejected' ? callFirst(f.stuck) : null;
   if (draft && call) {
      return {
         ...base,
         stage: 'call',
         whose: call.ours ? 'us' : 'borrower',
         since: call.since ?? draft.updated_at,
         headline: call.line,
         steps: steps({
            form: ['done', `Last screen: ${loanRequestStopStepLabel(draft.stopped_at)}`, draft.updated_at],
            papers: [papersState(false), papersWords, null],
            sent: ['todo', '', null],
            check: ['now', call.words, call.since],
            board: ['todo', '', null],
            funded: ['todo', '', null]
         }),
         approve: null,
         canClose: false
      };
   }
   const blockedWhy =
      f.access === 'rejected'
         ? 'Account rejected: they can’t borrow.'
         : f.access !== 'approved' && !waitingCall
           ? req?.hold === 'awaiting_yes'
              ? 'They came to the call. Yes or no to a loan: Calls, After the call.'
              : 'Not approved to borrow yet: decide on their page first.'
           : !req && f.out
             ? `Still owes ${money(f.out.repay ?? f.out.amount)}${f.out.due_date ? ` (due ${bkkDay(f.out.due_date)})` : ''}: no new loan until it’s paid.`
             : null;
   if (blockedWhy) {
      const at = req?.created_at ?? draft?.updated_at ?? null;
      return {
         ...base,
         stage: 'blocked',
         // Not approved = ours to decide; still owes = theirs to pay; rejected = closed.
         whose: f.access === 'rejected' ? 'nobody' : f.access !== 'approved' ? 'us' : 'borrower',
         since: at,
         headline: blockedWhy,
         steps: steps({
            form: [req ? 'done' : 'now', req ? 'Filled' : `Stopped ${bkkDay(draft?.updated_at)}`, at],
            papers: [papersState(false), papersWords, null],
            sent: [req ? 'done' : 'todo', req ? `Sent ${bkkDay(req.created_at)}` : '', req?.created_at ?? null],
            check: ['bad', f.access === 'rejected' ? 'Rejected' : f.access !== 'approved' ? 'Not approved' : 'Owes a loan', null],
            board: ['todo', '', null],
            funded: ['todo', '', null]
         }),
         approve: null,
         canClose: f.access === 'approved' && !req
      };
   }

   // Started, not sent.
   if (draft) {
      const amountWords = draft.amount !== null && Number(draft.amount) < 1 ? `Amount is ${money(draft.amount)}` : null;
      const formWords = `Last screen: ${loanRequestStopStepLabel(draft.stopped_at)}`;
      const passApprove =
         f.rule_on && !f.pass && (missingP.length || ourP.length)
            ? {
                 label: 'Approve: let them send without the rest',
                 after: 'They can send now (one loan, 7 days). They are not told: message them to tap Send.'
              }
            : null;
      if (missingP.length) {
         return {
            ...base,
            stage: 'papers',
            whose: 'borrower',
            since: draft.updated_at,
            headline: `Not sent. The form wants: ${missingP.map((p) => `${shortPaper(p).toLowerCase()} (${lower(line(p).words)})`).join('; ')}.`,
            steps: steps({
               form: ['done', formWords, draft.updated_at],
               papers: ['now', papersWords, draft.updated_at],
               sent: ['todo', '', null],
               check: ['todo', '', null],
               board: ['todo', '', null],
               funded: ['todo', '', null]
            }),
            approve: passApprove,
            canClose: true
         };
      }
      if (ourP.length) {
         return {
            ...base,
            stage: 'our_check',
            whose: 'us',
            since: draft.updated_at,
            headline: `Not sent. Waiting on us: ${ourP.map((p) => `${shortPaper(p).toLowerCase()} (${lower(line(p).words)})`).join('; ')}.`,
            steps: steps({
               form: ['done', formWords, draft.updated_at],
               papers: ['now', papersWords, draft.updated_at],
               sent: ['todo', '', null],
               check: ['todo', '', null],
               board: ['todo', '', null],
               funded: ['todo', '', null]
            }),
            approve: passApprove,
            canClose: true
         };
      }
      return {
         ...base,
         stage: 'not_sent',
         whose: 'borrower',
         since: draft.updated_at,
         headline: amountWords
            ? `${amountWords}: nothing to lend, they need to type an amount.`
            : 'Everything is in, but they didn’t tap Send.',
         steps: steps({
            form: ['now', amountWords ?? formWords, draft.updated_at],
            papers: [papersState(false), papersWords, null],
            sent: ['todo', '', null],
            check: ['todo', '', null],
            board: ['todo', '', null],
            funded: ['todo', '', null]
         }),
         approve: null,
         canClose: true
      };
   }

   // Sent and still waiting.
   if (req) {
      const sent: [StepState, string, string | null] = ['done', `Sent ${bkk(req.created_at)}`, req.created_at];
      const form: [StepState, string, string | null] = ['done', 'Filled', null];
      const parkedApprove = { label: 'Approve: put it on the board', after: 'On the board now. Fund it from there.' };
      if (req.hold === 'awaiting_proof') {
         const l = f.link;
         // Whose move: they still owe something, or it's on us to look.
         const read = req.read ?? null;
         const theirs = missingP.length > 0 || isAsked(l) || read?.state === 'needs' || read?.state === 'question';
         // Everything that is left waits for Claude's next batch: nobody's move.
         const unread = ourP.filter((p) => p.state === 'reading' || p.wait === 'claude');
         const onlyReads = !theirs && !isAnswered(l) && unread.length === ourP.length && (unread.length > 0 || read?.state === 'unread');
         if (onlyReads) {
            const words = unread.length
               ? `Claude reads it at the next batch: ${unread.map(shortPaper).join(', ')}`
               : 'Claude reads their proof of income at the next batch';
            return {
               ...base,
               stage: 'our_check',
               whose: 'system',
               since: req.hold_since,
               headline: `Sent ${money(req.amount)}, off the board until its papers are read. ${words}.`,
               steps: steps({
                  form,
                  papers: [papersState(false), papersWords, null],
                  sent,
                  check: ['now', words, req.hold_since],
                  board: ['todo', '', null],
                  funded: ['todo', '', null]
               }),
               approve: parkedApprove,
               canClose: false
            };
         }
         const income = readWaitWords(read);
         const since = isAnswered(l) ? l?.submitted_at : isAsked(l) ? (l?.sent_at ?? l?.created_at) : req.hold_since;
         const checkWords = isAnswered(l)
            ? `They sent it back ${bkk(l?.submitted_at)}: nobody has looked`
            : isAsked(l)
              ? `Asked ${bkk(l?.sent_at ?? l?.created_at)}${l?.opened_at ? ', opened' : ', not opened'}`
              : ourP.length
                ? held
                   ? `A person must look: ${[...new Set(ourP.flatMap((p) => failedOn(p.id, f.checks)))].join('; ')}`
                   : 'Our reader failed: a person must look'
                : missingP.length
                  ? 'Waiting for their papers'
                  : income
                    ? `${income.charAt(0).toUpperCase()}${income.slice(1)}`
                    : 'Nobody has looked yet';
         return {
            ...base,
            stage: theirs && !isAnswered(l) && !ourP.length ? 'papers' : 'our_check',
            whose: theirs && !isAnswered(l) && !ourP.length ? 'borrower' : 'us',
            since: since ?? req.hold_since,
            headline: `Sent ${money(req.amount)}, off the board. ${checkWords}.${missingP.length ? ` Still missing: ${missingP.map(shortPaper).join(', ').toLowerCase()}.` : ''}`,
            steps: steps({
               form,
               papers: [papersState(theirs), papersWords, null],
               sent,
               check: ['now', checkWords, since ?? req.hold_since],
               board: ['todo', '', null],
               funded: ['todo', '', null]
            }),
            approve: parkedApprove,
            canClose: false
         };
      }
      if (req.hold === 'awaiting_call' || req.hold === 'no_show') {
         return {
            ...base,
            stage: 'call',
            whose: 'borrower',
            since: req.hold_since,
            headline: `Sent ${money(req.amount)}, off the board until their video call is done${req.hold === 'no_show' ? ' (they missed it)' : ''}.`,
            steps: steps({
               form,
               papers: [papersState(false), papersWords, null],
               sent,
               check: ['now', req.hold === 'no_show' ? 'Missed the call' : 'Call not done', req.hold_since],
               board: ['todo', '', null],
               funded: ['todo', '', null]
            }),
            approve: null,
            canClose: false
         };
      }
      // Turned down by a rule (request_decline): parked for a few minutes, then closed. Lenders never see it.
      if (req.hold === 'not_sent') {
         return {
            ...base,
            stage: 'our_check',
            whose: 'us',
            since: req.hold_since,
            headline: `Sent ${money(req.amount)}: a rule turned it down, so lenders can’t see it. It closes by itself.`,
            steps: steps({
               form,
               papers: [papersState(false), papersWords, null],
               sent,
               check: ['now', 'Turned down by a rule', req.hold_since],
               board: ['todo', '', null],
               funded: ['todo', '', null]
            }),
            approve: null,
            canClose: false,
            closesItself: true
         };
      }
      // Betting: a little, a lot of somebody we ask first or who paid us back before, or an amount nobody could read. A person
      // decides (request_decline).
      if (req.hold === 'team_check') {
         const php = Number(req.check?.bet_php ?? 0);
         const names = (req.check?.bet_names ?? []).slice(0, 3).join(', ');
         const hidden = req.check?.bet_hidden ?? [];
         const bet = `${php > 0 ? `₱${Math.round(php).toLocaleString('en-US')}${req.check?.bet_open ? ' or more' : ''} of betting` : req.check && !req.check.bet_open ? 'only money back from betting, no bets seen' : 'betting, amount not read'}${names ? ` (${names})` : ''}`;
         return {
            ...base,
            stage: 'our_check',
            whose: 'us',
            bet: true,
            since: req.hold_since,
            headline: hidden.length
               ? `Sent ${money(req.amount)}, off the board. May be hiding betting: ${hidden
                    .slice(0, 3)
                    .map((h) => `₱${Math.round(Number(h.php)).toLocaleString('en-US')} on ${h.d}`)
                    .join(', ')} is in an older history and not in the new one. Compare them.`
               : `Sent ${money(req.amount)}, off the board. Their history shows ${bet}: you decide.`,
            steps: steps({
               form,
               papers: [papersState(false), papersWords, null],
               sent,
               check: [
                  'now',
                  hidden.length
                     ? 'Betting may be hidden: a person must compare'
                     : `${php >= SMALL_BETS_UNDER ? 'A lot of' : php > 0 ? 'A little' : 'Some'} betting${php > 0 ? `, ₱${Math.round(php).toLocaleString('en-US')} in one paper` : ''}: a person must decide`,
                  req.hold_since
               ],
               board: ['todo', '', null],
               funded: ['todo', '', null]
            }),
            approve: parkedApprove,
            canClose: false
         };
      }
      if (req.hold === 'over_cap') {
         return {
            ...base,
            stage: 'our_check',
            whose: 'us',
            since: req.hold_since,
            headline: `Sent ${money(req.amount)}: more than their cap, so lenders can’t see it.`,
            steps: steps({
               form,
               papers: [papersState(false), papersWords, null],
               sent,
               check: ['now', 'Over their cap', req.hold_since],
               board: ['todo', '', null],
               funded: ['todo', '', null]
            }),
            approve: null,
            canClose: false
         };
      }
      // Every other hold. on_hold_since is what hides a request: 'rebooked' has none, so it really is on the board (below).
      // A payout has none either, but Moodeng is paying it, so it is not waiting for a lender's money.
      const paying = req.hold === 'id_payout_in_progress';
      const words = req.hold_since || paying ? holdWords(req.hold ?? 'on_hold') : null;
      if (words) {
         return {
            ...base,
            stage: 'our_check',
            whose: words.whose === 'them' ? 'borrower' : 'us',
            since: req.hold_since ?? req.created_at,
            headline: `Sent ${money(req.amount)}${req.hold_since ? ', off the board' : ''}: ${words.why}.`,
            steps: steps({
               form,
               papers: [papersState(false), papersWords, null],
               sent,
               check: ['now', words.badge, req.hold_since],
               board: ['todo', '', null],
               funded: ['todo', '', null]
            }),
            // admin_request_approve does not lift any of these.
            approve: null,
            canClose: false,
            paying
         };
      }
      return {
         ...base,
         stage: 'board',
         whose: 'lenders',
         since: req.created_at,
         headline: `On the board: ${money(req.amount)}, waiting for money.${missingP.length ? ` (Sent before the papers rule: ${missingP.map(shortPaper).join(', ').toLowerCase()} never sent.)` : ''}`,
         steps: steps({
            form,
            papers: [papersRaw.length ? (papersDone ? 'done' : 'todo') : 'skip', papersWords, null],
            sent,
            check: isLookedAt(f.link)
               ? ['done', `${appReview(f.link) ?? 'Looked at'} ${bkkDay(f.link?.reviewed_at)}`, f.link?.reviewed_at ?? null]
               : f.link?.reviewed_at
                 ? ['done', `Sent again ${bkkDay(f.link.submitted_at)}: nobody has looked`, f.link.submitted_at]
                 : ['done', 'Not needed', null],
            board: ['now', 'Waiting for money', req.created_at],
            funded: ['todo', '', null]
         }),
         approve: null,
         canClose: false
      };
   }

   // Nothing in motion that we can read (shouldn't happen: the query only returns people with one of the above).
   return {
      ...base,
      stage: 'blocked',
      whose: 'nobody',
      since: null,
      headline: 'Nothing waiting.',
      steps: steps({}),
      approve: null,
      canClose: false
   };
}

function steps(parts: Partial<Record<StepKey, [StepState, string, string | null]>>): Step[] {
   return STEP_KEYS.map((key) => {
      const p = parts[key];
      return { key, state: p?.[0] ?? 'todo', words: p?.[1] ?? '', at: p?.[2] ?? null };
   });
}

const WHOSE_ORDER: Record<Whose, number> = { us: 0, borrower: 1, system: 2, lenders: 3, nobody: 4 };
const STAGE_ORDER: Record<Stage, number> = { our_check: 0, papers: 1, not_sent: 2, call: 3, board: 4, blocked: 5, funded: 6, removed: 7 };

/** Our move first, then theirs, then lenders, then the finished ones; inside each, the longest waiting first. Pure. */
export function sortRows(rows: PipelineRow[]): PipelineRow[] {
   return [...rows].sort(
      (a, b) =>
         WHOSE_ORDER[a.whose] - WHOSE_ORDER[b.whose] ||
         STAGE_ORDER[a.stage] - STAGE_ORDER[b.stage] ||
         (a.since ? new Date(a.since).getTime() : Infinity) - (b.since ? new Date(b.since).getTime() : Infinity)
   );
}

/** How many in each stage. Pure. */
export function stageCounts(rows: PipelineRow[]): Record<Stage, number> {
   const out = Object.fromEntries(STAGES.map((s) => [s.key, 0])) as Record<Stage, number>;
   for (const r of rows) out[r.stage] += 1;
   return out;
}

/** Still in motion (not funded / removed). */
export const isActive = (r: PipelineRow) => r.stage !== 'funded' && r.stage !== 'removed';

export type GroupKey = 'us' | 'borrower' | 'reading' | 'board' | 'blocked' | 'funded' | 'removed';
/** 'us-older' = our move for more than a week (freshRequest.ts): its own list, so "Needs you" is about now. */
export type RowGroup = { key: GroupKey | 'us-older'; title: string; hint: string; folded: boolean; rows: PipelineRow[] };
const GROUPS: ReadonlyArray<Omit<RowGroup, 'rows'>> = [
   { key: 'us', title: 'Needs you', hint: '', folded: false },
   {
      key: 'us-older',
      title: 'Older than a week, still undecided',
      hint: 'They still wait for us. Not in the count on Home.',
      folded: false
   },
   { key: 'borrower', title: 'Waiting on them', hint: '', folded: false },
   {
      key: 'reading',
      title: 'Claude reads their papers',
      hint: 'Every 2 hours, 6 AM to 10 PM. A good one goes on the board by itself. Nothing to do.',
      folded: false
   },
   { key: 'board', title: 'On the board', hint: '', folded: false },
   { key: 'blocked', title: 'Can’t borrow now', hint: 'Rejected, or still owes a loan.', folded: true },
   { key: 'funded', title: 'Funded', hint: 'Last 7 days.', folded: true },
   { key: 'removed', title: 'Removed', hint: 'Last 7 days: by the team, or by the guard after 24 hours with nothing sent.', folded: true }
];

/** Which list a row is in. Anything that is our move goes first, whatever its stage. Pure. */
export function groupOf(r: PipelineRow): GroupKey {
   if (r.stage === 'funded' || r.stage === 'removed') return r.stage;
   if (r.whose === 'us') return 'us';
   if (r.whose === 'system') return 'reading';
   if (r.stage === 'blocked' || r.stage === 'board') return r.stage;
   return 'borrower';
}

/** Our move, and it came to us this week: what "Needs you", the sidebar and Home count. Pure. */
export const needsUsNow = (r: PipelineRow, now: number): boolean => groupOf(r) === 'us' && isFreshWork(r.since, now);

/**
 * The page's lists in reading order, empty ones left out; inside each, the order of sortRows. With `now`, what has been
 * our move for more than a week gets its own list. Pure.
 */
export function groupRows(rows: PipelineRow[], now?: number): RowGroup[] {
   const sorted = sortRows(rows);
   const listOf = (r: PipelineRow): RowGroup['key'] =>
      now !== undefined && groupOf(r) === 'us' && !needsUsNow(r, now) ? 'us-older' : groupOf(r);
   return GROUPS.map((g) => ({ ...g, rows: sorted.filter((r) => listOf(r) === g.key) })).filter((g) => g.rows.length > 0);
}

/**
 * The step a row stands on: the exit if there is one, else the stuck step. null = finished. When it is our move and a
 * paper is still missing too, that is our check: "Missing: Electric bill" would not say why it needs us. Pure.
 */
export const currentStep = (r: PipelineRow): Step | null =>
   r.steps.find((s) => s.state === 'bad') ??
   (r.whose === 'us' ? r.steps.find((s) => s.state === 'now' && s.key === 'check') : undefined) ??
   r.steps.find((s) => s.state === 'now') ??
   null;

/** The one line a row says: what it is stuck on. Closed, finished and never-sent ones say it as a sentence. Pure. */
export function rowWords(r: PipelineRow): string {
   const step = currentStep(r);
   return !step || r.stage === 'blocked' || r.stage === 'removed' || r.stage === 'not_sent' ? r.headline : step.words;
}
