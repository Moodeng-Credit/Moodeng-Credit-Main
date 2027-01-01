// On the interview path, answers sent, and no yes or no from the team yet: nothing is theirs to do, so the bot never says "book
// your call" to them. The same rule as the app (public.my_prescreen_path: the newest interview that was sent decides). Any error
// = false, the bot answers as it did before.

// deno-lint-ignore no-explicit-any
type Svc = any;

/** `gated` = needs_pre_kyc_gate already said yes for them. */
export const loadInterviewWait = async (
   svc: Svc,
   user: { id: string; prescreen_path?: boolean | null } | null | undefined,
   gated: boolean
): Promise<boolean> => {
   if (!user || !gated || !user.prescreen_path) return false;
   try {
      const { data, error } = await svc
         .from('pre_screenings')
         .select('status, team_decision')
         .eq('user_id', user.id)
         .neq('status', 'open')
         .order('created_at', { ascending: false })
         .limit(1)
         .maybeSingle();
      if (error || !data || data.team_decision) return false;
      // Interviews switched off: the app sends nobody to one, and waits for no answer.
      const { data: on } = await svc.from('telegram_bot_settings').select('value').eq('key', 'prescreen').maybeSingle();
      return on?.value === 'on';
   } catch {
      return false;
   }
};
