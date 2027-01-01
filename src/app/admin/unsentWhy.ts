// Why a borrower has not sent a loan request yet, in the team's words (Admin → Requests → "Started, not sent", and
// the person page). The facts come from public.admin_unsent_why (migration 20261218040000); this file is pure.
import { type CheckLine, checkLines, failedOn, type NotChecked, type PaperCheck } from '@/app/admin/paperCheckLines';

export type WhyPaper = {
   id: string;
   label: string;
   state: 'missing' | 'reading' | 'not_enough' | 'waiting_team' | 'done' | string;
   code?: string | null;
   days?: number | null;
   none?: 'offer' | 'said';
   cash?: 'offer' | 'said';
   ask?: { open?: Array<{ q: string; optional?: boolean }> };
   checking?: boolean;
   whose?: { who?: string | null; name?: string | null };
   /** 'claude' = sent, and in Claude's waiting line. */
   wait?: string | null;
};

/** Sent before we had read their proof of income: what still keeps it off the board (app_private.request_read_state). */
export type ReadWait = { state: 'unread' | 'question' | 'needs' | 'team'; missing?: string | null } | null;
/** The same, in the team's words. Pure. */
export const readWaitWords = (r: ReadWait | undefined): string | null =>
   !r
      ? null
      : r.state === 'unread'
        ? 'proof of income: Claude reads it at the next batch'
        : r.state === 'question'
          ? 'proof of income: our AI asked them something, not answered'
          : r.state === 'needs'
            ? 'proof of income: read, not enough for this amount. The app asks them for a clearer one'
            : 'proof of income: read, not enough. Something else came in since, a person decides';

/** Where someone who is not approved yet stands (app_private.person_stage, the same words as Stuck people). */
export type StuckFact = {
   stage: string;
   whose: 'us' | 'them' | 'system' | 'nobody' | string;
   blocker: string | null;
   since: string | null;
   line: string | null;
};

export type UnsentWhy = {
   access: string | null;
   /** Only for people who are neither approved nor rejected (public.admin_unsent_why). */
   stuck?: StuckFact | null;
   limit: number | null;
   rule_on: boolean;
   park: boolean;
   pass: { reason: string; ends_at: string; by: string | null } | null;
   papers: WhyPaper[] | null;
   sent: { id: string; amount: number; hold: string | null; hold_since: string | null; created_at: string; read?: ReadWait } | null;
   out: { id: string; amount: number; repay: number | null; due_date: string | null } | null;
   /** What the paper checks found (public.admin_paper_checks). */
   checks?: PaperCheck[];
   /** Papers nobody fully checked: photos not read for betting, a paper our AI could not read (the same read). */
   not_checked?: NotChecked[];
   /** That read failed: the card says so instead of looking clean. */
   checks_failed?: boolean;
};

export type Tone = 'bad' | 'warn' | 'wait' | 'good';

export type PaperLine = { label: string; words: string; tone: Tone };

export type Verdict = {
   /** One line: where it stands. */
   headline: string;
   tone: Tone;
   /** Each paper the form wants, with where it stands. Empty = the papers rule doesn't apply to them. */
   papers: PaperLine[];
   /** What our checks found on the papers they sent: what nobody checked first, then failed checks and loans on a payslip. */
   checks: CheckLine[];
   /** Approve = the team's papers pass (one loan, 7 days). null = no button (nothing it would change). */
   approve: { label: string; after: string } | null;
   /** A request they already sent that is still waiting: Reject opens it in "Loan request review". */
   sentId: string | null;
   /** Nothing sent and they're approved: Reject = the kind "we can't offer" message, no new requests. */
   turnDown: boolean;
};

const CODE_WORDS: Record<string, string> = {
   short_history: 'history too short',
   old_history: 'history too old',
   half_month: 'only half the month',
   unreadable: "we couldn't read it",
   cut_off: 'amounts cut off',
   garbled_print: 'garbled print, looks AI-made',
   wrong_paper: 'wrong paper',
   locked_pdf: 'PDF has a password',
   no_money: 'no money in it',
   short_earnings: 'pay too low on it'
};

