// Fee discount: the extra actions confirm-loan-payment answers, and the hourly housekeeping that loan-access
// runs (the project cannot add edge functions or needs no new cron job: it rides on existing ones).
//
//   { action: 'fee_discount_quote', loanAmount, total, split }   borrower. Reads the reserve on Base, then
//        public.fee_discount_hold() decides and reserves the dollar for 30 minutes. The request form shows the
//        struck fee only on { ok: true }.
//   { action: 'fee_discount_status' }                            admin. Reserve status: both wallets, allowance,
//        balance, used today, pending top-ups (and which need a person), errors, recent ledger.
//   { action: 'fee_discount_set_spender' }                       owner. Writes the server wallet's own address
//        into settings as the spender (what the owner must approve).
//   { action: 'fee_discount_send', loanId }                      owner / admin. "Send top-up": settle or retry.
//   { action: 'fee_discount_tick' }                              owner / admin. Run the hourly housekeeping now.
//
//   runFeeDiscountTick()   hourly, from loan-access's book_nudge run (cron loan-access-book-nudge-hourly):
//        repair half-finished closes, retry waiting top-ups (never declaring anything dead), tell lenders, check
//        which discounted vault loans are still open in the vault, and re-alert the team once a day while
//        anything is waiting.
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { getSetting, makeChain, makeTopUpDeps } from './feeDiscountChain.ts';
import { sendTopUp, type TopUpResult } from './feeDiscountSender.ts';
import { sendTelegramMessage } from './telegram.ts';

type Json = (body: Record<string, unknown>, status?: number) => Response;

export const isFeeDiscountAction = (action: unknown): action is string => typeof action === 'string' && action.startsWith('fee_discount_');

const ADDRESS = /^0x[0-9a-f]{40}$/;
const DAILY_ALERT_KEY = 'fee_discount_daily_alert_day';
const MAX_PER_TICK = 10;
const usd = (n: unknown) => `$${(Math.round(Number(n ?? 0) * 100) / 100).toFixed(2).replace(/\.00$/, '')}`;

const tellTeam = async (svc: SupabaseClient, text: string, borrowerUserId?: string | null) => {
   const chatId = await getSetting(svc, 'kyc_alert_chat_id');
   if (!chatId) return;
   await sendTelegramMessage(chatId, text, borrowerUserId ? { aboutUserIds: [borrowerUserId] } : {}).catch((err) =>
      console.error('[feeDiscount] team alert failed', err)
   );
};

/** The lender's "repaid" notice for a discounted loan (the function itself decides the wording and never sends twice). */
const notifyLender = async (svc: SupabaseClient, loanId: string, topUpStillOnItsWay: boolean) => {
   const { error } = await svc.functions.invoke('loan-repayment-received-notification', {
      body: { loanId, feeDiscountLenderOnly: true, ...(topUpStillOnItsWay ? { feeDiscountLenderNote: true } : {}) }
   });
   if (error) console.error('[feeDiscount] lender notice failed', error.message);
};

export const vaultAbsorbedAlertText = (info: { trackingId: string | null; amount: number }) =>
   `🏦 <b>Fee discount</b>: ${info.trackingId ?? 'A vault loan'} was repaid with a ${usd(info.amount)} discount. The lending wallet is the reserve, ` +
   `so nothing was sent. Press <b>Pay vault</b> (Admin → Credit line) to close.`;

/**
 * Right after a repayment closed a discounted loan. top_up_pending → send the top-up (after finishing any
 * half-written bookkeeping). absorbed (the lender wallet IS the reserve) → nothing moves, but a vault loan
 * still has that dollar open in the vault: tell the team to press Pay vault. Never throws.
 */
export const sendFeeDiscountTopUp = async (svc: SupabaseClient, loanId: string, loan?: Record<string, unknown>): Promise<TopUpResult> => {
   try {
      if (loan?.fee_discount_state === 'absorbed') {
         if (loan.vault_address) {
            await tellTeam(
               svc,
               vaultAbsorbedAlertText({
                  trackingId: (loan.tracking_id as string | null) ?? null,
                  amount: Number(loan.fee_discount_amount ?? 0)
               }),
               typeof loan.borrower_user_id === 'string' ? loan.borrower_user_id : null
            );
         }
         return { status: 'absorbed' };
      }
      // If the repayment trigger had to fall back (the loan is closed, the discount row is not), finish that first.
      const { error: repairError } = await svc.rpc('fee_discount_repair');
      if (repairError) console.error('[feeDiscount] repair failed', repairError.message);
      const result = await sendTopUp(makeTopUpDeps(svc), loanId, 'auto');
      if (result.status === 'sent') await notifyLender(svc, loanId, false);
      return result;
   } catch (err) {
      console.error('[feeDiscount] top-up failed', err);
      return { status: 'needs_check' };
   }
};

