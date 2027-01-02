// Held people get asked (George, 2026-12-24: "how to get them unstuck automatically and then finish them off").
// Someone at or above the auto ✅ bar with a red flag was left with "Your call" under the card. Nobody asked them, so
// two good sign-ups (86 and 100) sat there. Now a worry they can explain in a few words is asked on Messenger, and the
// follow-up loop (preScreeningAsk.evaluateFollowup) reads the answer and finishes. What only a person can judge (a fake
// or borrowed paper, gambling, a sick relative…) waits for the team as before. A flag that is our own failure (our AI
// was down, a paper not read yet) is checked again by itself.
//
// Pure rules only; the I/O is in preScreeningAsk.ts and heldAgain.ts.
import { isAgentOpen } from './gamingAnswer.ts';
import { askedOnPage } from './preScreenLoop.ts';

/** The AI red-flag check's codes, as the team reads them. */
export const FLAG_LABEL: Record<string, string> = {
   name_mismatch: 'name on the document doesn’t match',
   fake_document: 'document looks fake or edited',
   sick_family: 'loan for a sick family member',
   debt_cycle: 'borrowing to repay other loans',
   allowance_only: 'money is only allowance / family support',
   mule_or_gambling: 'possible mule / gambling account (money doesn’t fit them)',
   // George 2026-12-04: an "entrepreneur" sent CEO payslips from his own company (₱146k/month) for a $15 loan,
   // said he just wanted to "understand the process", and never paid.
   self_issued_proof: 'payslip from their own business (self-issued, not proof)',
   no_real_need: 'doesn’t need a small loan (big income / just testing us)'
};
export const AI_CHECK_FAILED = 'the AI red-flag check didn’t run';
/**
 * Gemini is off and the check is in Claude's line (signupGrader.ts claudeChecksFlags): the batch answers it, and the wake
 * (heldAgain.ts wakeHeld) runs the check again. Ours, like a check that did not run, but waiting uses up no try.
 */
export const AI_CHECK_WAITS = 'the AI red-flag check waits for Claude’s next batch';

/** Added to the medical flag when their own answers disagree about it. */
export const MEDICAL_MIXED = 'their answers disagree: no more costs, but the loan is for a coming cost';
/**
 * They said there is nothing more to pay AND that the loan is for a cost still to come. One of the two is a wrong tap,
 * so they are asked which is right (prescreenV2 "consistent"; the AI missed it on 2026-12-24). Pure.
 */
export const medicalMixed = (answers: unknown): boolean => {
   const a = (Array.isArray(answers) ? answers : []).find((x) => (x as { q?: unknown } | null)?.q === 'medical') as
      | { text?: unknown; choice?: unknown }
      | undefined;
   return typeof a?.text === 'string' && /more costs: no\b/i.test(a.text) && (a.choice === 'future' || a.choice === 'ongoing');
};

export type HeldKind =
   /** They can explain it, and their answer can settle it. */
   | 'ask'
   /** They are asked, and then a person decides with the answer. */
   | 'ask_person'
   /** Our own failure: checked again by itself. */
   | 'ours'
   /** Only a person can judge it. */
   | 'person';

const BETTING = /gambl|casino|\bbets?\b|betting|okbet|sabong|\bslots?\b|lott?o|bingo|poker|arena ?plus|color game|jili|wager|🎰/i;
/** Is this flag or question about betting? Pure. */
export const aboutBetting = (text: string): boolean => BETTING.test(text);
const OURS = /check didn’t run$|check waits for Claude’s next batch$|^🎰 Gambling check couldn’t read|couldn’t be checked for gambling$|has not been read yet$|^🔎 Not looked at: /;
/** Betting found in the history they sent (statementGambling.gamblingRedFlag). */
export const HISTORY_BETS = /^🎰 (?:Gambling|Small betting|Betting) in their statement/;
const isLabel = (flag: string, code: string) => flag.startsWith(FLAG_LABEL[code]);

/** Who can settle this red flag. Anything not known here waits for a person. Pure. */
export const heldKind = (flag: string): HeldKind => {
   // They told us they work as an agent for a betting site: what kind, which site and how much is asked first (George 2026-12-26).
   if (isAgentOpen(flag)) return 'ask_person';
   if (OURS.test(flag)) return 'ours';
   if (isLabel(flag, 'debt_cycle') || isLabel(flag, 'allowance_only') || isLabel(flag, 'no_real_need')) return 'ask';
   if (isLabel(flag, 'mule_or_gambling')) {
      const why = flag.slice(FLAG_LABEL.mule_or_gambling.length).trim();
      return why && !BETTING.test(why) ? 'ask_person' : 'person';
   }
   if (flag.startsWith('medical:') && flag.endsWith(MEDICAL_MIXED)) return 'ask_person';
   return 'person';
};

