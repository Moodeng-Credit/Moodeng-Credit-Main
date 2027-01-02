// Who scores a sign-up while Gemini is switched off (George 2027-01-02: "turn it absolutely off on everything we use", "cant u do
// the score thing").
//
//   switch   telegram_bot_settings.signup_grader = 'claude', and it only counts while Gemini is off. Anything else, or no row = as
//            before: the sign-up waits for Gemini.
//   on       the sign-up's own questions (the score, and the checks that run with it) wait in Claude's line (claudeLine.ts), and the
//            batch on George's Mac answers them. The rules that turn the answers into a score are the same ones.
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { readerIsClaude } from './claudeLine.ts';
import { geminiIsOff } from './geminiModel.ts';

export const SIGNUP_GRADER_KEY = 'signup_grader';

/** Does Claude score the sign-ups now? `key` = what gemini_api_key() gave, when the caller has it. Not readable = no. Never throws. */
export const claudeScores = async (svc: SupabaseClient, key?: string | null): Promise<boolean> => {
   try {
      const k = key === undefined ? (await svc.rpc('gemini_api_key')).data : key;
      if (typeof k !== 'string' || !geminiIsOff(k)) return false;
      const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', SIGNUP_GRADER_KEY).maybeSingle();
      return readerIsClaude((data as { value?: unknown } | null)?.value);
   } catch {
      return false;
   }
};