type TickWork = {
   errors: Array<{ id: number; loan_id: string | null; place: string; message: string | null; detail: Record<string, unknown> | null }>;
   pending: Array<{ loan_id: string; tracking_id: string | null; amount: number | null; needs_person: boolean; used_at: string | null }>;
   lender_due: Array<{ loan_id: string; state: string }>;
   vault_open: Array<{ loan_id: string; tracking_id: string | null; amount: number | null; vault_address: string; state: string }>;
};

/** The team's once-a-day reminder while anything is still waiting. Pure. */
export const dailyOpenText = (open: { waiting: string[]; needsPerson: string[]; vault: string[] }): string | null => {
   if (!open.waiting.length && !open.needsPerson.length && !open.vault.length) return null;
   const lines = ['🧾 <b>Fee discount: still open</b>'];
   if (open.waiting.length) lines.push(`• Top-ups waiting (retried every hour): ${open.waiting.join(', ')}`);
   if (open.needsPerson.length)
      lines.push(`• Need a person (owner: Admin → Fee discount reserve → Mark resolved by hand): ${open.needsPerson.join(', ')}`);
   if (open.vault.length) lines.push(`• Press <b>Pay vault</b> (Admin → Credit line) to close: ${open.vault.join(', ')}`);
   return lines.join('\n');
};

const bangkokDay = (ms: number) => new Date(ms + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);

/**
 * The hourly housekeeping. Never throws. With nothing waiting it costs two small database calls and no
 * chain reads. Before the migration is applied the first call fails and it returns at once.
 */
