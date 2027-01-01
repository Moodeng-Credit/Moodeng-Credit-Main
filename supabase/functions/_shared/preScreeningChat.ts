import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

// The Telegram chat the team's pre-screening posts go to.
// Kept apart from preScreening.ts on purpose: this file imports nothing of the paper checks. Functions that only
// need to know the chat (close-people, the daily and stuck-people posts) take it from here and stay small.
// Do NOT import preScreening.ts or any file of the paper checks here: src/test/functionSize.test.ts fails then.

// The "Pre Screening" Telegram group (telegram_bot_settings.prescreen_chat_id, George 2026-11-18);
// the KYC group until it's set.
export const preScreeningChat = async (svc: SupabaseClient) => {
   const { data } = await svc.from('telegram_bot_settings').select('key, value').in('key', ['prescreen_chat_id', 'kyc_alert_chat_id']);
   const rows = (data ?? []) as Array<{ key: string; value: string | null }>;
   return (
      rows.find((r) => r.key === 'prescreen_chat_id')?.value?.trim() ||
      rows.find((r) => r.key === 'kyc_alert_chat_id')?.value?.trim() ||
      null
   );
};
