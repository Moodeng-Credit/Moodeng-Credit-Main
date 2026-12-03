// Tells the team when a Stableyard peso payout (bank or QR cash-out) goes wrong. The 💸 Cash-out post
// only says the USDC left the wallet; this says whether the pesos arrived.
//   • failed: Stableyard's payout partner refused it (offrampStatus failed / requires_intervention).
//     The USDC sits with Stableyard until they retry or refund, so someone has to message them.
//   • refunded: the USDC came back to the borrower's wallet.
//   • stuck: sent over 30 minutes ago and still not paid.
// Two paths call notePayout(): the app's poll (stableyard-deposit-address 'get', so the alert lands
// within seconds of the borrower seeing the failure) and a 5-minute sweep (stableyard-partner-check
// { watchPayouts: true }) for borrowers who closed the app. A guarded update on stableyard_qr_quotes
// makes sure each change is posted once.
import { DEFAULT_CASHOUT_ALERT_CHAT_ID, describeWho, formatBangkok } from './cashoutAlert.ts';
import { stableyard } from './stableyard.ts';
import { sendTelegramMessage } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

export type PayoutRead = {
   id?: string | null;
   status?: string | null;
   offrampStatus?: string | null;
   operationalState?: string | null;
   operationalReasonCode?: string | null;
   refundSummary?: { status?: string | null } | null;
};

export type PayoutOutcome = 'succeeded' | 'failed' | 'refunded' | 'expired' | 'pending';

const FINAL: PayoutOutcome[] = ['succeeded', 'refunded', 'expired'];
export const STUCK_AFTER_MS = 30 * 60 * 1000;

/** Same reading as the app's payoutStatus(): `status` alone says "succeeded" for a refunded payout. */
export const payoutOutcome = (p: PayoutRead | null | undefined): PayoutOutcome => {
   if (!p) return 'pending';
   const off = p.offrampStatus ?? '';
   if (off === 'refunded' || p.refundSummary?.status === 'refunded') return 'refunded';
   if (off === 'failed' || p.operationalState === 'requires_intervention') return 'failed';
   if (off === 'succeeded' || p.status === 'succeeded') return 'succeeded';
   if (['expired', 'cancelled', 'canceled', 'failed'].includes(p.status ?? '')) return 'expired';
   return 'pending';
};

export type QuoteRow = {
   id: number;
   user_id: string;
   payment_id: string;
   fiat_amount: number | string | null;
   fiat_currency: string | null;
   merchant_name: string | null;
   sent_tx_hash: string | null;
   created_at: string;
   payout_state: string | null;
   payout_alerted: string | null;
};

const QUOTE_COLUMNS = 'id, user_id, payment_id, fiat_amount, fiat_currency, merchant_name, sent_tx_hash, created_at, payout_state, payout_alerted';

/** Which alert this payment needs now, or null. `alerted` = the last one posted for it. */
export const alertFor = (outcome: PayoutOutcome, alerted: string | null, sent: boolean, ageMs: number): 'failed' | 'refunded' | 'stuck' | null => {
   if (outcome === 'failed') return alerted === 'failed' ? null : 'failed';
   if (outcome === 'refunded') return alerted === 'refunded' ? null : 'refunded';
   if (outcome === 'pending' && sent && ageMs >= STUCK_AFTER_MS && !alerted) return 'stuck';
   return null;
};

const where = (merchant: string | null) => (merchant ?? '').replace(/^Bank payout:\s*/i, '').trim() || 'bank';

const pesos = (amount: number | string | null, currency: string | null) => {
   const n = Number(amount);
   if (!Number.isFinite(n)) return '?';
   const text = n.toLocaleString('en-US', { maximumFractionDigits: 2 });
   return (currency ?? 'PHP') === 'PHP' ? `₱${text}` : `${text} ${currency}`;
};

export const buildPayoutAlert = (
   kind: 'failed' | 'refunded' | 'stuck',
   row: Pick<QuoteRow, 'user_id' | 'payment_id' | 'fiat_amount' | 'fiat_currency' | 'merchant_name' | 'created_at'>,
   who: string,
   hadFailed: boolean
) => {
   const head = {
      failed: `🚨 Cash-out FAILED: ${pesos(row.fiat_amount, row.fiat_currency)} → ${where(row.merchant_name)}`,
      refunded: hadFailed
         ? `↩️ Refunded: ${pesos(row.fiat_amount, row.fiat_currency)} → ${where(row.merchant_name)}`
         : `🚨 Cash-out failed, already refunded: ${pesos(row.fiat_amount, row.fiat_currency)} → ${where(row.merchant_name)}`,
      stuck: `⏳ Cash-out not paid after 30 min: ${pesos(row.fiat_amount, row.fiat_currency)} → ${where(row.merchant_name)}`
   }[kind];
   const what = {
      failed: "Stableyard's payout partner refused it. The USDC is held by Stableyard until they retry or refund it: message them with the payment id.",
      refunded: 'The USDC is back in their wallet. They can try again (maybe another bank).',
      stuck: 'Stableyard has not paid it yet. If it is still stuck soon, message Stableyard with the payment id.'
   }[kind];
   return [
      head,
      '',
      `Who: ${who}`,
      `Sent: ${formatBangkok(new Date(row.created_at))}`,
      what,
      `Payment: ${row.payment_id}`,
      `Admin: https://moodeng.app/admin/user/${row.user_id}`
   ].join('\n');
};

