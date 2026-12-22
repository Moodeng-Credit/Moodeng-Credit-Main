import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { sendTelegramMessage } from './telegram.ts';

// Paid services that stop Moodeng when their balance runs out (2026-12-01: the SendPulse $12 plan renewal
// failed on a $6.55 balance at 10:38, every Messenger/WhatsApp send failed for 23 minutes and new sign-ups
// stuck on the WhatsApp step; DeepSeek ran out the same morning). Two guards:
//   1. alertSendPulseTariff — the first "Available only on a paid tariff" (error 3005) posts to the ops
//      group (telegram_bot_settings.kyc_alert_chat_id), at most once an hour across isolates.
//   2. billingLines — one line in the 09:00 loans-due ping with both balances, ⚠️ when low.

/** SendPulse auto top-up fires below this (set 2026-12-01), so a lower balance means top-up failed. */
export const SENDPULSE_LOW_USD = 15;
/** DeepSeek has no auto top-up: warn while there's still a few days left. */
export const DEEPSEEK_LOW_USD = 3;

const ALERT_KEY = 'sendpulse_tariff_alert_at';
const ALERT_EVERY_MS = 60 * 60 * 1000;
let lastAlertAt = 0;

/** True for SendPulse's "Available only on a paid tariff" refusal (the plan lapsed). */
export const isPaidTariffError = (body: unknown): boolean => {
   if (!body || typeof body !== 'object') return false;
   const b = body as { error_code?: unknown; errors?: unknown; message?: unknown };
   if (Number(b.error_code) === 3005) return true;
   return /paid tariff/i.test(JSON.stringify(b.errors ?? b.message ?? ''));
};

export const buildTariffAlert = (source: string, balanceUsd: number | null) =>
   [
      '📵 SendPulse plan has lapsed: every Messenger and WhatsApp send is failing.',
      'New sign-ups are stuck on the WhatsApp step, and reminders and replies are not going out.',
      '',
      `Seen in: ${source}`,
      `SendPulse balance: ${balanceUsd === null ? 'could not check' : `$${balanceUsd.toFixed(2)}`}`,
      '',
      'Fix: SendPulse → Chatbots → Billing → renew "500 Subscribers" ($12), topping up first if the balance is short.',
      'https://login.sendpulse.com/chatbots/billing'
   ].join('\n');

/**
 * Call when a SendPulse request failed with `body`. Does nothing unless it's the paid-tariff error; then
 * posts the alert at most once an hour. Never throws.
 */
export const alertSendPulseTariff = async (source: string, body: unknown, getBalance: () => Promise<number | null>): Promise<void> => {
   try {
      if (!isPaidTariffError(body)) return;
      const now = Date.now();
      if (now - lastAlertAt < ALERT_EVERY_MS) return;
      lastAlertAt = now;

      const url = Deno.env.get('SUPABASE_URL') ?? '';
      const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
      if (!url || !key) return;
      const svc = createClient(url, key);
      const { data } = await svc.from('telegram_bot_settings').select('key, value').in('key', [ALERT_KEY, 'kyc_alert_chat_id']);
      const setting = (k: string) => ((data ?? []) as Array<{ key: string; value: string | null }>).find((r) => r.key === k)?.value ?? '';
      // Other isolates see the same failures: one alert an hour between them all.
      const last = Date.parse(setting(ALERT_KEY));
      if (!Number.isNaN(last) && now - last < ALERT_EVERY_MS) return;
      await svc.from('telegram_bot_settings').upsert({ key: ALERT_KEY, value: new Date(now).toISOString() }, { onConflict: 'key' });

      const chatId = setting('kyc_alert_chat_id').trim();
      if (!chatId) {
         console.error('billingAlerts: kyc_alert_chat_id not set — cannot alert');
         return;
      }
      try {
         await sendTelegramMessage(chatId, buildTariffAlert(source, await getBalance()));
      } catch (err) {
         // Not sent: un-claim the hour so the next failure tries again.
         lastAlertAt = 0;
         await svc.from('telegram_bot_settings').upsert({ key: ALERT_KEY, value: '' }, { onConflict: 'key' });
         throw err;
      }
      console.log(JSON.stringify({ evt: 'sendpulse_tariff_alert_sent', source }));
   } catch (err) {
      console.error('billingAlerts: tariff alert failed', err instanceof Error ? err.message : err);
   }
};

export type DeepSeekBalance = { amount: number; currency: string; available: boolean };

/** DeepSeek account balance, or null when it can't be read. Never throws. */
export const fetchDeepSeekBalance = async (apiKey = Deno.env.get('DEEPSEEK_API_KEY') ?? ''): Promise<DeepSeekBalance | null> => {
   if (!apiKey) return null;
   try {
      const res = await fetch('https://api.deepseek.com/user/balance', {
         signal: AbortSignal.timeout(4000),
         headers: { Authorization: `Bearer ${apiKey}` }
      });
      if (!res.ok) return null;
      const data = await res.json();
      const info = data?.balance_infos?.[0];
      const amount = Number(info?.total_balance);
      if (!info || Number.isNaN(amount)) return null;
      return { amount, currency: String(info.currency ?? 'USD'), available: data?.is_available !== false };
   } catch {
      return null;
   }
};

const money = (amount: number, currency: string) => (currency === 'USD' ? `$${amount.toFixed(2)}` : `${amount.toFixed(2)} ${currency}`);

/** The billing line(s) for the daily team ping. Null balance = couldn't check; 'off' = DeepSeek is not used now. */
export const billingLines = (sendpulseUsd: number | null, deepseek: DeepSeekBalance | 'off' | null): string[] => {
   const sp =
      sendpulseUsd === null
         ? 'SendPulse ❓ could not check'
         : `SendPulse ${sendpulseUsd < SENDPULSE_LOW_USD ? '⚠️ ' : ''}$${sendpulseUsd.toFixed(2)}`;
   const dsLow = deepseek !== null && deepseek !== 'off' && (!deepseek.available || (deepseek.currency === 'USD' && deepseek.amount < DEEPSEEK_LOW_USD));
   const ds =
      deepseek === 'off' ? '' : deepseek === null ? 'DeepSeek ❓ could not check' : `DeepSeek ${dsLow ? '⚠️ ' : ''}${money(deepseek.amount, deepseek.currency)}`;
   const lines = [`💳 ${[sp, ds].filter(Boolean).join(' · ')}`];
   if (sendpulseUsd !== null && sendpulseUsd < SENDPULSE_LOW_USD)
      lines.push(
         `SendPulse auto top-up should keep it above $${SENDPULSE_LOW_USD}: check the card. The $12 plan renews from this balance.`
      );
   if (dsLow) lines.push('DeepSeek is low: top up at https://platform.deepseek.com before AI checks stop.');
   return lines;
};
