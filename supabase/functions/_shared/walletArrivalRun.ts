// "Money arrived, tap Repay": the side effects (rules + words are in walletArrival.ts).
//
//   runWalletArrivals — admin-messenger { action: 'wallet_arrival_run', dry? } (pg_cron 'wallet-arrival'
//                       every 5 min via private.wallet_arrival_tick). For every borrower who still owes on a
//                       funded loan: read the USDC balance of their Moodeng wallet (users.wallet_address, the
//                       one the Repay screen pays from), compare it with the last reading
//                       (public.wallet_arrival_watch), and when money arrived tell them to tap Repay.
//
// Channel, first that works (same ladder as the cash-out check-in):
//   1. Messenger free text + Repay card, inside Meta's 24h window.
//   2. Messenger Page utility template moodeng_money_arrived (any time), Page-scoped id from our message log.
//   3. WhatsApp template moodeng_follow_up (with the moodeng.app/repay link).
//   4. moodeng_money_arrived again, Page-scoped id found by exact Facebook name.
// Every arrival is logged in public.wallet_arrivals and posted to the team (cash-out alert chat).
// Switch telegram_bot_settings.wallet_arrival_nudge: off | test (is_test accounts only) | on. Dry run sends
// nothing and writes nothing, whatever the switch says.
import { askToPay } from './paidScammerHold.ts';
import { autoPayUserIds } from './autoRepayRun.ts';
import { DEFAULT_CASHOUT_ALERT_CHAT_ID } from './cashoutAlert.ts';
import { pickNextRepay } from './cashoutRepayReminder.ts';
import { withFeeDiscounts } from './feeDiscountRows.ts';
import { fmtDate, isEarly, loanTimingFor, openLoanOwed, payFromAt } from './messengerLoanTiming.ts';
import { cleanTemplateParam, findPsidByName, sendUtilityTemplate } from './metaMessenger.ts';
import { readUsdcBalances } from './oldWalletWatchRead.ts';
import {
   FOLLOW_UP_TEMPLATE,
   getMessengerContact,
   isInsideMessagingWindow,
   sendMessengerMessage,
   type SendPulseContact,
   sendWhatsAppTemplateTo
} from './sendpulse.ts';
import { sendTelegramMessage } from './telegram.ts';
import { RPC_URL } from './usdcTransfer.ts';
import {
   type ArrivalFacts,
   arrivalFirstName,
   arrivalLang,
   arrivalMessengerText,
   arrivalTeamLine,
   arrivalTemplateParams,
   arrivalWhatsAppLine,
   decideArrival,
   MESSAGE_GAP_MS,
   MONEY_ARRIVED_TEMPLATE,
   REPAY_CARD
} from './walletArrival.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
type Mode = 'off' | 'test' | 'on';

export type ResolveMessengerContact = (
   svc: Svc,
   userId: string,
   storedId: string | null
) => Promise<{ id: string; contact: SendPulseContact } | null>;
export type MetaPsidForContact = (svc: Svc, contactId: string) => Promise<string | null>;

type ArrivalUser = {
   id: string;
   username: string | null;
   display_name: string | null;
   facebook_name: string | null;
   preferred_locale: string | null;
   is_test: boolean | null;
   market: string | null;
   user_role: string | null;
   wallet_address: string | null;
   wallet_provider: string | null;
   messenger_psid: string | null;
   messenger_verified_at: string | null;
   whatsapp_contact_id: string | null;
   notif_whatsapp: boolean | null;
};
const USER_COLUMNS =
   'id, username, display_name, facebook_name, preferred_locale, is_test, market, user_role, wallet_address, wallet_provider, messenger_psid, messenger_verified_at, whatsapp_contact_id, notif_whatsapp';

type LoanRow = {
   id: string;
   borrower_user_id: string;
   funded_at: string | null;
   due_date: string | null;
   due_timezone: string | null;
   total_repayment_amount: number | string | null;
   repaid_amount: number | string | null;
   repayment_schedule?: unknown;
   repayment_status: string | null;
   loan_status: string | null;
   refunded_at: string | null;
   offplatform_settled_at: string | null;
};

type WatchRow = { user_id: string; wallet: string; balance: number | string; seen_at: string; last_message_at: string | null };