const teamChat = async (svc: SupabaseClient) => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'cashout_alert_chat_id').maybeSingle();
   return String(data?.value ?? '').trim() || DEFAULT_CASHOUT_ALERT_CHAT_ID;
};

/**
 * Record what Stableyard says about one logged payout and post an alert if it changed for the worse
 * (or came back). Never throws. Returns the alert posted, if any.
 */
export const notePayout = async (svc: SupabaseClient, row: QuoteRow, payment: PayoutRead, now = Date.now()) => {
   try {
      const outcome = payoutOutcome(payment);
      const ageMs = now - Date.parse(row.created_at);
      const kind = alertFor(outcome, row.payout_alerted, Boolean(row.sent_tx_hash), ageMs);
      if (outcome !== row.payout_state) {
         await svc.from('stableyard_qr_quotes').update({ payout_state: outcome }).eq('id', row.id);
      }
      if (!kind) return null;
      // Claim the alert: only one caller (app poll or sweep) wins the update.
      let claim = svc.from('stableyard_qr_quotes').update({ payout_alerted: kind }).eq('id', row.id);
      claim = row.payout_alerted ? claim.eq('payout_alerted', row.payout_alerted) : claim.is('payout_alerted', null);
      const { data: claimed } = await claim.select('id');
      if (!claimed?.length) return null;

      const { data: user } = await svc
         .from('users')
         .select('username, display_name, telegram_username, email, market, is_test')
         .eq('id', row.user_id)
         .maybeSingle();
      const who =
         describeWho({
            id: row.user_id,
            username: user?.username,
            displayName: user?.display_name,
            telegramUsername: user?.telegram_username,
            email: user?.email,
            market: user?.market
         }) + (user?.is_test ? ' (test)' : '');
      try {
         await sendTelegramMessage(await teamChat(svc), buildPayoutAlert(kind, row, who, row.payout_alerted === 'failed'), {
            aboutUserIds: [row.user_id]
         });
      } catch (err) {
         // Not posted: give the claim back so the next check tries again.
         await svc.from('stableyard_qr_quotes').update({ payout_alerted: row.payout_alerted }).eq('id', row.id);
         throw err;
      }
      console.log(JSON.stringify({ evt: 'payout_alert', kind, payment: row.payment_id }));
      return kind;
   } catch (err) {
      console.error('[payoutWatch] note failed', row.payment_id, err instanceof Error ? err.message : err);
      return null;
   }
};

/** From the app's poll: we already have the payment, look up our row by its id. */
export const notePayoutById = async (svc: SupabaseClient, paymentId: string, payment: PayoutRead) => {
   const { data } = await svc.from('stableyard_qr_quotes').select(QUOTE_COLUMNS).eq('payment_id', paymentId).maybeSingle();
   return data ? await notePayout(svc, data as QuoteRow, payment) : null;
};

/**
 * The sweep: every payout from the last 3 days that isn't settled yet. Sent ones are watched until
 * they settle; unsent quotes only for 2 hours (in case the app closed before reporting the send).
 */
export const watchPayouts = async (svc: SupabaseClient, now = Date.now()) => {
   const since = new Date(now - 3 * 24 * 60 * 60 * 1000).toISOString();
   const unsentSince = new Date(now - 2 * 60 * 60 * 1000).toISOString();
   const { data, error } = await svc
      .from('stableyard_qr_quotes')
      .select(QUOTE_COLUMNS)
      .not('payment_id', 'is', null)
      .gte('created_at', since)
      .or(`payout_state.is.null,payout_state.not.in.(${FINAL.join(',')})`)
      .or(`sent_tx_hash.not.is.null,created_at.gte.${unsentSince}`)
      .order('created_at', { ascending: false })
      .limit(25);
   if (error) return { ok: false as const, error: error.message };
   const rows = (data ?? []) as QuoteRow[];
   const alerts: string[] = [];
   let unread = 0;
   for (const row of rows) {
      const read = await stableyard.getPayment(row.payment_id);
      const payment = (read.ok ? ((read.data as { payment?: PayoutRead })?.payment ?? read.data) : null) as PayoutRead | null;
      if (!payment) {
         unread += 1;
         continue;
      }
      const kind = await notePayout(svc, row, payment, now);
      if (kind) alerts.push(`${kind}:${row.payment_id}`);
   }
   return { ok: true as const, checked: rows.length, unread, alerts };
};
