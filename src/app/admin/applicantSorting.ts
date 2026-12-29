import { approveCleanForLoan } from '@/app/admin/adminSupabase';
import { CALL_LOCKED, isSpendingLocked } from '@/app/admin/spendingSeen';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

import type { AskDraft, AskQuestion, AskSent } from '../../../supabase/functions/_shared/applicantAskWords';
import type { Applicant, ApplicantsPage } from '../../../supabase/functions/_shared/newApplicantsList';

// New applicants → Sort: everyone who finished their pre-screening and waits for a yes or no, put into Approve, Ask them
// or Reject.
// Nothing happens while names are moved. Confirm runs the same decision as the pre-screening card's buttons
// (decide_pre_screening): yes = told to book their call (not a loan yet), no = the account is turned down with a message.
// Yes for someone who sent everything and has nothing odd = they can borrow now, no call (approveCleanForLoan).
// Ask them = one question on their own page (_shared/applicantAsk.ts); they stay on the board, undecided.

export type SortSide = 'yes' | 'no' | 'ask';
export type SortMove = {
   userId: string;
   screenId: string;
   name: string;
   side: SortSide;
   reason: string | null;
   /** Yes only: all clean, so this yes is for a loan, without a call. */
   loan?: true;
   /** Ask them only: the question; null = the one they never answered, once more. */
   ask?: AskQuestion | null;
};
/** warn = it went through, but the team should know something (nobody could be reached). */
export type SortResult = { userId: string; ok: boolean; text: string; warn?: boolean };

/** The same list as the Telegram card (preScreening.ts NOT_FIT_REASONS): the reason teaches the AI. */
export const NOT_FIT_REASONS = [
   'Vague answers',
   'Loan for sick family',
   'Paying other loans',
   'Income doesn’t match',
   'Fake-looking document',
   'Other'
] as const;

export const loadWaiting = async (): Promise<Applicant[]> => {
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('loan-weekly-digest', {
      body: { event: 'new_applicants', view: true, waiting: true }
   });
   const got = (data ?? {}) as Partial<ApplicantsPage> & { waiting?: boolean };
   if (error || got.waiting !== true || !Array.isArray(got.people)) throw new Error('The list did not load.');
   return got.people;
};

const askDoor = async (body: object): Promise<unknown> => {
   const { data, error } = await getSupabaseBrowserClient().functions.invoke('loan-weekly-digest', {
      body: { event: 'new_applicants', view: true, ...body }
   });
   if (error || typeof (data as { ok?: unknown } | null)?.ok !== 'boolean') throw new Error('That did not work.');
   return data;
};

/** The question we would ask this person. Nothing is saved or sent. */
export const draftAsk = async (screenId: string): Promise<AskDraft> => (await askDoor({ ask: 'draft', id: screenId })) as AskDraft;

const sendAsk = async (move: SortMove): Promise<SortResult> => {
   const { userId } = move;
   try {
      const got = (await askDoor({ ask: 'send', id: move.screenId, question: move.ask ?? null })) as AskSent;
      return got.ok
         ? { userId, ok: true, text: got.text, ...(got.ways.length ? {} : { warn: true }) }
         : { userId, ok: false, text: got.why };
   } catch {
      // The answer got lost, not always the question: never say that nothing went out.
      return { userId, ok: false, text: 'No answer came back. Reload the page and look before you ask again.' };
   }
};

const approveLoan = async (move: SortMove): Promise<SortResult> => {
   const { userId } = move;
   try {
      const got = await approveCleanForLoan(move.screenId);
      return { userId, ok: got.ok, text: got.summary };
   } catch {
      // The answer got lost, not always the yes: never say that nothing went out.
      return { userId, ok: false, text: 'No answer came back. Open the person and check before you try again.' };
   }
};

type Now = {
   id: string;
   status: string;
   team_decision: 'good' | 'not_fit' | null;
   team_decided_by: string | null;
   user: { loan_access_status: string | null } | null;
};

/** Someone else (or the AI) may have decided since the list loaded: that answer stays. Null = still open. Pure. */
export const alreadyDecided = (now: Now | undefined): string | null => {
   if (!now) return 'Not found any more: reload the list.';
   const by = now.team_decided_by ? ` by ${now.team_decided_by}` : '';
   if (now.team_decision) return `Already ${now.team_decision === 'good' ? 'approved for call' : 'turned down'}${by}. Nothing changed.`;
   if (now.user?.loan_access_status === 'rejected') return 'Already turned down. Nothing changed.';
   if (now.user?.loan_access_status === 'approved') return 'Already approved to borrow. Nothing changed.';
   return null;
};

const readNow = async (ids: string[]): Promise<Map<string, Now>> => {
   const { data, error } = await getSupabaseBrowserClient()
      .from('pre_screenings')
      .select('id, status, team_decision, team_decided_by, user:users(loan_access_status)')
      .in('id', ids);
   if (error) throw new Error('Could not check them first, so nothing was sent. Try again.');
   return new Map(((data ?? []) as unknown as Now[]).map((row) => [row.id, row]));
};

/** Runs the moves one by one; tells the page after each. A person someone else decided meanwhile is left as they are. */
export const runMoves = async (moves: SortMove[], onResult?: (result: SortResult) => void): Promise<SortResult[]> => {
   const now = await readNow(moves.map((m) => m.screenId));
   const results: SortResult[] = [];
   for (const move of moves) {
      let row = now.get(move.screenId);
      // The ones before took a while: someone may have decided this one meanwhile. (A question is checked by the server.)
      if (results.length && move.side !== 'ask') {
         try {
            row = (await readNow([move.screenId])).get(move.screenId);
         } catch {
            const missed = { userId: move.userId, ok: false, text: 'Could not check them first, so nothing was sent. Try again.' };
            results.push(missed);
            onResult?.(missed);
            continue;
         }
      }
      const taken = alreadyDecided(row);
      let result: SortResult;
      if (taken) result = { userId: move.userId, ok: false, text: taken };
      else if (move.side === 'ask') result = await sendAsk(move);
      else if (move.side === 'yes' && move.loan) result = await approveLoan(move);
      else {
         const { error } = await getSupabaseBrowserClient().rpc('decide_pre_screening', {
            p_id: move.screenId,
            p_decision: move.side === 'yes' ? 'good' : 'not_fit',
            p_reason: move.side === 'no' ? move.reason : null
         });
         result = error
            ? {
                 userId: move.userId,
                 ok: false,
                 text: isSpendingLocked(error)
                    ? `We have not seen the account they spend from. ${CALL_LOCKED}`
                    : 'That did not save. Try again.'
              }
            : {
                 userId: move.userId,
                 ok: true,
                 text: move.side === 'yes' ? 'Approved for call. The message to book it is on its way.' : 'Turned down'
              };
      }
      results.push(result);
      onResult?.(result);
   }
   return results;
};

/** A no closes the account a few seconds after it is saved. The names where that has not happened. */
export const notClosedYet = async (moves: SortMove[]): Promise<string[]> => {
   const no = moves.filter((m) => m.side === 'no');
   if (!no.length) return [];
   const now = await readNow(no.map((m) => m.screenId));
   return no.filter((m) => now.get(m.screenId)?.user?.loan_access_status !== 'rejected').map((m) => m.name);
};
