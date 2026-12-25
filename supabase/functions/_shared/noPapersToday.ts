// Who got a "no papers" message (signupNoPapers.ts) or a "not finished yet" one (unfinishedSignup.ts) from us on this
// Manila day: the other sign-up nudges skip them,
// so nobody gets two of our messages in one day. A failed lookup skips nobody (the old nudges keep working).
// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

/** Start of the current Manila day (UTC+8, no daylight saving), as an ISO time. Pure. */
export const manilaDayStart = (now: number): string => {
   const shift = 8 * 3600_000;
   const day = Math.floor((now + shift) / 86_400_000) * 86_400_000;
   return new Date(day - shift).toISOString();
};

export const noPapersToday = async (svc: SupabaseClient, userIds: string[], now = Date.now()): Promise<Set<string>> => {
   if (!userIds.length) return new Set();
   const ids = async (read: () => PromiseLike<{ data: unknown; error: unknown }>): Promise<string[]> => {
      try {
         const { data, error } = await read();
         return error ? [] : ((data ?? []) as Array<{ user_id: string }>).map((r) => r.user_id);
      } catch {
         return [];
      }
   };
   const today = manilaDayStart(now);
   const [noPapers, unfinished] = await Promise.all([
      // 'team' = a team-only listing ("reminded twice"), not a message to them
      ids(() => svc.from('signup_no_papers_steps').select('user_id').in('user_id', userIds).neq('step', 'team').gte('claimed_at', today)),
      ids(() => svc.from('unfinished_signup_nudges').select('user_id').in('user_id', userIds).gte('claimed_at', today))
   ]);
   return new Set([...noPapers, ...unfinished]);
};
