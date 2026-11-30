import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from '@/lib/supabase/client';

// Shark Chomp rewards (public.chomp_level_reward). The game no longer gives Pandesal (spec 6d: only on-time
// repayments do), so `points` is 0 from the server now; the field stays for older answers.
// Signed out (or not an approved borrower) → nothing, and the game just plays.
//
// Proof of play (2026-11-29, 20261128200000_chomp_bonus_proof): each run starts a session (chomp_start) and
// every cleared level sends its id. No session (signed out, start failed, an old cached copy): points only.
//
// The lucky try (2026-11-29, 20261129110000_game_lucky_try; replaces the "+$1 Shark bonus on your spin"):
// clearing level 3 in a checked session gives ONE try a day at +$1 on the limit. The server draws it and
// answers only: won, the new limit (or banked: saved, they are at their top), and a luck level 1–3. The
// chance itself never reaches the app. `bonus` / `banked` on the reward are always false now; they stay in
// the type for older copies of the game.
//
// Since spec 6p (2026-11-30) a won +$1 may WAIT to be claimed: the answer then carries `claim: true` and
// `amount` instead of `limit` (the limit has not moved; they tap "Claim" on Home). A lost try may carry the
// bar to a sure +$1: `notches` of `notches_for`, and `sure` when this try filled it. `sure_needs_repay`
// (only ever true): the bar is full but stays full until they repay a loan that counts (spec 6q).
//
// WINS follow the same rule (owner, 2026-11-30): a win is only earned by a borrower with a counted repayment in
// the last 30 days. Without one it is SAVED: the answer carries `banked: true`, `saved_needs_repay: true` and
// `amount` (the dollars saved), and the line is "+$1 saved. Repay a loan on time to unlock it." It lands by
// itself once they repay a loan that counts. `bank_full: true` = a win that could not be saved (they already
// hold 20 saved +$1s): nothing was added, and the line must not say "saved" or "on your limit".

/** One lucky try's result, exactly as much as the server tells the app. */
export type LuckyTry = {
   won: boolean;
   luck: 1 | 2 | 3;
   /** The new limit: only when the win went straight onto it. */
   limit?: number;
   banked?: boolean;
   /** The win waits to be claimed (`amount` dollars): the limit has NOT moved. */
   claim?: boolean;
   /** Dollars waiting to be claimed (`claim`) or saved until they repay (`savedNeedsRepay`). */
   amount?: number;
   /** The win is saved (`amount` dollars) and unlocks when they repay a loan on time. Only ever true. */
   savedNeedsRepay?: boolean;
   /** The win could not be saved: their saved +$1s are full. Nothing was added. Only ever true. */
   bankFull?: boolean;
   /** After a lost try: the bar to a sure +$1. */
   notches?: number;
   notchesFor?: number;
   /** This lost try filled the bar: a sure +$1 was given (or saved for later). */
   sure?: boolean;
   /** The bar is full but gives nothing until they repay a loan on time. */
   sureNeedsRepay?: boolean;
};
/**
 * Shark Chomp as the fifth fiesta game (20261201150000_chomp_fifth_game): only while the `games` switch is on for
 * them does the server add `pandesal` to the answer: what this level paid ("to spend") and what Chomp can still pay
 * today (its own daily amount and the games' shared daily cap). Games off: the key is never sent.
 */
export type ChompPandesal = { earned: number; leftToday: number };
export type LevelReward = { points: number; bonus: boolean; banked?: boolean; lucky?: LuckyTry; pandesal?: ChompPandesal };
/** The luck meter (public.my_game_luck): a level and the borrower's own two inputs. Never a percentage. */
export type GameLuck = { luck: 1 | 2 | 3; days: number; pandesal: number; triedToday: boolean };

const luckLevel = (value: unknown): 1 | 2 | 3 => (value === 3 ? 3 : value === 2 ? 2 : 1);

// The server's `lucky` object → LuckyTry. Anything else → undefined (no try happened).
export function parseLuckyTry(data: unknown): LuckyTry | undefined {
   if (!data || typeof data !== 'object') return undefined;
   const value = data as {
      won?: unknown;
      luck?: unknown;
      limit?: unknown;
      banked?: unknown;
      claim?: unknown;
      amount?: unknown;
      notches?: unknown;
      notches_for?: unknown;
      sure?: unknown;
      sure_needs_repay?: unknown;
      saved_needs_repay?: unknown;
      bank_full?: unknown;
   };
   if (typeof value.won !== 'boolean') return undefined;
   const limit = Number(value.limit);
   const claim = value.won && value.claim === true;
   // Saved until they repay: only a banked win can be that (never together with a claim).
   const saved = value.won && !claim && value.banked === true && value.saved_needs_repay === true;
   const bankFull = value.won && !claim && value.banked !== true && value.bank_full === true;
   const amount = Number(value.amount);
   const wholeAmount = Number.isFinite(amount) && amount >= 1 ? Math.floor(amount) : 1;
   const whole = (raw: unknown): number | null => (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : null);
   const notches = value.won ? null : whole(value.notches);
   const notchesFor = value.won ? null : whole(value.notches_for);
   return {
      won: value.won,
      luck: luckLevel(value.luck),
      // A win that waits to be claimed, is saved, or could not be saved never carries "the new limit": it has not moved.
      ...(value.won && !claim && !saved && !bankFull && Number.isFinite(limit) && limit > 0 ? { limit } : {}),
      ...(value.won && value.banked === true ? { banked: true } : {}),
      ...(claim ? { claim: true, amount: Number.isFinite(amount) && amount > 0 ? amount : 1 } : {}),
      ...(saved ? { savedNeedsRepay: true, amount: wholeAmount } : {}),
      ...(bankFull ? { bankFull: true } : {}),
      ...(notches !== null && notchesFor !== null && notchesFor >= 1 ? { notches: Math.min(notches, notchesFor), notchesFor } : {}),
      ...(!value.won && value.sure === true ? { sure: true } : {}),
      ...(!value.won && value.sure_needs_repay === true ? { sureNeedsRepay: true } : {})
   };
}

