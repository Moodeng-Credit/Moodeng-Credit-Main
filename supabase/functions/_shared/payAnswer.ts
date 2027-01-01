// The pay account, from the answer she already gives (George 2027-01-01 "build all"; switch pay_answer_rule in telegram_bot_settings, off | on).
//
// Only a money history was read as proof of income, and it shows under half the bottom of the income band she picked: often it is not the account her
// pay goes into. The interview already puts both numbers to her ("Your proof shows about ₱4,000 a month. You told us ₱15,000", said_vs_shown). Nothing new
// is asked here; her answer decides what follows:
//
//   "The proof is right", "that was sales", or her own explanation   nothing here: she is placed as before.
//   "It's in another account"   its history goes on the ONE list of what she still needs (papers_pay_lands, by name when she named it, with its first day:
//                               app_private.pay_answer_row). No tier from the low figure.
//   "I get the rest in cash"    the payslips, which are on that list for everybody with a job. No tier from the low figure.
//   no answer                   a person looks. She is asked nothing, and is placed as before.
//   the history shows under 28 days   that same history first (papers_history, on the list already), for "another account" and "cash".
//
// What is kept: intake_result.pay_wait. The ladder takes a paper read later by itself (app_private.limit_ceiling: an approved income paper counts first).
// The team reads one line. Pure, apart from payAnswerOn.
import { BANDS, historyDays, type IntakeAnswers, type IntakeReads, proofRead } from './intakeCards.ts';
import type { HoldCode, IntakeResult } from './intakeEvaluate.ts';

export const PAY_ANSWER_KEY = 'pay_answer_rule';
/** A history shorter than this is no month: its own missing days come first. */
const MONTH_DAYS = 28;
const HISTORIES = ['gcash_history', 'maya_history', 'bank_statement'];

export type PayWait = {
   /** papers_* = the row on the list we wait for; person = she gave no answer. */
   wait: 'papers_pay_lands' | 'papers_payslips' | 'papers_history' | 'person';
   answer: 'other_account' | 'cash' | null;
   /** What was read: gcash_history | maya_history | bank_statement. */
   kind: string;
   shown: number;
   line: string;
};
/** The interview's own question about the two numbers: was it put, and what came of it. */
export type GapAsked = { asked: boolean; answer: string | null };

/** The one call it makes; the website type-checks this file too, so no import of the whole client. */
// deno-lint-ignore no-explicit-any
type Db = { from(table: string): any };
/** Off when the switch is not "on", or cannot be read. Never throws. */
export async function payAnswerOn(svc: Db): Promise<boolean> {
   try {
      const { data, error } = await svc.from('telegram_bot_settings').select('value').eq('key', PAY_ANSWER_KEY).maybeSingle();
      return !error && String((data as { value?: string | null } | null)?.value ?? '').replace(/"/g, '').trim().toLowerCase() === 'on';
   } catch {
      return false;
   }
}

const peso = (n: number) => `₱${Math.round(n).toLocaleString('en-US')}`;
const KIND: Record<string, string> = { gcash_history: 'GCash', maya_history: 'Maya', bank_statement: 'bank history' };
/** The interview's tap, or what our AI understood from her own words (EXPLAIN_REASONS). */
const ANSWERS: Record<string, 'other_account' | 'cash'> = {
   other_account: 'other_account',
   'the rest is in another account': 'other_account',
   cash: 'cash',
   'the rest comes in cash': 'cash'
};
const SAID = { other_account: 'says the rest is in another account', cash: 'says the rest comes in cash' } as const;
const WAITS: Record<PayWait['wait'], string> = {
   papers_pay_lands: 'we wait for that account’s history, it is on their list',
   papers_payslips: 'we wait for a payslip, it is on their list',
   papers_history: 'the history is shorter than a month, so the rest of it comes first, it is on their list',
   person: 'a person looks, nothing was sent to them'
};

/** What we wait for, or null = placed as before. Pure. */
export const payAnswerWait = (a: IntakeAnswers, reads: IntakeReads, result: IntakeResult, gap: GapAsked | null): PayWait | null => {
   if (!a.band || result.outcome === 'not_yet') return null;
   const read = proofRead(a, reads);
   const shown = result.shownPhp;
   const low = BANDS[a.band].lo;
   if (!read?.doc_type || !HISTORIES.includes(read.doc_type) || !shown || shown <= 0 || shown >= low / 2) return null;
   const raw = gap?.answer ?? a.mismatch2?.v ?? a.mismatch?.v ?? null;
   const answer = raw ? (ANSWERS[raw] ?? null) : null;
   // She answered something else: placed as before. Never asked: nothing to go by either.
   if (!answer && (raw || !gap?.asked)) return null;
   // 0 = the days could not be read: nobody can say it is short.
   const days = historyDays(read);
   const wait = !answer ? 'person' : days > 0 && days < MONTH_DAYS ? 'papers_history' : answer === 'cash' ? 'papers_payslips' : 'papers_pay_lands';
   const line = `💼 Pay account: said ${BANDS[a.band].short}, their ${KIND[read.doc_type]} shows ${peso(shown)} a month; ${answer ? SAID[answer] : 'gave no answer'}; ${WAITS[wait]}.`;
   return { wait, answer, kind: read.doc_type, shown, line };
};

const TIER1: readonly HoldCode[] = ['tier1_pass', 'tier1_not_now'];
/** The result while we wait: no tier from the low figure, held. With no answer the placement stays, and a person looks. Pure. */
export const withPayWait = (result: IntakeResult, wait: PayWait | null): IntakeResult => {
   if (!wait) return result;
   if (wait.wait === 'person') return { ...result, holds: [...result.holds, 'pay_none'], outcome: 'held', pay_wait: wait };
   return {
      ...result,
      tier: null,
      group: null,
      start: null,
      mode: null,
      tier1: null,
      holds: [...result.holds.filter((h) => !TIER1.includes(h)), 'pay_paper'],
      outcome: 'held',
      pay_wait: wait
   };
};
/** A paper is awaited: the interview's own tier, worked out from the same low figure, does not count either. Pure. */
export const payWaitOf = (v: unknown): PayWait | null => {
   const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Partial<PayWait>) : null;
   return o && typeof o.wait === 'string' && typeof o.line === 'string' ? (o as PayWait) : null;
};
