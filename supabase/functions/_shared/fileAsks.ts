// The fixed questions on a file they sent (incomeDocs.ts): p2 "where did you get this payslip?", p3 "the history of the
// account this pay arrived in", p4 "a paper that shows your pay". They looked only at the person's last 8 sends in the
// app, so a payslip from sign-up, from a proof link or from the history step was asked for again (measured 2026-12-30:
// 18 of 42 pay paper asks, 11 people), and the two payslip questions came back on every new payslip.
// What we hold is read from the two places that already know it, never counted a second time here:
//   - the ONE list of what is still needed (stillNeeded.ts, public.still_needed_for);
//   - the papers the pay landing check loads from every door (payLanding.ts loadPayLandingInputs): the app, Messenger,
//     sign-up, the history step, proof links.
// ONE asker for a paper (George, 2026-12-29): when the list has a row for it, that row and its card ask, whatever its state, and no
// question here asks for it too. The list has no rows for some people (another country, the rule off): they are asked here as before.
// Could not look = the paper asks (p3, p4) are not made: we cannot say we do not hold it. Reads only; writes nothing.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import type { HistoryDoc, StoredRead } from './payLanding.ts';
import { fetchStillNeeded, type StillNeeded, waitsWithUs, weHold } from './stillNeeded.ts';

/** A send of theirs with questions on it, as far as these asks need it. */
export type AskRow = { questions?: unknown; answers?: unknown };

export type OnFile = {
   /** A readable payslip of theirs from any door, or payslips added up at sign-up. */
   payslip: boolean;
   /** Their money histories from every door; pages of one statement are one history (payLanding.historiesOf). */
   histories: HistoryDoc[];
   /** The ONE list. Null = none for this person, or it could not be read: then it says nothing. */
   needed: StillNeeded | null;
   /** Their other sends of the last 30 days. */
   asks: AskRow[];
};

/** An answer counts for this long: one screenshot is enough for all the payslips of a month. */
export const FIXED_ASK_DAYS = 30;
const LOOK_MS = 5_000;
const DAY = 86_400_000;

/**
 * The papers on file next to this send: not this send itself, and not the stored copy of a send in the app (that send is
 * in the list already, and a copy does not know that the team declined it). Pure.
 */
export const otherReads = (reads: StoredRead[], sendId: string): StoredRead[] =>
   reads.filter((r) => r.source !== 'scan:income_doc' && r.send !== sendId);

/** A readable payslip among them, or payslips we added up at sign-up. Pure. */
export const holdsPayslip = (reads: StoredRead[], signUpSlips: unknown[]): boolean =>
   signUpSlips.length > 0 || reads.some((r) => r.extracted?.doc_type === 'payslip' && r.extracted.readable !== false);

/** The list has this paper on file, or it waits with us: sent, answered about, or an unread file that is or may be it. Pure. */
export const listHolds = (needed: StillNeeded | null | undefined, paper: string): boolean => weHold(needed, paper) || waitsWithUs(needed, paper);

/** The list has a row for this paper, in whatever state: the row asks for it, or it is done. Pure. */
export const listAsks = (needed: StillNeeded | null | undefined, paper: string): boolean =>
   needed?.papers.some((p) => p.id === paper) === true;

/**
 * The row that asks for two months of pay, also from an earnings screen (Deel, Grab): the rest of the pay (p6). A seller's "Proof of what
 * you earn" is done with any one screen, so nobody asks for the rest there but p6. Pure.
 */
export const listAsksForPay = (needed: StillNeeded | null | undefined): boolean =>
   needed?.papers.some((p) => p.id === 'papers_payslips' && p.label === 'Payslips for the whole month') === true;

/**
 * The list without the send we are reading right now. Until its read is saved it is an unread file on the list too, and
 * it would answer our questions about itself: "the pay paper may be in", when this is that file. Pure.
 */
export const withoutThisSend = (needed: StillNeeded | null, sendId: string): StillNeeded | null =>
   needed && {
      ...needed,
      papers: needed.papers.map((p) => {
         if (p.received?.ref !== sendId) return p;
         // Only a paper that was missing gets `received`, so without the file it is missing again.
         const { received: _file, wait: _turn, ...rest } = p;
         return { ...rest, state: 'missing' };
      })
   };