const readMode = async (svc: Svc): Promise<Mode> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'wallet_arrival_nudge').maybeSingle();
   const v = String(data?.value ?? 'off')
      .trim()
      .toLowerCase();
   return v === 'on' || v === 'test' ? v : 'off';
};

const teamChat = async (svc: Svc) => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'cashout_alert_chat_id').maybeSingle();
   return String(data?.value ?? '').trim() || DEFAULT_CASHOUT_ALERT_CHAT_ID;
};

const whoLabel = (u: ArrivalUser) => {
   const name = u.display_name?.trim();
   const handle = u.username?.trim() ? `@${u.username.trim()}` : null;
   const who = [name, handle].filter(Boolean).join(' · ') || u.id.slice(0, 8);
   return u.is_test ? `${who} (test)` : who;
};

type Plan = { userId: string; who: string; note: string; amount?: number; balance?: number; payNow?: number; bestDay?: string | null };

/** The cron's job: read balances of everyone who owes, tell the ones whose money just arrived. */
export const runWalletArrivals = async (
   svc: Svc,
   resolveContact: ResolveMessengerContact,
   metaPsid: MetaPsidForContact,
   opts: { dry?: boolean } = {}
) => {
   const dry = Boolean(opts.dry);
   const mode = await readMode(svc);
   if (!dry && mode === 'off') return { ok: false, reason: 'switched_off' };
   const now = Date.now();

   // 1. Funded loans still owing, by borrower.
   const { data: loanData, error: loanErr } = await svc
      .from('loans')
      .select('*' /* the fee discount is merged on below (loan_fee_discounts) */)
      .eq('loan_status', 'Lent')
      .not('borrower_user_id', 'is', null)
      .not('funded_at', 'is', null)
      .is('refunded_at', null)
      .is('offplatform_settled_at', null)
      .limit(1000);
   if (loanErr) return { ok: false, reason: `loans: ${loanErr.message}` };
   const loans = (await withFeeDiscounts(svc, ((loanData ?? []) as LoanRow[]).filter(askToPay))) as LoanRow[];
   const owing = new Map<string, LoanRow[]>();
   for (const l of loans) {
      if (l.repayment_status === 'Paid' || openLoanOwed(l as never) <= 0.005) continue;
      owing.set(l.borrower_user_id, [...(owing.get(l.borrower_user_id) ?? []), l]);
   }
   const ids = [...owing.keys()];
   if (!ids.length) return { ok: true, dry, mode, watched: 0, arrivals: 0, sent: 0, plans: [] };

   // Their latest funding (any loan, paid or not): the loan money landing is not a top-up.
   const { data: fundedRows } = await svc
      .from('loans')
      .select('borrower_user_id, funded_at')
      .in('borrower_user_id', ids)
      .gte('funded_at', new Date(now - 24 * 3_600_000).toISOString());
   const lastFunded = new Map<string, string>();
   for (const r of (fundedRows ?? []) as Array<{ borrower_user_id: string; funded_at: string }>) {
      const prev = lastFunded.get(r.borrower_user_id);
      if (!prev || r.funded_at > prev) lastFunded.set(r.borrower_user_id, r.funded_at);
   }

   const [{ data: userRows }, { data: watchRows }] = await Promise.all([
      svc.from('users').select(USER_COLUMNS).in('id', ids),
      svc.from('wallet_arrival_watch').select('user_id, wallet, balance, seen_at, last_message_at').in('user_id', ids)
   ]);
   // Borrowers with an Instant Wallet (the only kind the app shows as "your Moodeng wallet"), never Indonesia
   // (they repay through Walt; WhatsApp there never talks money).
   const users = ((userRows ?? []) as ArrivalUser[]).filter(
      (u) =>
         /^0x[0-9a-f]{40}$/i.test(u.wallet_address ?? '') &&
         u.wallet_provider === 'openfort' &&
         u.user_role !== 'lender' &&
         u.market !== 'ID'
   );
   const watch = new Map(((watchRows ?? []) as WatchRow[]).map((w) => [w.user_id, w]));

   // 2. Balances (a wallet whose read fails is skipped this run, its baseline kept).
   const wallets = [...new Set(users.map((u) => u.wallet_address!.toLowerCase()))];
   const { balances, failed } = await readUsdcBalances(RPC_URL, wallets);

   // Borrowers auto-pay looks after (migration 20261202013000_auto_repay.sql): when their money covers what's
   // due, the auto-pay job pays it and tells them, so "tap Repay" here would be wrong.
   const autoPay = await autoPayUserIds(
      svc,
      users.map((u) => u.id)
   );
   const plans: Plan[] = [];
   const baselines: Array<{ user_id: string; wallet: string; balance: number; seen_at: string }> = [];
   let arrivals = 0;
   let sent = 0;
   const seenAt = new Date(now).toISOString();

   for (const u of users) {
      const wallet = u.wallet_address!.toLowerCase();
      const balance = balances[wallet];
      if (balance === undefined) continue;
      const prev = watch.get(u.id);
      const decision = decideArrival({
         previous: prev && prev.wallet === wallet ? { balance: Number(prev.balance), seenAt: prev.seen_at } : null,
         balance,
         now,
         lastFundedAt: lastFunded.get(u.id) ?? null
      });
      baselines.push({ user_id: u.id, wallet, balance, seen_at: seenAt });
      if (decision.kind === 'baseline') continue;
      arrivals++;

      // What Repay asks for now, and whether paying today is early for this loan's rule.
      const userLoans = owing.get(u.id) ?? [];
      const next = pickNextRepay(userLoans as never);
      const payNow = next?.amount ?? userLoans.reduce((s, l) => s + openLoanOwed(l as never), 0);
      const first = [...userLoans].sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)))[0];
      let bestDay: string | null = null;
      const lang = arrivalLang(u.preferred_locale);
      if (first?.funded_at && first.due_date && !first.repayment_schedule) {
         const timing = await loanTimingFor(svc, u.id, first.funded_at, now);
         const open = timing
            ? {
                 funded_at: first.funded_at,
                 due_date: first.due_date,
                 due_timezone: first.due_timezone,
                 due_moved_days: (first as { due_moved_days?: number | null }).due_moved_days ?? 0,
                 owed: payNow,
                 rule: timing.rule,
                 group: timing.group
              }
            : null;
         const from = open && isEarly(open, now) ? payFromAt(open) : null;
         bestDay = from ? fmtDate(from.toISOString(), first.due_timezone, lang) : null;
      }
      const facts: ArrivalFacts = { name: arrivalFirstName(u), amount: decision.amount, balance, payNow, bestDay };
      const base = { userId: u.id, who: whoLabel(u), amount: decision.amount, balance, payNow, bestDay };
      if (autoPay.has(u.id) && balance + 0.005 >= payNow) {
         plans.push({ ...base, note: 'skipped: auto-pay covers it' });
         continue;
      }

      if (mode === 'test' && !u.is_test) {
         plans.push({ ...base, note: 'skipped: test mode (not a test account)' });
         continue;
      }
      const recentlyTold = prev?.last_message_at && now - Date.parse(prev.last_message_at) < MESSAGE_GAP_MS;

      // Reach: Messenger inside 24h → Page template (logged id) → WhatsApp → Page template (id by name).
      let messengerContact: { id: string; contact: SendPulseContact } | null = null;
      if (u.messenger_verified_at && !recentlyTold) {
         if (dry) {
            const contact = u.messenger_psid ? await getMessengerContact(u.messenger_psid) : null;
            messengerContact = contact && u.messenger_psid ? { id: u.messenger_psid, contact } : null;
         } else messengerContact = await resolveContact(svc, u.id, u.messenger_psid);
      }
      const messengerOpen = Boolean(messengerContact && isInsideMessagingWindow(messengerContact.contact));
      const whatsappOk = Boolean(u.whatsapp_contact_id && u.notif_whatsapp !== false);
      const loggedPsid = !messengerOpen && messengerContact ? await metaPsid(svc, messengerContact.id) : null;
      const reachNote = recentlyTold
         ? 'not told (already told within the hour)'
         : messengerOpen
           ? 'Messenger (inside 24h)'
           : loggedPsid
             ? 'Messenger template (outside 24h)'
             : whatsappOk
               ? 'WhatsApp template'
               : u.messenger_verified_at && u.facebook_name?.trim()
                 ? 'Messenger template (Page id by Facebook name)'
                 : 'unreachable (no Messenger, no WhatsApp)';

      if (dry) {
         plans.push({ ...base, note: `${mode === 'on' ? 'would' : `would (${mode})`}: ${reachNote}` });
         continue;
      }

      // Claim: move the baseline from the exact reading we compared against. A second run (manual run next to
      // the cron, or a retry) finds it moved and says nothing.
      const { data: claimed } = await svc
         .from('wallet_arrival_watch')
         .update({ balance, seen_at: seenAt, ...(recentlyTold ? {} : { last_message_at: seenAt }) })
         .eq('user_id', u.id)
         .eq('seen_at', prev!.seen_at)
         .select('user_id');
      baselines.pop(); // this user's baseline is written by the claim
      if (!claimed?.length) {
         plans.push({ ...base, note: 'skipped: another run took it' });
         continue;
      }

      const details: string[] = [];
      let channel: 'messenger' | 'whatsapp' | null = null;
      if (!recentlyTold) {
         if (messengerOpen && messengerContact) {
            const r = await sendMessengerMessage(messengerContact.id, { text: arrivalMessengerText(facts, lang), card: REPAY_CARD });
            if (r.ok) channel = 'messenger';
            else details.push(`messenger: ${r.reason}`);
         }
         if (!channel && loggedPsid) {
            const r = await sendUtilityTemplate(svc, loggedPsid, { name: MONEY_ARRIVED_TEMPLATE, params: arrivalTemplateParams(facts) });
            if (r.ok) channel = 'messenger';
            else details.push(`messenger template: ${r.reason}`);
         }
         if (!channel && whatsappOk) {
            const r = await sendWhatsAppTemplateTo(
               { contactId: u.whatsapp_contact_id! },
               {
                  name: FOLLOW_UP_TEMPLATE.name,
                  language: FOLLOW_UP_TEMPLATE.language,
                  params: [cleanTemplateParam(facts.name), cleanTemplateParam(arrivalWhatsAppLine(facts, lang))]
               }
            );
            if (r.ok) channel = 'whatsapp';
            else details.push(`whatsapp: ${r.reason}`);
         }
         if (!channel && !loggedPsid && u.messenger_verified_at && u.facebook_name?.trim()) {
            const psid = await findPsidByName(svc, u.facebook_name);
            if (psid) {
               const r = await sendUtilityTemplate(svc, psid, { name: MONEY_ARRIVED_TEMPLATE, params: arrivalTemplateParams(facts) });
               if (r.ok) channel = 'messenger';
               else details.push(`messenger template (by name): ${r.reason}`);
            }
         }
      }
      const status = channel ? 'sent' : recentlyTold ? 'skipped' : details.length ? 'failed' : 'unreachable';
      if (channel) sent++;
      const told = channel ? (channel === 'whatsapp' ? 'WhatsApp' : 'Messenger') : `not told (${details.join(' · ') || reachNote})`;

      await svc.from('wallet_arrivals').insert({
         user_id: u.id,
         wallet,
         amount: decision.amount,
         balance,
         pay_now: payNow,
         best_day: bestDay,
         status,
         channel,
         detail: (details.join(' · ') || reachNote).slice(0, 500),
         sent_at: channel ? new Date().toISOString() : null
      });
      try {
         await sendTelegramMessage(
            await teamChat(svc),
            arrivalTeamLine({ who: whoLabel(u), amount: decision.amount, balance, payNow, bestDay, told }),
            { aboutUserIds: [u.id] }
         );
      } catch (err) {
         console.error('[wallet-arrival] team post failed', err instanceof Error ? err.message : err);
      }
      plans.push({ ...base, note: status === 'sent' ? `sent on ${told}` : `${status}: ${told}` });
   }

   // 3. Remember today's balances (last_message_at is kept: upsert only names these columns).
   if (!dry && baselines.length) {
      const { error } = await svc.from('wallet_arrival_watch').upsert(baselines, { onConflict: 'user_id' });
      if (error) console.error('[wallet-arrival] baseline save failed', error.message);
   }

   return { ok: true, dry, mode, watched: users.length, readFailed: failed.length, arrivals, sent, plans };
};
