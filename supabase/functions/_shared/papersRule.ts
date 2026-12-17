import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { sendTelegramMessage } from './telegram.ts';

// Papers rule for a NEW user's pre-screening (migration 20261215220000_papers_rule): before an auto ✅, the papers Emma
// needs (a month of history, the whole month of payslips, the bill when the loan is for one, the GScore when they used a
// lending app, where the pay arrives when it did not land). public.papers_for_prescreen works out what is missing and
// sends ONE proof link (once per pre-screening); here a missing paper stops the auto ✅ and the team gets one line under
// the card. The person decides: nobody is auto-rejected. Switch telegram_bot_settings.papers_rule, exactly 'on'
// (trimmed, any case); anything else = off, and then this makes no call at all.

/** telegram_bot_settings key. */
export const PAPERS_RULE_KEY = 'papers_rule';
/** On only when the setting says on. Pure. */
export const papersRuleOn = (value: unknown): boolean =>
   String(value ?? '')
      .trim()
      .toLowerCase() === 'on';

export type PrescreenPapers = {
   on?: boolean;
   no_account?: boolean;
   missing?: string[];
   /** Sent and waiting for a person (a team link not reviewed yet, a read still running): never asked again. 20261215250000. */
   waiting?: string[];
   asked?: boolean;
   asked_before?: boolean;
};
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : []);

/** The one line under the team card, or null when nothing needs saying (asked before: the first line is there). Pure. */
export const papersTeamLine = (r: PrescreenPapers | null, failed = false): string | null => {
   if (failed) return '📄 Papers check did not run, so not auto-approved. Your call: ✅ or ❌ on the card.';
   const missing = list(r?.missing);
   const waiting = list(r?.waiting);
   if (!r?.on || r.asked_before) return null;
   if (!missing.length)
      return waiting.length
         ? `📄 Papers sent, waiting for the team: ${waiting.join(' · ')}. Not auto-approved. Your call: ✅ or ❌ on the card.`
         : null;
   const sent = r.asked ? 'They got one link to send them.' : 'They already have an open proof link, so no second one went out.';
   return `📄 Papers missing: ${missing.join(' · ')}. Not auto-approved. ${sent} Your call: ✅ or ❌ on the card.`;
};

/** Does the papers rule stop this auto ✅? Off = false without a call. A failed check stops it (says so). */
export const papersStopAutoGood = async (
   svc: Pick<SupabaseClient, 'rpc'>,
   preScreeningId: string,
   setting: string | null,
   card: { chat: number | string; msg: number },
   send: typeof sendTelegramMessage = sendTelegramMessage
): Promise<boolean> => {
   if (!papersRuleOn(setting)) return false;
   let result: PrescreenPapers | null = null;
   let failed = false;
   try {
      const { data, error } = await svc.rpc('papers_for_prescreen', { p_pre_screening: preScreeningId });
      if (error) throw new Error(error.message);
      result = (data ?? null) as PrescreenPapers | null;
   } catch (err) {
      console.warn('papers rule: check failed', err instanceof Error ? err.message : String(err));
      failed = true;
   }
   const stop = failed || (!!result?.on && (list(result.missing).length > 0 || list(result.waiting).length > 0));
   const line = papersTeamLine(result, failed);
   if (line) await send(card.chat, line, { replyToMessageId: card.msg }).catch(() => undefined);
   return stop;
};