const rowsOf = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
/**
 * They already answered this fixed question on another send, or skipped it (the app saves that as an answer: paperQuestions.ts
 * SKIPPED_ANSWER): it is not put to them again. Pure.
 */
export const answeredBefore = (questionId: string, rows: AskRow[]): boolean =>
   rows.some(
      (r) =>
         rowsOf<{ id?: unknown }>(r.questions).some((q) => q?.id === questionId) &&
         rowsOf<{ id?: unknown; a?: unknown }>(r.answers).some((a) => a?.id === questionId && typeof a.a === 'string' && a.a.trim() !== '')
   );

/** Why the pay paper (p4) is not asked for, for the log. Null = ask. Pure. */
export const payPaperHeld = (onFile: OnFile | null): string | null =>
   !onFile
      ? 'could not look at what is on file'
      : onFile.payslip
        ? 'a payslip is on file'
        : listHolds(onFile.needed, 'papers_payslips')
          ? 'the list has their pay paper'
          : listAsks(onFile.needed, 'papers_payslips')
            ? 'the list asks for it'
            : answeredBefore('p4', onFile.asks)
              ? 'they answered this on another send'
              : null;

/**
 * Why the history with this payday (p3) is not asked for, for the log. Null = ask. `covers` = the salary check itself
 * (incomeDocs.hasHistoryForPayday) over the histories from every door. Pure.
 */
export const paydayHistoryHeld = (onFile: OnFile | null, covers: (histories: HistoryDoc[]) => boolean): string | null =>
   !onFile
      ? 'could not look at what is on file'
      : covers(onFile.histories)
        ? 'a history on file covers this payday'
        : listHolds(onFile.needed, 'papers_history')
          ? 'the list has their history'
          : listHolds(onFile.needed, 'papers_pay_lands')
            ? 'the list has where their pay arrives'
            : listAsks(onFile.needed, 'papers_history') || listAsks(onFile.needed, 'papers_pay_lands')
              ? 'the list asks for it'
              : answeredBefore('p3', onFile.asks)
                ? 'they answered this on another send'
                : null;

/**
 * What we hold for one person, from every door. Null = it could not be read whole (a source failed, more papers than are
 * read, or it took longer than 5 seconds). Never throws.
 */
export const loadOnFile = async (svc: SupabaseClient, userId: string, sendId: string, waitMs = LOOK_MS): Promise<OnFile | null> => {
   let timer: ReturnType<typeof setTimeout> | undefined;
   try {
      const look = (async (): Promise<OnFile | null> => {
         // Loaded when needed: payLanding.ts imports incomeDocs.ts, which imports this file.
         const { historiesOf, loadPayLandingInputs } = await import('./payLanding.ts');
         // In a function of its own: a client that throws must not leave the other two reads without a catch.
         const asksOf = async () =>
            await svc
               .from('income_documents')
               .select('questions, answers')
               .eq('user_id', userId)
               .neq('id', sendId)
               .gte('created_at', new Date(Date.now() - FIXED_ASK_DAYS * DAY).toISOString())
               .order('created_at', { ascending: false })
               .limit(40);
         const [papers, needed, asks] = await Promise.all([loadPayLandingInputs(svc, userId), fetchStillNeeded(svc, userId), asksOf()]);
         if (papers.failed || papers.capped || asks.error) {
            console.warn(
               'file asks: what is on file was not read whole',
               papers.failed ?? asks.error?.message ?? 'more papers than are read'
            );
            return null;
         }
         const theirs = otherReads(papers.reads, sendId);
         return {
            payslip: holdsPayslip(theirs, papers.slips),
            histories: historiesOf(theirs),
            needed: withoutThisSend(needed, sendId),
            asks: (asks.data ?? []) as AskRow[]
         };
      })();
      const late = new Promise<null>((ok) => {
         timer = setTimeout(() => {
            console.warn('file asks: what is on file took too long to read');
            ok(null);
         }, waitMs);
      });
      return await Promise.race([look, late]);
   } catch (err) {
      console.warn('file asks: what is on file was not read', err instanceof Error ? err.message : err);
      return null;
   } finally {
      clearTimeout(timer);
   }
};
