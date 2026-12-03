// Free-time questions (prescreen_config.v2_questions, Emma's ask 2026-12-03): "What do you do in your free
// time?" then "Do you earn anything from that, or from online games or entertainment?". A betting / casino /
// e-sabong answer, or money from online games, is a plain red flag: never auto ✅, the team reads it.
// Pure: no AI, no database.
import { matchGambling } from './intakeInterviewSignals.ts';

export const FREETIME_IDS = ['freetime', 'freetime_money'] as const;

/** "No" / "wala" / "hindi" / "tidak" at the start: they are saying no. */
const SAYS_NO = /^\s*(no+|none|nope|nah|wala|hindi|tidak|nothing|never|n\/?a)\b/i;
/** Games that pay money (only asked of the "do you earn" answer, so "I play Mobile Legends" alone is fine). */
const GAME_MONEY = /\b(online ?games?|mobile ?games?|games?|gaming|game ?apps?|play ?to ?earn|p2e|laro|e-?games?)\b/i;

const clip = (s: string) => {
   const t = s.replace(/\s+/g, ' ').trim();
   return t.length > 80 ? `${t.slice(0, 79)}…` : t;
};

/** The 🎰 line when the free-time answers point at gambling or game money, else null. Pure. */
export const freetimeGamblingFlag = (answers: ReadonlyArray<{ q: string; transcript?: string | null }> | null | undefined): string | null => {
   const said = (id: string) => (answers ?? []).find((a) => a.q === id)?.transcript?.trim() || '';
   const free = said('freetime');
   const earn = said('freetime_money');
   const freeHit = free && !SAYS_NO.test(free) ? matchGambling(free) : null;
   const earnHit = earn && !SAYS_NO.test(earn) ? (matchGambling(earn) ?? (GAME_MONEY.test(earn) ? 'online games' : null)) : null;
   if (!freeHit && !earnHit) return null;
   const parts = [free && `free time “${clip(free)}”`, earn && `earns “${clip(earn)}”`].filter(Boolean);
   return `🎰 Betting / game money in their answers: ${parts.join(', ')}`;
};
