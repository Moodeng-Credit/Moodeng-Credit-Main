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

/** One lucky try's result, exactly as much as the server tells the app. */
export type LuckyTry = { won: boolean; luck: 1 | 2 | 3; limit?: number; banked?: boolean };
export type LevelReward = { points: number; bonus: boolean; banked?: boolean; lucky?: LuckyTry };
/** The luck meter (public.my_game_luck): a level and the borrower's own two inputs. Never a percentage. */
export type GameLuck = { luck: 1 | 2 | 3; days: number; pandesal: number; triedToday: boolean };

const luckLevel = (value: unknown): 1 | 2 | 3 => (value === 3 ? 3 : value === 2 ? 2 : 1);

// The server's `lucky` object → LuckyTry. Anything else → undefined (no try happened).
export function parseLuckyTry(data: unknown): LuckyTry | undefined {
   if (!data || typeof data !== 'object') return undefined;
   const value = data as { won?: unknown; luck?: unknown; limit?: unknown; banked?: unknown };
   if (typeof value.won !== 'boolean') return undefined;
   const limit = Number(value.limit);
   return {
      won: value.won,
      luck: luckLevel(value.luck),
      ...(value.won && Number.isFinite(limit) && limit > 0 ? { limit } : {}),
      ...(value.won && value.banked === true ? { banked: true } : {})
   };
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

// What the server answered → what the house shows. null = nothing to show.
export function parseLevelReward(data: unknown): LevelReward | null {
   if (!data || typeof data !== 'object') return null;
   const value = data as { points?: number; bonus?: boolean; banked?: boolean; lucky?: unknown };
   const lucky = parseLuckyTry(value.lucky);
   const reward: LevelReward = {
      points: Number(value.points ?? 0) || 0,
      bonus: value.bonus === true,
      banked: value.bonus === true && value.banked === true,
      ...(lucky ? { lucky } : {})
   };
   return reward.points > 0 || reward.bonus || reward.lucky ? reward : null;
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