export const runFeeDiscountTick = async (svc: SupabaseClient, now = Date.now()): Promise<Record<string, unknown>> => {
   try {
      const { data: repaired, error: repairError } = await svc.rpc('fee_discount_repair');
      if (repairError) return { skipped: repairError.message };
      const { data, error } = await svc.rpc('fee_discount_tick_work');
      if (error) return { skipped: error.message };
      const work = (data ?? {}) as Partial<TickWork>;
      const errors = work.errors ?? [];
      const pending = work.pending ?? [];
      const lenderDue = work.lender_due ?? [];
      const vaultOpen = work.vault_open ?? [];

      // Something went wrong inside a trigger: the team hears it once (the borrower was not affected).
      for (const row of errors.slice(0, 5)) {
         const closed = row.detail?.closed_for_borrower === true;
         await tellTeam(
            svc,
            `⚠️ <b>Fee discount: internal error</b> (${row.place}${row.loan_id ? `, loan ${row.loan_id}` : ''}): ${row.message ?? 'unknown'}.\n` +
               (closed
                  ? "The borrower's loan was still closed in full; our top-up follows by the normal path."
                  : 'The repayment was recorded as it came in. Check the loan.')
         );
      }

      // Waiting top-ups: start one where none is open; read receipts; never declare anything dead.
      const results: Record<string, string> = {};
      let deps: ReturnType<typeof makeTopUpDeps> | null = null;
      for (const row of pending.filter((p) => !p.needs_person).slice(0, MAX_PER_TICK)) {
         // Short receipt waits here: the next hourly run looks again.
         deps = deps ?? { ...makeTopUpDeps(svc), receiptPolls: 3 };
         const result = await sendTopUp(deps, row.loan_id, 'retry');
         results[row.tracking_id ?? row.loan_id] = result.error ? `${result.status} (${result.error})` : result.status;
         if (result.status === 'sent') await notifyLender(svc, row.loan_id, false);
      }

      // Lenders not told yet: the top-up landed, or 10 minutes passed without it ("$21 received, $1 on its way").
      for (const row of lenderDue.slice(0, MAX_PER_TICK)) {
         await notifyLender(svc, row.loan_id, row.state === 'top_up_pending' || row.state === 'claimed');
      }

      // Discounted vault loans: is the reserve's dollar still open in the vault?
      const vaultStillOpen: string[] = [];
      if (vaultOpen.length) {
         const chain = makeChain(svc);
         for (const row of vaultOpen.slice(0, 20)) {
            let left: bigint | null = null;
            try {
               left = await chain.vaultDueLeft(row.vault_address, row.loan_id);
            } catch (err) {
               console.error('[feeDiscount] vault read failed', err);
            }
            if (left === 0n) await svc.rpc('fee_discount_stamp', { p_loan_id: row.loan_id, p_what: 'vault_closed' });
            else vaultStillOpen.push(`${row.tracking_id ?? row.loan_id} (${usd(row.amount)})`);
         }
      }

      // Once a day (Bangkok date) while anything is still open.
      const stillWaiting = pending
         .filter((p) => !p.needs_person && results[p.tracking_id ?? p.loan_id] !== 'sent')
         .map((p) => `${p.tracking_id ?? p.loan_id} (${usd(p.amount)})`);
      const needsPerson = pending.filter((p) => p.needs_person).map((p) => `${p.tracking_id ?? p.loan_id} (${usd(p.amount)})`);
      const text = dailyOpenText({ waiting: stillWaiting, needsPerson, vault: vaultStillOpen });
      let dailySent = false;
      if (text) {
         const today = bangkokDay(now);
         if ((await getSetting(svc, DAILY_ALERT_KEY)) !== today) {
            await svc
               .from('telegram_bot_settings')
               .upsert({ key: DAILY_ALERT_KEY, value: today, updated_at: new Date(now).toISOString() }, { onConflict: 'key' });
            await tellTeam(svc, text);
            dailySent = true;
         }
      }
      return {
         repaired,
         errors: errors.length,
         retried: results,
         lenders: lenderDue.length,
         vault_open: vaultStillOpen.length,
         daily_alert: dailySent
      };
   } catch (err) {
      console.error('[feeDiscount] tick failed', err);
      return { error: err instanceof Error ? err.message : String(err) };
   }
};

const quote = async (svc: SupabaseClient, userId: string, body: Record<string, unknown>) => {
   const loanAmount = Number(body.loanAmount);
   const total = Number(body.total);
   if (!Number.isFinite(loanAmount) || !Number.isFinite(total) || loanAmount <= 0 || total <= loanAmount)
      return { ok: false, reason: 'bad_input' };

   // Off (or not on the test list): answer without touching the chain or writing anything.
   const { data: enabled, error: enabledError } = await svc.rpc('fee_discount_enabled_for', { p_user: userId });
   if (enabledError || enabled !== true) return { ok: false, reason: 'off' };

   const reserve = (await getSetting(svc, 'fee_discount_reserve_wallet')).toLowerCase();
   const spenderSetting = (await getSetting(svc, 'fee_discount_spender_wallet')).toLowerCase();
   let allowance = 0n;
   let balance = 0n;
   let readFailed: string | null = null;
   if (!ADDRESS.test(reserve) || !ADDRESS.test(spenderSetting)) {
      readFailed = 'no_reserve';
   } else {
      try {
         const chain = makeChain(svc);
         // The allowance that counts is the one given to the wallet the server really signs with.
         if ((await chain.spender()) !== spenderSetting) readFailed = 'spender_mismatch';
         else [allowance, balance] = await Promise.all([chain.allowance(reserve, spenderSetting), chain.balance(reserve)]);
      } catch (err) {
         console.error('[feeDiscount] quote: chain read failed', err);
         readFailed = 'rpc';
      }
   }
   // A failed read counts as an empty reserve: no new hold, and an older hold is dropped.
   const cap = (v: bigint) => Number(v > 9_000_000_000_000n ? 9_000_000_000_000n : v);
   const { data, error } = await svc.rpc('fee_discount_hold', {
      p_user: userId,
      p_loan_amount: loanAmount,
      p_total: total,
      p_split: body.split === true,
      p_allowance_micros: readFailed ? 0 : cap(allowance),
      p_balance_micros: readFailed ? 0 : cap(balance)
   });
   if (error) {
      console.error('[feeDiscount] quote: hold failed', error.message);
      return { ok: false, reason: 'error' };
   }
   const result = (data ?? { ok: false, reason: 'error' }) as Record<string, unknown>;
   if (result.ok !== true && readFailed) return { ok: false, reason: readFailed };
   return result;
};

