import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import {
   DEEPSEEK_CREDIT_KEY,
   type DeepSeekCreditState,
   deepSeekCreditStep,
   deepSeekCreditText,
   parseDeepSeekCredit
} from '../_shared/deepseekCredit.ts';
import { isServerCaller } from '../_shared/internalAuth.ts';
import { sendTelegramMessage } from '../_shared/telegram.ts';
import { geminiOnly } from '../_shared/mainAi.ts';

// Hourly credit watch for the shared DeepSeek account. Warns the admin KYC Telegram group when a quarter or less of the
// last top-up is left, and once more when the account is empty. When to warn: _shared/deepseekCredit.ts. The alert in
// _shared/deepseekAlert.ts fires only after a call has failed. Scheduled via pg_cron (*_deepseek_balance_watch_cron.sql).

const CHAT_KEY = 'kyc_alert_chat_id';

const jsonResponse = (body: Record<string, unknown>, status = 200) =>
   new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

serve(async (req) => {
   try {
      const url = Deno.env.get('SUPABASE_URL') ?? '';
      const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
      if (!url || !serviceKey) return jsonResponse({ ok: false, error: 'no_supabase_env' });
      const supabase = createClient(url, serviceKey);

      // pg_cron only (vault secret key). The anon key must not be able to read the balance or ping the group.
      if (!(await isServerCaller(supabase, req))) return jsonResponse({ error: 'Unauthorized' }, 401);

      // Not used while Gemini is the main AI (mainAi.ts): an empty account is fine then.
      if (await geminiOnly()) return jsonResponse({ ok: true, off: 'Gemini is the main AI' });

      const apiKey = Deno.env.get('DEEPSEEK_API_KEY');
      if (!apiKey) return jsonResponse({ ok: false, error: 'no_api_key' });

      const balRes = await fetch('https://api.deepseek.com/user/balance', {
         headers: { Authorization: `Bearer ${apiKey}` }
      });
      if (!balRes.ok) {
         console.error('deepseek-balance-watch: balance fetch failed', balRes.status);
         return jsonResponse({ ok: false, error: 'balance_fetch_failed', status: balRes.status });
      }
      const data = await balRes.json();
      const info = data?.balance_infos?.[0] as { currency?: string; total_balance?: string } | undefined;
      const balance = Number.parseFloat(info?.total_balance ?? '');
      if (!Number.isFinite(balance)) return jsonResponse({ ok: false, error: 'unparseable_balance' });
      const currency = info?.currency ?? 'USD';

      const { data: rows, error: unread } = await supabase
         .from('telegram_bot_settings')
         .select('key, value')
         .in('key', [DEEPSEEK_CREDIT_KEY, CHAT_KEY]);
      // Without what we knew, an old warning would be posted again.
      if (unread) throw new Error(unread.message);
      const setting = (key: string) =>
         ((rows ?? []) as Array<{ key: string; value: string | null }>).find((r) => r.key === key)?.value ?? '';
      const save = async (state: DeepSeekCreditState) => {
         const { error } = await supabase
            .from('telegram_bot_settings')
            .upsert({ key: DEEPSEEK_CREDIT_KEY, value: JSON.stringify(state) }, { onConflict: 'key' });
         if (error) throw new Error(error.message);
      };

      const { level, warn, seen, next } = deepSeekCreditStep(
         parseDeepSeekCredit(setting(DEEPSEEK_CREDIT_KEY)),
         balance,
         data?.is_available !== false
      );
      const chatId = setting(CHAT_KEY).trim();
      if (warn && !chatId) console.error('deepseek-balance-watch: kyc_alert_chat_id not set — cannot alert');
      const post = chatId ? warn : null;

      // Saved before posting: a save that fails must not mean the same post every hour.
      await save(post ? next : seen);
      if (post) {
         try {
            await sendTelegramMessage(chatId, deepSeekCreditText(post, balance, seen.full, currency));
         } catch (err) {
            await save(seen);
            throw err;
         }
         console.log(JSON.stringify({ evt: 'deepseek_credit_alert', warn: post, balance, full: seen.full }));
      }

      return jsonResponse({ ok: true, balance, full: seen.full, level, posted: post });
   } catch (err) {
      console.error('deepseek-balance-watch error:', err);
      return jsonResponse({ ok: false, error: 'exception' }, 500);
   }
});
