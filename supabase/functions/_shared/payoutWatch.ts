// Tells the team when a peso payout to a bank (Stableyard) goes wrong. The 💸 Cash-out post only says the USDC left
// the wallet; this says whether the pesos arrived.
//   • failed: the bank or the payout partner refused it. The USDC is on its way back, about a day.
//   • on_hold: Stableyard has to step in. Nobody retries or replaces it; the borrower was told we will message them.
//   • refunded: the USDC is back in the borrower's wallet.
//   • stuck: sent over 30 minutes ago and still not paid (also: sent after the price had run out).
// Two paths call notePayout(): the app's poll (stableyard-deposit-address { cashOut: 'get' }, within seconds) and the
// 5-minute sweep ({ cashOutTick: 'payouts' }) for borrowers who closed the app. A guarded update on
// stableyard_qr_quotes makes sure each change is posted once.
import { BANK_WAY, DEFAULT_CASHOUT_ALERT_CHAT_ID, describeWho, formatBangkok } from './cashoutAlert.ts';
import { failureReason, payoutIsOver, payoutOutcome, type PayoutOutcome, type PayoutRead } from './pesoCashOut.ts';
import { stableyard } from './stableyard.ts';
import { sendTelegramMessage } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;
type ReadPayment = (paymentId: string) => Promise<{ ok: boolean; data?: unknown }>;

export const STUCK_AFTER_MS = 30 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** How long a sent payout is watched: money that comes back takes about a day. Same days in the migration. */
export const WATCH_SENT_DAYS = 7;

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
   payout_reason: string | null;
   market_rate: number | string | null;
};

const QUOTE_COLUMNS =
   'id, user_id, payment_id, fiat_amount, fiat_currency, merchant_name, sent_tx_hash, created_at, payout_state, payout_alerted, payout_reason, market_rate';

export type PayoutAlert = 'failed' | 'on_hold' | 'refunded' | 'stuck';

/** Which alert this payment needs now, or null. `alerted` = the last one posted for it. */
export const alertFor = (outcome: PayoutOutcome, alerted: string | null, sent: boolean, ageMs: number): PayoutAlert | null => {
   if (outcome === 'failed' || outcome === 'on_hold' || outcome === 'refunded') return alerted === outcome ? null : outcome;
   if ((outcome === 'pending' || outcome === 'expired') && sent && ageMs >= STUCK_AFTER_MS && !alerted) return 'stuck';
   return null;
};

/** "Bank payout: BDO ••1234" → the bank and the last four, as the card shows them. */
export const bankOfPayout = (merchant: string | null): { bank: string; last4: string } | null => {
   const found = /^Bank payout:\s*(.+?)\s*••(\d{1,4})$/.exec(merchant ?? '');
   return found ? { bank: found[1], last4: found[2] } : null;
};

const where = (merchant: string | null) => (merchant ?? '').replace(/^Bank payout:\s*/i, '').trim() || 'bank';

const pesos = (amount: number | string | null, currency: string | null) => {
   const n = Number(amount);
   if (!Number.isFinite(n)) return '?';
   const text = n.toLocaleString('en-US', { maximumFractionDigits: 2 });
   return (currency ?? 'PHP') === 'PHP' ? `₱${text}` : `${text} ${currency}`;
};

export const buildPayoutAlert = (
   kind: PayoutAlert,
   row: Pick<QuoteRow, 'user_id' | 'payment_id' | 'fiat_amount' | 'fiat_currency' | 'merchant_name' | 'created_at'>,
   who: string,
   hadFailed: boolean,
   reason: string | null = null
) => {
   const what = `${pesos(row.fiat_amount, row.fiat_currency)} → ${where(row.merchant_name)}`;
   const head = {
      failed: `🚨 Cash-out FAILED: ${what}`,
      on_hold: `🚨 Cash-out ON HOLD: ${what}`,
      refunded: hadFailed ? `↩️ Cash-out refunded: ${what}` : `🚨 Cash-out failed, already refunded: ${what}`,
      stuck: `⏳ Cash-out not paid after 30 min: ${what}`
   }[kind];
   const next = {
      failed:
         'The pesos did not arrive. Stableyard sends the USDC back to their wallet, about a day. Not back tomorrow: message Stableyard with the payment id.',
      on_hold:
         'Stableyard has to step in: message them with the payment id. Do not send it again. The app told the borrower that we will message them.',
      refunded: 'The USDC is back in their wallet. They can try again with the right account number.',
      stuck: 'Stableyard has not paid it yet. If it is still stuck soon, message Stableyard with the payment id.'
   }[kind];
   return [
      head,
      '',
      `Who: ${who}`,
      `How: ${BANK_WAY}`,
      `Sent: ${formatBangkok(new Date(row.created_at))}`,
      ...(reason ? [`Why: ${reason}`] : []),
      next,
      `Payment: ${row.payment_id}`,
      `Admin: https://moodeng.app/admin/user/${row.user_id}`
   ].join('\n');
};

