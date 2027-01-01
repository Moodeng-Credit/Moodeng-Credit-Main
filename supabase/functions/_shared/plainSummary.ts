// "In short": a few plain sentences on top of a team post, written by Claude from facts the code already has
// (George 2027-01-01: "can some kind of thing, an api even from claude or something, make a far far better summary that
// actually makes sense"). Paid from the same key as the backup reader (backupReader.ts).
//
// It writes, it never decides and never adds. The answer is thrown away, and the post goes out without the part, when it
//   - names an amount that is in none of the facts,
//   - says what to do with the person (approve, reject, decline, lend …): the rules already did their part, and an AI's
//     "we must decline" under "you decide" is what made the old post unreadable,
//   - is too long, or leaves out betting that the facts have.
// No answer in time, no key, no credit = no part. Nothing waits for it and nothing is saved from it. Used first by the
// proof of income post (proofPost.ts); any other post can hand it its own facts.
import { logAiUsage } from './aiUsage.ts';
import { askBackup, BACKUP_MODEL, backupKey } from './backupReader.ts';

export const SUMMARY_SWITCH = 'team_post_summary';
/** On unless the setting says off: without a key nothing is asked anyway. Pure. */
export const summaryOn = (rows: unknown): boolean =>
   ((rows ?? []) as Array<{ key: string; value: string | null }>).find((r) => r.key === SUMMARY_SWITCH)?.value?.trim().toLowerCase() !== 'off';

export const SUMMARY_SYSTEM = `You write the "In short" part of a post that the team of a small lender reads on Telegram before they decide about one person's proof of income. Loans are $10 to $150 for about a month, mostly in the Philippines. The readers are busy and English is not their first language.

You get facts as JSON. Just above your text the reader sees one line with what the paper is, its dates and its totals ("already_said_above_your_text"), and below it the exact list of what the checks found. So do not repeat the kind of paper, its dates or its totals, and do not list every finding. Tell the story that the lists do not tell: where their money seems to come from and where it goes, whether pay can be seen, the one or two things that matter most, and what speaks for them.

Rules:
- 2 or 3 short sentences, at most 55 words. The most important thing first.
- Use only the facts given. Copy every amount and every count exactly as written. Never work out a new number, and never turn money over some days into "a month".
- Say "they". Never a name of the person.
- Never say or hint what to decide. Not these words: approve, reject, decline, lend, recommend, hard stop, must, should. "what_the_rules_did" is already decided by the system: do not repeat it and do not contradict it.
- If the facts have betting, say it once, with its amount.
- Loans with us: say them only when "loans_with_us" has some.
- "first_reader_notes_unchecked" is another AI's note and can be wrong. Take from it at most one thing about their job or their story that the lists do not have, and start that sentence with "The first reader notes". Leave out its opinion and its questions.
- Plain words, no lists, no emoji, no formatting, no "this is a", no "in summary".

Answer with JSON only: {"in_short": "..."}`;

const VERDICT_WORDS = /\b(approv\w*|reject\w*|declin\w*|recommend\w*|hard stop|lend\w*|must|should)\b/i;
const BETTING_WORDS = /\b(bet|bets|betting|gambl\w*|casino)\b/i;
const MAX_CHARS = 460;

/** Every number of three digits or more, without commas and without what follows a decimal point. Pure. */
const numbersIn = (text: string): string[] => (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,/g, '').split('.')[0]).filter((n) => n.length >= 3);

/** The text if it may go out, else null with why. Pure. */
export const checkSummary = (answer: unknown, facts: unknown): { text: string | null; why?: string } => {
   const raw = (answer as { in_short?: unknown } | null)?.in_short;
   if (typeof raw !== 'string') return { text: null, why: 'no text' };
   const text = raw.replace(/\s+/g, ' ').replace(/[*_`#]/g, '').trim();
   if (text.length < 40) return { text: null, why: 'too short' };
   if (text.length > MAX_CHARS) return { text: null, why: 'too long' };
   const said = VERDICT_WORDS.exec(text);
   if (said) return { text: null, why: `says what to do: ${said[0]}` };
   const given = JSON.stringify(facts);
   // A rounded amount is fine ("₱46,233" for 46233.12), a new one is not.
   const known = new Set([...numbersIn(given), ...(given.match(/\d[\d,]*\.\d+/g) ?? []).map((n) => String(Math.round(Number(n.replace(/,/g, '')))))]);
   const made = numbersIn(text).find((n) => !known.has(n));
   if (made) return { text: null, why: `an amount that is not in the facts: ${made}` };
   const f = facts as { betting_rule?: unknown; found_by_checks?: unknown } | null;
   const hasBetting = Boolean(f?.betting_rule) || (Array.isArray(f?.found_by_checks) && f.found_by_checks.some((l) => BETTING_WORDS.test(String(l))));
   if (hasBetting && !BETTING_WORDS.test(text)) return { text: null, why: 'leaves out the betting' };
   return { text };
};

/** Null = no summary this time. Never throws; gives up at `until` (a time in ms). */
// deno-lint-ignore no-explicit-any
export const writeSummary = async (svc: any, facts: unknown, until: number, feature = 'team_summary'): Promise<string | null> => {
   try {
      const key = await backupKey(svc);
      if (!key) return null;
      const answer = await askBackup(key, SUMMARY_SYSTEM, [{ text: JSON.stringify(facts) }], 400, until, (input, output) => logAiUsage(feature, BACKUP_MODEL, { input, output }));
      const { text, why } = checkSummary(answer, facts);
      if (!text) console.warn('team summary not used', why);
      return text;
   } catch (err) {
      console.warn('team summary failed', err instanceof Error ? err.message : err);
      return null;
   }
};
