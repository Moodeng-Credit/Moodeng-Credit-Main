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

export const SIGNUP_FLAGS_KEY = 'signup_red_flags';
/** The name of the red-flag check in Claude's line (claude_line.feature). The paid Claude API never takes it: claude_line_late(). */
export const RED_FLAGS_LINE = 'prescreen_red_flags';

/**
 * Does the red-flag check after the score (preScreeningAsk.ts redFlags) wait in Claude's line too? Only while Claude scores the
 * sign-ups (above), and with a switch of its own: telegram_bot_settings.signup_red_flags = 'claude'. `trial` = a dry look at one
 * person ({"prescreen_held": id, "dry": true}): the line is used whenever Gemini is off, so the check can be replayed on past
 * sign-ups before the switch is on. Not readable = no. Never throws.
 */
export const claudeChecksFlags = async (svc: SupabaseClient, opts: { trial?: boolean } = {}): Promise<boolean> => {
   try {
      const { data: key } = await svc.rpc('gemini_api_key');
      if (typeof key !== 'string' || !geminiIsOff(key)) return false;
      if (opts.trial) return true;
      if (!(await claudeScores(svc, key))) return false;
      const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', SIGNUP_FLAGS_KEY).maybeSingle();
      return readerIsClaude((data as { value?: unknown } | null)?.value);
   } catch {
      return false;
   }
};
