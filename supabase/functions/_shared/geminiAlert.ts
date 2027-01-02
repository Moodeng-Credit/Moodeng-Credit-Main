import { sendTelegramMessage } from './telegram.ts';

// The website's type check also reads this file and does not know Deno.
declare const Deno: { env: { get(name: string): string | undefined } };

// Telegram alert for when the Gemini API stops answering for a reason only a person can fix (out of credits, a
// bad key, the quota used up). Without it the pre-screening quietly falls back to the backup grader, which cannot
// look at job photos or videos, and the gambling check reads no screenshots: on 2026-12-13 every pre-screening
// from 12:07 Bangkok time on was graded that way and nobody was told (the DeepSeek twin: deepseekAlert.ts).
//
// Destination = telegram_bot_settings key 'kyc_alert_chat_id' (the admin KYC group). No-ops when unset. Never
// throws: an alert failure must not fail the caller. Debounced in memory: one alert per window per isolate.

const ALERT_WINDOW_MS = 6 * 60 * 60 * 1000;
let lastAlertAt = 0;

/** The HTTP status in a Gemini error message ("gemini 402: …"), when it is one a person has to fix; else null. Pure. */
export const geminiFailureStatus = (message: string): number | null => {
   const m = message.match(/\bgemini(?: upload(?: start)?)? (\d{3})\b/i);
   const status = m ? Number(m[1]) : null;
   return status === 402 || status === 401 || status === 403 || status === 429 ? status : null;
};

const statusHint = (status: number): string => {
   if (status === 402) return 'payment required: OUT OF CREDITS';
   if (status === 401 || status === 403) return 'auth failed: API key invalid or revoked';
   if (status === 429) return 'quota used up or rate limited';
   return 'unexpected error';
};

/** The alert's text. Plain: our posts are sent without formatting, so a tag would show as text. Pure. */
export const geminiAlertText = (source: string, status: number): string =>
   `🤖⚠️ Gemini is failing: sign-ups, papers and photos are not being read.\n` +
   `New ones wait and are read by themselves once it works again. Need one now? Open it yourself.\n\n` +
   `Source: ${source}\n` +
   `HTTP ${status} (${statusHint(status)})\n\n` +
   `Top up / check: https://aistudio.google.com/`;

/**
 * Post a debounced "Gemini is failing" alert to the admin KYC Telegram group.
 * @param source which function saw the failure (e.g. 'pre-screening')
 * @param status HTTP status Gemini returned
 */
export const alertGeminiFailure = async (source: string, status: number): Promise<void> => {
   try {
      // A paper that is only tried (paperTryNet.ts): no post, and the one post in hours is not used up.
      if ((globalThis as { paperTryOn?: () => boolean }).paperTryOn?.()) return;
      const now = Date.now();
      if (now - lastAlertAt < ALERT_WINDOW_MS) return;
      lastAlertAt = now;

      const url = Deno.env.get('SUPABASE_URL') ?? '';
      const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
      if (!url || !key) return;
      const res = await fetch(`${url}/rest/v1/telegram_bot_settings?key=in.(kyc_alert_chat_id,gemini_via)&select=key,value`, {
         headers: { apikey: key, Authorization: `Bearer ${key}` },
         signal: AbortSignal.timeout(4_000)
      });
      const rows = res.ok ? ((await res.json()) as Array<{ key?: string; value?: string | null }>) : [];
      const setting = (k: string) => rows.find((r) => r.key === k)?.value?.trim();
      // Switched off on purpose (gemini_api_key() gives a key Google refuses): nobody has to do anything.
      if (setting('gemini_via')?.toLowerCase() === 'off') {
         lastAlertAt = 0;
         return;
      }
      const chatId = setting('kyc_alert_chat_id');
      if (!chatId) {
         console.error('geminiAlert: kyc_alert_chat_id not set, cannot alert');
         return;
      }
      await sendTelegramMessage(chatId, geminiAlertText(source, status));
      console.log(JSON.stringify({ evt: 'gemini_failure_alert_sent', source, status }));
   } catch (err) {
      console.error('geminiAlert: failed to send alert', err);
   }
};
