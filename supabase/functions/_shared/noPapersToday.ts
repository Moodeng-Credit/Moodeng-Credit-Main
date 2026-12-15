// Who got a "no papers" message from us (signupNoPapers.ts) on this Manila day: the other sign-up nudges skip them,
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
   try {
      const { data, error } = await svc
         .from('signup_no_papers_steps')
         .select('user_id')
         .in('user_id', userIds)
         .neq('step', 'team') // a team-only listing ("reminded twice") is not a message to them
         .gte('claimed_at', manilaDayStart(now));
      if (error) return new Set();
      return new Set(((data ?? []) as Array<{ user_id: string }>).map((r) => r.user_id));
   } catch {
      return new Set();
   }
};