const money = (n: number | null | undefined) =>
   n === null || n === undefined ? '—' : `$${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

const day = (iso: string | null | undefined) => {
   if (!iso) return '—';
   const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
   const d = m && iso.length <= 10 ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : new Date(iso);
   return d.toLocaleDateString('en-US', { timeZone: iso.length <= 10 ? 'UTC' : 'Asia/Bangkok', month: 'short', day: 'numeric' });
};

const dueDay = (iso: string | null | undefined) => (iso ? day(iso.slice(0, 10)) : '—');

/** Where one paper stands. `checks` = what the paper checks found, so a held paper says why. Pure. */
export function paperLine(p: WhyPaper, checks?: readonly PaperCheck[]): PaperLine {
   // (one they may leave open holds nothing up)
   const open = p.ask?.open?.filter((q) => q.optional !== true).length ?? 0;
   if (open > 0) return { label: p.label, words: `Our AI asked ${open} question${open === 1 ? '' : 's'}, not answered`, tone: 'warn' };
   if (p.whose && !p.whose.who) return { label: p.label, words: "In another name: they haven't said whose", tone: 'warn' };
   if (p.state === 'done') return { label: p.label, words: p.checking ? 'OK (a newer send is being read)' : 'OK', tone: 'good' };
   if (p.none === 'said') return { label: p.label, words: 'They said they have none: a person decides', tone: 'wait' };
   if (p.cash === 'said') return { label: p.label, words: 'They said they are paid in cash: a person decides', tone: 'wait' };
   if (p.state === 'missing') return { label: p.label, words: 'Not sent', tone: 'bad' };
   if (p.state === 'reading') return { label: p.label, words: 'Sent, being read', tone: 'wait' };
   const failed = p.state === 'waiting_team' ? failedOn(p.id, checks) : [];
   if (failed.length) return { label: p.label, words: `Sent, a person must look: ${failed.join('; ')}`, tone: 'wait' };
   if (p.state === 'waiting_team' && p.wait === 'claude')
      return { label: p.label, words: 'Sent, Claude reads it at the next batch', tone: 'wait' };
   if (p.state === 'waiting_team') return { label: p.label, words: 'Sent, our read failed: a person must look', tone: 'wait' };
   if (p.state === 'not_enough') {
      const why = p.code === 'short_history' && p.days ? `history shows ${p.days} days` : (CODE_WORDS[p.code ?? ''] ?? 'needs a fix');
      return { label: p.label, words: `Sent, not enough: ${why}`, tone: 'warn' };
   }
   return { label: p.label, words: p.state, tone: 'wait' };
}

/** The check step for someone whose call comes first, by person_stage's blocker. */
const CALL_WORDS: Record<string, string> = {
   call_not_booked: 'No call booked yet',
   call_slot_released: 'Call not confirmed, none booked now',
   call_booked: 'Call booked',
   call_missed: 'Missed the call',
   call_no_outcome: 'Call over: nobody marked how it went',
   call_done_no_decision: 'Call done: yes or no?'
};

/**
 * Not approved to borrow, but the team's yes for a call is in (or a call is booked): the call is what they wait for, so
 * "decide on their page first" would be wrong. null = not that. Pure.
 */
export function callFirst(s: StuckFact | null | undefined): { line: string; words: string; ours: boolean; since: string | null } | null {
   if (!s || (s.stage !== 'book_call' && s.stage !== 'call')) return null;
   const words = CALL_WORDS[s.blocker ?? ''] ?? 'Waiting for the call';
   return { line: s.line || `${words}.`, words, ours: s.whose === 'us', since: s.since };
}

/**
 * The whole read for one person. `draftAmount` is what the unsent form holds (null on the person page when there is
 * no draft). Pure.
 */
export function unsentVerdict(why: UnsentWhy | null | undefined, draftAmount: number | null): Verdict | null {
   if (!why) return null;
   const papers = (why.papers ?? []).map((p) => paperLine(p, why.checks));
   const checks = checkLines(why);
   const blocking = papers.filter((p) => p.tone !== 'good');
   const missing = papers.filter((p) => p.tone === 'bad' || p.tone === 'warn');
   const base = { papers, checks, approve: null, sentId: null, turnDown: false } as const;

   if (why.access === 'rejected') return { ...base, headline: 'Account rejected: they can’t borrow', tone: 'bad' };
   const call = why.access !== 'approved' && !why.sent ? callFirst(why.stuck) : null;
   if (call) return { ...base, headline: call.line, tone: call.ours ? 'warn' : 'wait' };
   if (why.access !== 'approved') return { ...base, headline: 'Not approved to borrow yet (decide on their page first)', tone: 'warn' };

   // A pass lifts the papers rule for one loan; while it lasts nothing more is asked.
   const passLine = why.pass ? ` Pass given${why.pass.by ? ` by ${why.pass.by}` : ''}: “${why.pass.reason}”.` : '';
   const canPass = why.rule_on && !why.pass;

   if (why.sent) {
      const sent = `Sent ${money(why.sent.amount)} on ${day(why.sent.created_at)}`;
      if (why.sent.hold === 'awaiting_proof') {
         const income = readWaitWords(why.sent.read);
         const what = blocking.length
            ? blocking.map((p) => `${p.label.toLowerCase()} (${p.words.toLowerCase()})`).join('; ')
            : (income ?? 'nobody has looked yet');
         return {
            papers,
            checks,
            headline: `${sent}. Off the board, waiting on papers: ${what}.${passLine}`,
            tone: 'wait',
            approve: canPass ? { label: 'Approve: put it on the board', after: 'It goes on the board now. Fund it from there.' } : null,
            sentId: why.sent.id,
            turnDown: false
         };
      }
      if (why.sent.hold === 'awaiting_call') {
         return { ...base, headline: `${sent}. Off the board until their call is marked done.`, tone: 'wait', sentId: why.sent.id };
      }
      if (why.sent.hold === 'awaiting_yes') {
         return {
            ...base,
            headline: `${sent}. Off the board: they came to the call and wait for our yes or no.`,
            tone: 'warn',
            sentId: why.sent.id
         };
      }
      if (why.sent.hold === 'over_cap') {
         return { ...base, headline: `${sent}. Off the board: more than their cap.`, tone: 'warn', sentId: why.sent.id };
      }
      return { ...base, headline: `${sent}. It's on the board, waiting for money.`, tone: 'good', sentId: why.sent.id };
   }

   if (why.out) {
      return {
         ...base,
         turnDown: true,
         headline: `Still owes ${money(why.out.repay ?? why.out.amount)} (due ${dueDay(why.out.due_date)}): no new loan until it’s paid`,
         tone: 'warn'
      };
   }
   if (draftAmount !== null && draftAmount < 1) {
      return {
         ...base,
         turnDown: true,
         headline: `The amount is ${money(draftAmount)}: nothing to lend, they need to type an amount`,
         tone: 'warn'
      };
   }
   if (missing.length) {
      return {
         papers,
         checks,
         headline: `Can’t send yet: ${missing.map((p) => `${p.label.toLowerCase()} (${p.words.toLowerCase()})`).join('; ')}.${passLine}`,
         tone: 'bad',
         approve: canPass
            ? { label: 'Approve: let them send without it', after: 'They can send now. They are not told: message them to tap Send.' }
            : null,
         sentId: null,
         turnDown: true
      };
   }
   if (blocking.length) {
      return {
         papers,
         checks,
         headline: `Waiting on us: ${blocking.map((p) => `${p.label.toLowerCase()} (${p.words.toLowerCase()})`).join('; ')}.${passLine}`,
         tone: 'wait',
         approve: canPass
            ? { label: 'Approve: let them send', after: 'They can send now. They are not told: message them to tap Send.' }
            : null,
         sentId: null,
         turnDown: true
      };
   }
   return { ...base, turnDown: true, headline: `Nothing stops them: they just didn’t tap Send.${passLine}`, tone: 'good' };
}