const adminRole = async (svc: SupabaseClient, userId: string): Promise<string | null> => {
   const { data } = await svc.from('admin_users').select('role').eq('user_id', userId).eq('active', true).maybeSingle();
   return ((data as { role?: string } | null)?.role ?? null) as string | null;
};

const status = async (svc: SupabaseClient) => {
   const { data: overview, error } = await svc.rpc('fee_discount_admin_overview');
   if (error) return { error: error.message };
   const o = (overview ?? {}) as Record<string, unknown>;
   const reserve = String(o.reserve_wallet ?? '');
   const chainSide: Record<string, unknown> = {
      server_wallet: null,
      allowance_micros: null,
      balance_micros: null,
      server_eth_wei: null,
      chain_error: null
   };
   try {
      const chain = makeChain(svc);
      const serverWallet = await chain.spender();
      chainSide.server_wallet = serverWallet;
      chainSide.server_eth_wei = (await chain.ethBalance()).toString();
      if (ADDRESS.test(reserve)) {
         const [allowance, balance] = await Promise.all([chain.allowance(reserve, serverWallet), chain.balance(reserve)]);
         chainSide.allowance_micros = allowance.toString();
         chainSide.balance_micros = balance.toString();
      }
   } catch (err) {
      chainSide.chain_error = err instanceof Error ? err.message : String(err);
   }
   return { ...o, ...chainSide, spender_matches: chainSide.server_wallet !== null && chainSide.server_wallet === o.spender_wallet };
};

export const handleFeeDiscountAction = async (req: Request, body: Record<string, unknown>, json: Json): Promise<Response> => {
   const action = String(body.action);
   const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
   const svc = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '');
   const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
   if (!token) return json({ error: 'Missing Authorization header' }, 401);
   const { data: userData, error: userError } = await svc.auth.getUser(token);
   const userId = userData?.user?.id;
   if (userError || !userId) return json({ error: 'Not authenticated' }, 401);

   if (action === 'fee_discount_quote') return json(await quote(svc, userId, body));

   const role = await adminRole(svc, userId);
   if (!role) return json({ error: 'Forbidden: admin account required' }, 403);

   if (action === 'fee_discount_status') return json(await status(svc));

   if (action === 'fee_discount_set_spender') {
      if (role !== 'owner') return json({ error: 'Only the owner can set the spender' }, 403);
      let serverWallet: string;
      try {
         serverWallet = await makeChain(svc).spender();
      } catch (err) {
         return json({ error: err instanceof Error ? err.message : 'No server wallet' }, 409);
      }
      const { error } = await svc
         .from('telegram_bot_settings')
         .upsert({ key: 'fee_discount_spender_wallet', value: serverWallet, updated_at: new Date().toISOString() }, { onConflict: 'key' });
      if (error) return json({ error: error.message }, 500);
      await svc.from('fee_discount_events').insert({ kind: 'config', user_id: userId, detail: { spender_wallet: serverWallet } });
      return json({ ok: true, spender_wallet: serverWallet });
   }

   if (role !== 'owner' && role !== 'admin') return json({ error: 'Only an owner or admin can do this' }, 403);

   if (action === 'fee_discount_send') {
      const loanId = typeof body.loanId === 'string' ? body.loanId : '';
      if (!/^[0-9a-f-]{36}$/i.test(loanId)) return json({ error: 'Missing loanId' }, 400);
      await svc.rpc('fee_discount_repair');
      const result = await sendTopUp(makeTopUpDeps(svc), loanId, 'admin');
      if (result.status === 'sent') await notifyLender(svc, loanId, false);
      await svc
         .from('admin_audit_logs')
         .insert({ actor_user_id: userId, action: 'fee_discount_send_top_up', target_table: 'loans', target_id: loanId, metadata: result });
      return json({ result });
   }

   if (action === 'fee_discount_tick') return json({ result: await runFeeDiscountTick(svc) });

   return json({ error: 'Unknown fee discount action' }, 400);
};
