// "Has this person answered enough?" (George, 2026-12-27: "for people on the top, have the AI work harder to see if they
// satisfy our goal ... otherwise keep asking and waiting for answers and documentation").
//
// The papers have their own link and the betting questions their own list (bettingGoal.ts). Four more things often stayed
// open: our own check wrote "ask why they are here" or "not clear yet, ask: ..." on the card, and nobody asked. They now
// go on the same list as the betting questions: one list for a person, one limit of rounds, one message, one post.
//
// Only somebody whose interview is graded and who waits for our yes or no. Somebody who looks like a no is left to the
// team. Nothing here says yes or no. Pure: no AI, no database.
import { aboutBetting, flagsOf, heldPlan, oddMoneyHeld } from './heldAsk.ts';
import { askedOnPage } from './preScreenLoop.ts';
import { looksLikeNo } from './stuckList.ts';

export type MoreKey = 'why_here' | 'odd_money' | 'debts' | 'unclear';
export type More = {
   key: MoreKey;
   /** For the team: "still open: …". */
   label: string;
   /** For the AI that reads their answers. */
   about: string;
   ask: { team: string; en: string; local: string };
};
export const MORE_LABEL: Record<MoreKey, string> = {
   why_here: 'what they need this loan for',
   odd_money: 'where the extra money comes from',
   debts: 'which other loans they pay',
   unclear: 'one thing that was not clear'
};
export const isMore = (key: string): key is MoreKey => key in MORE_LABEL;

const DAY = 86_400_000;
/** Only somebody new: the same days as the list of stuck people. */
export const MORE_DAYS = 7;

/** The judge's own open question (goalCheck.ts OPEN). */
const OPEN = /^not clear yet, ask:\s*(.+)$/i;
// Never sent by itself: it would say what we suspect, or it is about their health, or it is no plain question.
const NOT_TO_SEND =
   /fake|edited|\bAI\b|fraud|suspicio|scam|\blie|lying|honest|illness|medical|sick|disease|pregnan|password|\bpin\b|\botp\b|https?:|www\./i;
/** The judge's question when it can go out as it is. Pure. */
export const plainQuestion = (flags: string[]): string | null => {
   for (const f of flags) {
      const q = OPEN.exec(f.trim())?.[1]?.trim() ?? '';
      if (q.length >= 12 && q.length <= 220 && q.endsWith('?') && !NOT_TO_SEND.test(q) && !aboutBetting(q)) return q;
   }
   return null;
};

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** What our own checks left open about somebody, as questions we can send. Pure. */
export const moreQuestions = (gradeFlags: unknown, checkFlags: unknown, market: string | null): More[] => {
   const flags = [...strings(gradeFlags), ...strings(checkFlags)];
   const has = (re: RegExp) => flags.some((f) => re.test(f) && !aboutBetting(f));
   const id = market === 'ID';
   const more = (key: MoreKey, about: string, en: string, fil: string, idn: string): More => ({
      key,
      label: MORE_LABEL[key],
      about,
      ask: { team: MORE_LABEL[key], en, local: id ? idn : fil }
   });
   const out: More[] = [];
   // FIL + ID: native check
   if (has(/^(?:pays other lending apps now|borrowing to repay other loans)/i))
      out.push(
         more(
            'debts',
            'which loans or lending apps they are paying now, and about how much is left or when the last payment is; or that they pay none',
            'Which loans or lending apps are you paying now? For each one: about how much is left, and when is the last payment?',
            'Anong mga loan o lending app ang binabayaran mo ngayon? Sa bawat isa: mga magkano pa ang natitira, at kailan ang huling bayad?',
            'Pinjaman atau aplikasi pinjaman apa yang sedang kamu bayar sekarang? Untuk masing-masing: kira-kira sisa berapa, dan kapan pembayaran terakhir?'
         )
      );
   if (has(/^money doesn[’']t fit them/i) || oddMoneyHeld(flags))
      out.push(
         more(
            'odd_money',
            'where the money that comes in to their account besides their pay is from',
            'More money comes in to your account than your pay. Where does the rest come from?',
            'Mas malaki ang pumapasok na pera sa account mo kaysa sa sahod mo. Saan galing ang iba?',
            'Uang yang masuk ke rekeningmu lebih banyak dari gajimu. Sisanya dari mana?'
         )
      );
   if (has(/^doesn[’']t need a small loan/i))
      out.push(
         more(
            'why_here',
            'what they need this small loan for now, or why they apply although they earn enough',
            'Our first loans are small. What do you need this loan for right now?',
            'Maliit lang ang unang loan namin. Para saan mo ito kailangan ngayon?',
            'Pinjaman pertama kami kecil. Untuk apa kamu butuh pinjaman ini sekarang?'
         )
      );
   const q = plainQuestion(flags);
   // In the words our check wrote: English for everybody.
   if (q) out.push({ key: 'unclear', label: `“${q}”`, about: q, ask: { team: q, en: q, local: q } });
   return out;
};

export type MoreFacts = {
   graded_at: string;
   grade: { flags?: unknown } | null;
   auto_check: { flags?: unknown; stage?: string; result?: string; runs?: number } | null;
   asks: Record<string, unknown> | null;
   followup_sent_at: string | null;
   market: string | null;
};
export type MoreNow =
   | { do: 'ask'; more: More[] }
   /** Somebody else goes first: looked at again later. */
   | { do: 'later'; why: string }
   | { do: 'none' };
/** Their papers link goes first this long; then we ask too, before the chat closes. */
export const PAPERS_FIRST_MS = 12 * 3_600_000;
const FOLLOW_UP_FIRST_MS = 3 * 3_600_000;
/**
 * What is still open about this person, and may we ask it now? since = the switch (null = off). teamAsks = a question of
 * the team waits for them. papersFrom = when their open papers link went out. Pure.
 */
export const moreNow = (f: MoreFacts, o: { since: number | null; now: number; teamAsks: boolean; papersFrom: number | null }): MoreNow => {
   const at = Date.parse(f.graded_at);
   if (o.since === null || !(at > o.since) || o.now - at > MORE_DAYS * DAY || o.teamAsks) return { do: 'none' };
   const flags = flagsOf(f.auto_check);
   if (looksLikeNo({ stage: 'decision', detail: { flags } })) return { do: 'none' };
   const more = moreQuestions(f.grade?.flags, flags, f.market);
   if (!more.length) return { do: 'none' };
   if (o.papersFrom !== null && o.now - o.papersFrom < PAPERS_FIRST_MS) return { do: 'later', why: 'the papers go first' };
   // The automatic follow-up (heldAgain.ts, every half hour) may still ask the same: a few hours, then we do.
   const c = f.auto_check;
   const theirs = c?.stage === 'grade' && c.result === 'held' && ['ask', 'again'].includes(heldPlan(flags));
   if (theirs && !f.followup_sent_at && !askedOnPage(f.asks) && (c?.runs ?? 1) < 3 && o.now - at < FOLLOW_UP_FIRST_MS)
      return { do: 'later', why: 'the follow-up asks first' };
   return { do: 'ask', more };
};