const teamChat = async (svc: SupabaseClient) => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'cashout_alert_chat_id').maybeSingle();
   return String(data?.value ?? '').trim() || DEFAULT_CASHOUT_ALERT_CHAT_ID;
};

/**
 * Record what Stableyard says about one logged payout, and why, and post an alert if it changed for the worse (or came
 * back). Never throws. Returns the alert posted, if any.
 */
export const notePayout = async (
   svc: SupabaseClient,
   row: QuoteRow,
   payment: PayoutRead,
   now = Date.now()
): Promise<PayoutAlert | null> => {
   try {
      // "refunded" is the end, also when the team wrote it by hand to let somebody cash out again.
      if (row.payout_state === 'refunded') return null;
      const outcome = payoutOutcome(payment);
      const reason = failureReason(payment) ?? row.payout_reason ?? null;
      if (outcome !== row.payout_state || reason !== (row.payout_reason ?? null)) {
         await svc.from('stableyard_qr_quotes').update({ payout_state: outcome, payout_reason: reason }).eq('id', row.id);
      }
      const kind = alertFor(outcome, row.payout_alerted, Boolean(row.sent_tx_hash), now - Date.parse(row.created_at));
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
      const hadFailed = row.payout_alerted === 'failed' || row.payout_alerted === 'on_hold';
      try {
         await sendTelegramMessage(await teamChat(svc), buildPayoutAlert(kind, row, who, hadFailed, reason), {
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

/** The person's own logged payout with this payment id. */
export const payoutRow = async (svc: SupabaseClient, userId: string, paymentId: string): Promise<QuoteRow | null> => {
   const { data } = await svc
      .from('stableyard_qr_quotes')
      .select(QUOTE_COLUMNS)
      .eq('user_id', userId)
      .eq('payment_id', paymentId)
      .maybeSingle();
   return (data as QuoteRow | null) ?? null;
};

export const paymentIn = (data: unknown): PayoutRead | null =>
   ((data as { payment?: PayoutRead } | null)?.payment ?? (data as PayoutRead | null)) || null;

/**
 * One cash-out at a time: their payout whose USDC was sent and that is not over yet, or null. What the table says last is
 * not enough (the sweep may be minutes behind), so each open one is read again. One that can not be read counts as open
 * for three days; after that it no longer holds them back.
 */
export const openPayout = async (
   svc: SupabaseClient,
   userId: string,
   read: ReadPayment = stableyard.getPayment,
   now = Date.now()
): Promise<{ row: QuoteRow; outcome: PayoutOutcome } | null> => {
   const { data, error } = await svc
      .from('stableyard_qr_quotes')
      .select(QUOTE_COLUMNS)
      .eq('user_id', userId)
      .not('sent_tx_hash', 'is', null)
      .not('payment_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(20);
   if (error) throw new Error(`open payouts: ${error.message}`);
   for (const row of (data ?? []) as QuoteRow[]) {
      if (row.payout_state && payoutIsOver(row.payout_state as PayoutOutcome)) continue;
      const got = await read(row.payment_id);
      const payment = got.ok ? paymentIn(got.data) : null;
      if (!payment) {
         if (now - Date.parse(row.created_at) < 3 * DAY_MS) return { row, outcome: 'pending' };
         continue;
      }
      await notePayout(svc, row, payment, now);
      const outcome = payoutOutcome(payment);
      if (!payoutIsOver(outcome)) return { row, outcome };
   }
   return null;
};

/**
 * The sweep: every payout that isn't settled yet. Sent ones are watched for a week (until they settle); unsent prices
 * only for 2 hours (in case the app closed before reporting the send).
 */
export const watchPayouts = async (svc: SupabaseClient, now = Date.now(), read: ReadPayment = stableyard.getPayment) => {
   const { data, error } = await svc
      .from('stableyard_qr_quotes')
      .select(QUOTE_COLUMNS)
      .not('payment_id', 'is', null)
      .gte('created_at', new Date(now - WATCH_SENT_DAYS * DAY_MS).toISOString())
      .or('payout_state.is.null,payout_state.not.in.(succeeded,refunded,expired),and(payout_state.eq.expired,sent_tx_hash.not.is.null)')
      .or(`sent_tx_hash.not.is.null,created_at.gte.${new Date(now - 2 * 60 * 60 * 1000).toISOString()}`)
      .order('created_at', { ascending: false })
      .limit(25);
   if (error) return { ok: false as const, error: error.message };
   const rows = (data ?? []) as QuoteRow[];
   const alerts: string[] = [];
   let unread = 0;
   for (const row of rows) {
      const got = await read(row.payment_id);
      const payment = got.ok ? paymentIn(got.data) : null;
      if (!payment) {
         unread += 1;
         continue;
      }
      const kind = await notePayout(svc, row, payment, now);
      if (kind) alerts.push(`${kind}:${row.payment_id}`);
   }
   return { ok: true as const, checked: rows.length, unread, alerts };
};