/**
 * The one line the game shows after a lucky try. A win that waits is never said as "your limit is now".
 * `showLimit` false = don't name the new limit (the quest screen shows its own number).
 */
export function luckyTryLine(lucky: LuckyTry, showLimit = true): string {
   if (lucky.won) {
      // Saved until they repay a loan on time (owner, 2026-11-30): exactly this line, with the real amount.
      if (lucky.savedNeedsRepay) return `+$${lucky.amount ?? 1} saved. Repay a loan on time to unlock it.`;
      // Their saved +$1s are full: nothing was added, so never "saved" and never "on your limit".
      if (lucky.bankFull) return '🍀 You won, but your saved +$1s are full. This one was not added';
      if (lucky.banked) return '🍀 You won! +$1 is saved for you';
      if (lucky.claim) return `🍀 You won! +$${lucky.amount ?? 1} is waiting. Claim it on Home`;
      return lucky.limit && showLimit ? `🍀 You won! +$1. Your limit is now $${lucky.limit}` : '🍀 You won! +$1 on your limit';
   }
   // The bar is full and waiting for a repayment: never "you get +$1 for sure" (nothing was given).
   if (lucky.sureNeedsRepay) return '🍀 No win today. Your +$1 is ready. Repay a loan on time to unlock it';
   if (lucky.sure) return '🍀 No win today. Your bar is full: you get +$1 for sure';
   const have = lucky.notches ?? 0;
   const more = lucky.notchesFor != null ? lucky.notchesFor - have : 0;
   return have > 0 && more > 0 ? `🍀 No win today. ${more} more and you get +$1 for sure` : '🍀 No win today. Try again tomorrow';
}

export function parseGameLuck(data: unknown): GameLuck | null {
   if (!data || typeof data !== 'object') return null;
   const value = data as { luck?: unknown; days?: unknown; pandesal?: unknown; tried_today?: unknown };
   return {
      luck: luckLevel(value.luck),
      days: Math.max(0, Math.floor(Number(value.days) || 0)),
      pandesal: Math.max(0, Math.floor(Number(value.pandesal) || 0)),
      triedToday: value.tried_today === true
   };
}

// The rpc arguments. No session → only p_level, the same call older copies of the game make.
export function levelRewardArgs(level: number, session?: string | null): { p_level: number; p_session?: string } {
   return session ? { p_level: level, p_session: session } : { p_level: level };
}

// The server's `pandesal` object → ChompPandesal. Anything else → undefined (games off: nothing to show).
export function parseChompPandesal(data: unknown): ChompPandesal | undefined {
   if (!data || typeof data !== 'object') return undefined;
   const value = data as { earned?: unknown; left_today?: unknown };
   const whole = (raw: unknown): number | null => (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : null);
   const earned = whole(value.earned);
   const leftToday = whole(value.left_today);
   return earned === null || leftToday === null ? undefined : { earned, leftToday };
}

// What the server answered → what the house shows. null = nothing to show.
export function parseLevelReward(data: unknown): LevelReward | null {
   if (!data || typeof data !== 'object') return null;
   const value = data as { points?: number; bonus?: boolean; banked?: boolean; lucky?: unknown; pandesal?: unknown };
   const lucky = parseLuckyTry(value.lucky);
   const pandesal = parseChompPandesal(value.pandesal);
   const reward: LevelReward = {
      points: Number(value.points ?? 0) || 0,
      bonus: value.bonus === true,
      banked: value.bonus === true && value.banked === true,
      ...(lucky ? { lucky } : {}),
      ...(pandesal ? { pandesal } : {})
   };
   return reward.points > 0 || reward.bonus || reward.lucky || reward.pandesal ? reward : null;
}

// A new run of the game (Play / Play again). null when signed out or anything fails: the game plays on.
export async function startChompSession(): Promise<string | null> {
   if (!isSupabaseBrowserConfigured()) return null;
   try {
      const client = getSupabaseBrowserClient();
      if (!(await client.auth.getSession()).data.session) return null;
      const { data, error } = await client.rpc('chomp_start');
      return !error && typeof data === 'string' && data ? data : null;
   } catch {
      return null;
   }
}

export async function claimLevelReward(level: number, session?: string | null): Promise<LevelReward | null> {
   if (!isSupabaseBrowserConfigured()) return null;
   try {
      const client = getSupabaseBrowserClient();
      if (!(await client.auth.getSession()).data.session) return null;
      const { data, error } = await client.rpc('chomp_level_reward', levelRewardArgs(level, session));
      if (error) return null;
      return parseLevelReward(data);
   } catch {
      return null;
   }
}

// The luck meter for the game screen. null when signed out or anything fails: no meter is shown.
export async function fetchGameLuck(): Promise<GameLuck | null> {
   if (!isSupabaseBrowserConfigured()) return null;
   try {
      const client = getSupabaseBrowserClient();
      if (!(await client.auth.getSession()).data.session) return null;
      const { data, error } = await client.rpc('my_game_luck');
      return error ? null : parseGameLuck(data);
   } catch {
      return null;
   }
}