/** What happens to someone with these flags: one that needs a person holds them all. Pure. */
export const heldPlan = (flags: string[]): 'none' | 'ask' | 'again' | 'person' => {
   // An agent's own account shows betting sites: that is what we ask them about, so it does not stop the questions.
   const agent = flags.some(isAgentOpen);
   const kinds = flags.map((f) => (agent && HISTORY_BETS.test(f) ? 'ask_person' : heldKind(f)));
   if (!kinds.length) return 'none';
   if (kinds.includes('person')) return 'person';
   return kinds.includes('ours') ? 'again' : 'ask';
};

export type AutoCheck = {
   stage?: string;
   result?: string;
   score?: number;
   bar?: number;
   flags?: unknown;
   at?: string;
   /** How many times the check ran (heldAgain.ts stops after a few). */
   runs?: number;
} | null;
export const flagsOf = (c: AutoCheck | undefined): string[] =>
   Array.isArray(c?.flags) ? (c!.flags as unknown[]).filter((f): f is string => typeof f === 'string') : [];

/** Is this only the AI saying again that betting money goes through an agent's account? Pure. */
export const saysBetting = (flag: string): boolean => isLabel(flag, 'mule_or_gambling') && BETTING.test(flag.slice(FLAG_LABEL.mule_or_gambling.length));
/** Held for money that does not fit them, with no betting named: they are asked what it is. Pure. */
export const oddMoneyHeld = (worries: string[]): boolean => worries.some((f) => isLabel(f, 'mule_or_gambling') && heldKind(f) === 'ask_person');

/** The worries that held them and that they can explain: asked first, and their answers must clear them. Pure. */
export const heldWorries = (c: AutoCheck | undefined): string[] =>
   c?.stage === 'grade' && c.result === 'held' ? flagsOf(c).filter((f) => ['ask', 'ask_person'].includes(heldKind(f))) : [];

/** Worries that still go to a person after they answered, unless the check says them again itself. Pure. */
export const personAfter = (worries: string[], flags: string[]): string[] =>
   worries.filter((w) => heldKind(w) === 'ask_person' && !flags.some((f) => f.split(' (')[0] === w.split(' (')[0]));

export const RUN_AGAIN_DAYS = 7;
export const MAX_RUNS = 3;
const GAP_MS = 25 * 60_000;
export type HeldRow = {
   status: string;
   user_id: string | null;
   team_decision: string | null;
   team_card: unknown;
   graded_at: string | null;
   followup_sent_at: string | null;
   auto_check: AutoCheck;
   asks?: Record<string, unknown> | null;
};
/**
 * Run the check again for this one? Held only by our own failures, and those are over (`nowPlain` = the flags the row
 * shows today, without the AI check), or the question about their worry never went out (then once more). Nobody decided,
 * nothing asked, at most MAX_RUNS. Pure.
 */
export const heldDue = (r: HeldRow, nowPlain: string[], now: number): boolean => {
   const c = r.auto_check;
   if (r.status !== 'graded' || r.team_decision || !r.user_id || !r.team_card || r.followup_sent_at || askedOnPage(r.asks)) return false;
   if (c?.stage !== 'grade' || c.result !== 'held' || (c.runs ?? 1) >= MAX_RUNS) return false;
   if (!r.graded_at || now - Date.parse(r.graded_at) > RUN_AGAIN_DAYS * 86_400_000) return false;
   if (c.at && now - Date.parse(c.at) < GAP_MS) return false;
   // In Claude's line: its own wake starts it (waitsForCheck), whatever else holds them.
   if (flagsOf(c).includes(AI_CHECK_WAITS)) return false;
   const plan = heldPlan(flagsOf(c));
   if (plan === 'ask') return (c.runs ?? 1) < 2;
   if (plan !== 'again') return false;
   // A photo or paper of theirs is still not read: its own retry runs first.
   return !nowPlain.some((f) => heldKind(f) === 'ours');
};

/** A wake right after the batch: long enough that a run which put the question in the line is over. */
export const CHECK_WAKE_GAP_MS = 2 * 60_000;
/**
 * Does this one's red-flag check wait in Claude's line (AI_CHECK_WAITS), so that it is run again now? Graded, nobody decided,
 * nothing asked, not started in the last `gap`. Also when another flag already leaves them to a person: the team then reads
 * the whole list under the card. Waiting uses up no try, so MAX_RUNS does not count here. Pure.
 */
export const waitsForCheck = (r: HeldRow, now: number, gap = CHECK_WAKE_GAP_MS): boolean => {
   const c = r.auto_check;
   if (r.status !== 'graded' || r.team_decision || !r.user_id || !r.team_card || r.followup_sent_at || askedOnPage(r.asks)) return false;
   if (c?.stage !== 'grade' || c.result !== 'held' || !flagsOf(c).includes(AI_CHECK_WAITS)) return false;
   if (!r.graded_at || now - Date.parse(r.graded_at) > RUN_AGAIN_DAYS * 86_400_000) return false;
   return !c.at || now - Date.parse(c.at) >= gap;
};
