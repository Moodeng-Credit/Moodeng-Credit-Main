// A cup for each race: bronze at her 1st win, silver at 5, gold at 15. A win = a finished race in 1st place. The counts are the
// server's (my_play_prizes, 'races'); nothing is stored here.
import type { GameId } from '@/views/tansan/config';
import { GAME_TITLE, type TansanT } from '@/views/tansan/strings';

export const CUPS = [
   { id: 'bronze', at: 1, name: 'cupBronze' },
   { id: 'silver', at: 5, name: 'cupSilver' },
   { id: 'gold', at: 15, name: 'cupGold' }
] as const;
export type Cup = (typeof CUPS)[number];
export type CupId = Cup['id'];

/** The best cup she has for a race, or none yet. */
export const cupOf = (wins: number): CupId | null => CUPS.filter((c) => wins >= c.at).at(-1)?.id ?? null;
/** The cup this very race brought: `wins` counts it already. */
export const cupEarned = (wins: number, won: boolean): Cup | null => (won ? (CUPS.find((c) => c.at === wins) ?? null) : null);
export const cupUrl = (id: CupId | null) => `felt/cup-${id ?? 'none'}.webp`;

/** What is still missing for the next cup; null with gold. */
export function cupNext(t: TansanT, wins: number): string | null {
   const next = CUPS.find((c) => wins < c.at);
   if (!next) return null;
   if (wins <= 0) return t('cupFirst');
   const n = next.at - wins;
   return n === 1 ? t('cupNext1', { cup: t(next.name) }) : t('cupNext', { n, cup: t(next.name) });
}
export const cupWon = (t: TansanT, cup: Cup, game: GameId) => t('cupGot', { cup: t(cup.name), game: t(GAME_TITLE[game]) });
