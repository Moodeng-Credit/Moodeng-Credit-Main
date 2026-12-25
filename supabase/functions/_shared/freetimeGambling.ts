// Free-time questions (prescreen_config.v2_questions, Emma's ask 2026-12-03): "What do you do in your free
// time?" then "Do you earn anything from that, or from online games or entertainment?". A betting / casino /
// e-sabong answer, or money from online games, is a plain red flag: never auto ✅, the team reads it.
// Pure: no AI, no database.
import { GAMBLING_GENERIC, GAMBLING_SEED, matchGambling } from './intakeInterviewSignals.ts';

export const FREETIME_IDS = ['freetime', 'freetime_money'] as const;

/** Words that say no. Only what comes AFTER one in the same part of the answer counts as denied. */
const NEG =
   /\b(no|not|none|nope|nah|never|nothing|without|avoid|hate|wala|walang|hindi|hnd|ayaw|ayoko|tidak|gak|nggak|enggak|bukan|(?:do|does|did|is|was|have|ca)n'?t)\b|\bn\/a\b/i;
/** A soft no ("wala masyado", "minsan lang", "not much"): they do it a little, so it isn't a denial. */
const SOFT = /\b(sometimes|minsan|paminsan|occasionally|rarely|seldom|bihira|once in a while|lang|masyado|much|often|konti|little|kadang|jarang)\b/i;
/** Where an answer turns from the no to what they do: "no BUT …", "nothing, JUST …". */
const TURN = /\b(?=(?:but|just|only|except|although|though|however|pero|kaso|maliban|tapi|cuma|hanya)\b)/i;
/** Gambling said in a sentence, where the history word list (merchant names, "bet", "casino") doesn't reach. */
const GAMBLE_WORDS = /\b(gambl\w*|\w*sugal\w*|sabungero|sabungan|judi|judol)\b/i;
/** Games that pay money (only asked of the "do you earn" answer, so "I play Mobile Legends" alone is fine). */
const GAME_MONEY = /\b(online ?games?|mobile ?games?|games?|gaming|game ?apps?|play ?to ?earn|p2e|laro|e-?games?)\b/i;
/** After a "no", a game only counts with money next to it ("No, I play games for fun" is fine). */
const MONEY = /(?:₱|\bphp\b|\bpesos?\b|\bpera\b|\bmoney\b|\bearn\w*|\bw[io]n\b|\bwinnings?\b|\bkita\b|\bkumikita\b|\bpanalo\b|\bnananalo\b|\bcash\b)/i;
/** An amount anywhere in the answer ("Only online games, 300 a week"), not a time ("30 minutes"). */
const AMOUNT = /₱|\b\d+k\b|\b\d{2,}(?!\d|\s*(?:min|hour|hr|oras|jam|menit|year|yrs))/i;

type Match = (text: string) => string | null;

const gamblingIn: Match = (text) => {
   const hit = matchGambling(text);
   if (hit) return hit;
   // matchGambling skips "casino" / "bet" in "from <word> <word>" (a person's name in a transfer line).
   // Nobody's name is in these answers: "yes from online casino" counts.
   const words = text.toLowerCase().split(/[^a-z0-9]+/);
   return GAMBLING_GENERIC.find((w) => words.includes(w)) ?? GAMBLE_WORDS.exec(text)?.[0] ?? null;
};

/**
 * The first thing `match` finds in the answer that the person isn't denying. A "no" covers the words after it
 * in its own part, and a plain list right behind it ("I don't do betting, casino or sabong"); it does not cover
 * the rest of the answer ("Nothing much, just online sabong", "No but sometimes BingoPlus").
 */
const saidYes = (answer: string, match: Match): string | null => {
   let listDenied = false;
   for (const sentence of answer.replace(/[’‘]/g, "'").split(/[.!?;\n]+/)) {
      listDenied = false;
      for (const turn of sentence.split(TURN)) {
         listDenied = false;
         for (const part of turn.split(/,/)) {
            const hit = match(part);
            const neg = part.search(NEG);
            if (SOFT.test(part)) {
               if (hit) return hit;
               listDenied = false;
            } else if (neg >= 0) {
               const before = match(part.slice(0, neg));
               if (before) return before;
               listDenied = hit != null;
            } else if (hit) {
               const listItem = part.trim().split(/\s+/).length <= 3;
               if (!(listDenied && listItem)) return hit;
            } else if (part.trim()) listDenied = false;
         }
      }
   }
   return null;
};

/** The betting site an answer names, unless they are denying it. General words ("casino") don't count: somebody can work
 *  at one. `merchants` = the team's list next to the built-in one. Pure. */
export const betNamedIn = (answer: string | null | undefined, merchants: readonly string[] = GAMBLING_SEED): string | null =>
   saidYes(String(answer ?? ''), (text) => {
      const hit = matchGambling(text, merchants);
      return hit && !GAMBLING_GENERIC.includes(hit.toLowerCase()) ? hit : null;
   });

/** Does the answer open with a no? Then a bare mention of games is not "earns from games". */
const opensWithNo = (s: string) => new RegExp(`^\\s*(?:${NEG.source})`, 'i').test(s.replace(/[’‘]/g, "'"));

const clip = (s: string) => {
   const t = s.replace(/\s+/g, ' ').trim();
   return t.length > 80 ? `${t.slice(0, 79)}…` : t;
};

/** The 🎰 line when the free-time answers point at gambling or game money, else null. Pure. */
export const freetimeGamblingFlag = (answers: ReadonlyArray<{ q: string; transcript?: string | null }> | null | undefined): string | null => {
   const said = (id: string) => (answers ?? []).find((a) => a.q === id)?.transcript?.trim() || '';
   const free = said('freetime');
   const earn = said('freetime_money');
   const freeHit = free ? saidYes(free, gamblingIn) : null;
   const game: Match = (t) => (GAME_MONEY.test(t) && (!opensWithNo(earn) || MONEY.test(t) || AMOUNT.test(earn)) ? 'online games' : null);
   const earnHit = earn ? (saidYes(earn, gamblingIn) ?? saidYes(earn, game)) : null;
   if (!freeHit && !earnHit) return null;
   const parts = [free && `free time “${clip(free)}”`, earn && `earns “${clip(earn)}”`].filter(Boolean);
   return `🎰 Betting / game money in their answers: ${parts.join(', ')}`;
};
