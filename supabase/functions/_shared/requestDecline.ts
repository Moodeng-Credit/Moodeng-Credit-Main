import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { betWords, hiddenWords, smallBetNote } from './betSize.ts';
import { postDiscord } from './discord.ts';
import { sendEmail } from './email.ts';
import { sendPushToUser } from './pushDelivery.ts';
import { sendMessengerMessage } from './sendpulse.ts';
import { sendTelegramMessage } from './telegram.ts';

// Decline THIS loan request (migration 20261221100000_request_decline). The database parks a new request with
// on_hold_reason 'not_sent' and writes why in public.request_declines; loan-request-telegram-notification calls
// runRequestDecline, which tells the borrower and the team and removes the request. The account is never touched.
//
// Borrower words follow the kind closed words (closedWords.ts, George 2026-12-16): thank first, never "rejected /
// declined / failed", never say gambling. "Paid in cash and the pay is not in your history" can be fixed, so it says what
// would change it. Words for this new case are NOT approved by George yet (PR description says so).

export type DeclineReason = 'gambling' | 'cash_not_landed' | 'small_betting';
export type DeclineRow = {
   id: string;
   user_id: string;
   loan_id: string | null;
   tracking_id: string | null;
   amount: number | string | null;
   reasons: string[];
   facts: { bet_names?: string[]; gambling_papers?: number; gambling_prescreens?: number; payday?: string; bet_php?: number; bet_open?: number; bet_limit?: number; bet_hidden?: Array<{ d: string; php: number }> } | null;
   /** hold: a little betting (betSize.ts). The request waits for a person; the borrower is told nothing about why. */
   mode: 'observe' | 'on' | 'hold';
   created_at: string;
   told_at: string | null;
};

const APP_URL = 'https://moodeng.app/dashboard';
const ADMIN_URL = 'https://moodeng.app/admin/requests';
const money = (n: unknown) => `$${Number(n ?? 0).toFixed(2).replace(/\.00$/, '')}`;
const has = (row: Pick<DeclineRow, 'reasons'>, r: DeclineReason) => (row.reasons ?? []).includes(r);

/** What the borrower is told. Gambling wins: then nothing is said about why. Pure. */
export const borrowerText = (row: Pick<DeclineRow, 'reasons' | 'amount'>): { title: string; body: string } => {
   const amount = money(row.amount);
   if (has(row, 'gambling') || !has(row, 'cash_not_landed')) {
      return {
         title: 'About your loan request',
         body: `Thank you for your ${amount} request. We can't offer you this loan, and we know that's not the news you wanted.\n\nYou don't need to send anything more for it.`
      };
   }
   return {
      title: 'About your loan request',
      body:
         `Thank you for your ${amount} request. We can't fund it: we lend only when we can see your pay arrive in your GCash or bank.\n\n` +
         'When your pay goes into your GCash or bank, send that history and ask again.'
   };
};

/** One line per reason, for the team. Pure. */
export const reasonLines = (row: Pick<DeclineRow, 'reasons' | 'facts'>): string[] => {
   const f = row.facts ?? {};
   const out: string[] = [];
   if (f.bet_hidden?.length) {
      out.push(`🚨 May be hiding betting: ${hiddenWords(f.bet_hidden)} is in an older history of theirs and not in the new one`);
   } else if (has(row, 'gambling') || has(row, 'small_betting')) {
      const where = [
         f.bet_php != null || f.bet_open ? betWords({ php: Number(f.bet_php) || 0, open: Number(f.bet_open) || 0 }) : null,
         f.bet_limit != null ? `they signed for no more than ₱${Math.round(Number(f.bet_limit)).toLocaleString('en-US')} a month` : null,
         f.bet_names?.length ? f.bet_names.join(', ') : null,
         f.gambling_papers ? `${f.gambling_papers} paper${f.gambling_papers === 1 ? '' : 's'} flagged` : null,
         f.gambling_prescreens ? 'pre-screening' : null
      ].filter(Boolean);
      out.push(`🎰 ${has(row, 'gambling') ? 'Gambling' : 'Betting'} in their history${where.length ? ` (${where.join(' · ')})` : ''}`);
   }
   if (has(row, 'cash_not_landed')) out.push(`💵 Said "paid in cash" and their pay is not in their history${f.payday ? ` (payday ${f.payday})` : ''}`);
   return out;
};

/** The team's message. `sent` = channels that took the borrower's message; `quiet` = told before in the last day. Pure. */
export const teamText = (row: DeclineRow, who: string, sent: string[], quiet = false) =>
   [
      `🚫 ${who}'s ${money(row.amount)} request${row.tracking_id ? ` ${row.tracking_id}` : ''} was not sent to lenders and was removed.`,
      ...reasonLines(row),
      'Only this request: their account is unchanged and they can ask again.',
      quiet ? 'They were told about an earlier one today, so no new message went to them.' : sent.length ? `Told them on: ${sent.join(', ')}.` : '⚠️ Nobody reached: no channel took the message.',
      'To let one through: scorecard → "Let them send without papers", then they ask again.'
   ].join('\n');

/** The line under the team card while the switch is on observe (nothing happens to the request). Pure. */
export const observeLine = (row: Pick<DeclineRow, 'reasons' | 'facts'>) => `👀 Would be declined (switch on observe): ${reasonLines(row).join(' · ')}`;

const BIG_BET_NOTE = 'Nobody is turned down before we asked who it was for: you decide. OK only if their own pay covers the loan and the betting is small next to that pay.';

/** Above the team's request card when a little betting keeps the request off the board (on_hold_reason 'team_check'). Pure. */
export const teamCheckNote = (row: Pick<DeclineRow, 'reasons' | 'facts'> | null): string =>
   `⏸ WAITING FOR YOU, not shown to lenders.\n${row ? `${reasonLines(row).join('\n')}\n${row.facts?.bet_hidden?.length ? 'Compare the two histories. Hidden for real: close the account for good on their page.' : has(row, 'gambling') ? BIG_BET_NOTE : smallBetNote()}` : 'A person has to look first.'}\n` +
   'Open it on the dashboard to see every day and paper. Approve puts it on the board, or remove it. The borrower only sees that we are checking.\n\n';

/** The team's button to that request on the dashboard. Pure. */
export const requestButton = (userId: string) => ({ text: '👀 Open on the dashboard', url: `${ADMIN_URL}?user=${userId}` });

type Borrower = {
   id: string;
   username: string | null;
   display_name: string | null;
   email: string | null;
   chat_id: string | number | null;
   messenger_psid: string | null;
   notif_account_activity: boolean | null;
};

/** The ways out, replaceable in tests. */
export const senders = { push: sendPushToUser, messenger: sendMessengerMessage, email: sendEmail, telegram: sendTelegramMessage, discord: postDiscord };
export type Senders = typeof senders;

const personOf = (u: Pick<Borrower, 'username' | 'display_name'> | null, id: string) =>
   u?.display_name?.trim() || (u?.username ? `@${u.username}` : id.slice(0, 8));

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const emailHtml = (title: string, body: string) =>
   `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#100733;font-size:15px;line-height:1.55;">` +
   `<p style="margin:0 0 16px;font-weight:700;font-size:18px;">${escapeHtml(title)}</p>` +
   `<p style="margin:0 0 20px;">${escapeHtml(body).replace(/\n/g, '<br>')}</p>` +
   `<p style="margin:0;">The Moodeng Credit team</p></div>`;

const tellBorrower = async (supabase: SupabaseClient, row: DeclineRow, user: Borrower | null, out: Senders) => {
   const msg = borrowerText(row);
   const sent: string[] = [];
   const attempt = async (name: string, run: () => Promise<boolean>) => {
      try {
         if (await run()) sent.push(name);
      } catch (err) {
         console.error(`request decline ${name} failed`, err instanceof Error ? err.message : err);
      }
   };
   await attempt('push', async () => {
      const r = await out.push(supabase, row.user_id, () => ({ type: 'request_expired', title: msg.title, body: msg.body, url: APP_URL, tag: `decline-${row.id}` }), {
         urgency: 'normal'
      });
      return r.sent > 0;
   });
   await attempt('Messenger', async () => (await out.messenger(user?.messenger_psid, { text: `${msg.title}\n\n${msg.body}`, answers: true })).ok);
   const email = user?.email?.trim();
   if (email) {
      await attempt('email', async () => {
         await out.email(email, msg.title, `${msg.body}\n\nThe Moodeng Credit team`, emailHtml(msg.title, msg.body));
         return true;
      });
   }
   if (user?.chat_id && user.notif_account_activity !== false) {
      await attempt('Telegram', async () => {
         await out.telegram(user.chat_id as string | number, `${msg.title}\n\n${msg.body}`);
         return true;
      });
   }
   return sent;
};

const tellTeam = async (supabase: SupabaseClient, text: string, out: Senders) => {
   const { data } = await supabase.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle();
   if (data?.value) {
      await out
         .telegram(data.value, text.slice(0, 3900), { inlineKeyboard: [[{ text: '👀 Requests', url: ADMIN_URL }]] })
         .catch((err: unknown) => console.error('request decline team ping failed', err));
   }
   await out
      .discord({ embeds: [{ title: text.split('\n')[0].slice(0, 250), description: `${text.split('\n').slice(1).join('\n').slice(0, 3800)}\n${ADMIN_URL}`, color: 0xb91c1c }] }, { prefer: ['DISCORD_KYC_WEBHOOK_URL'] })
      .catch(() => undefined);
};

/** The newest decision for this request, or null. */
export const loadDecline = async (supabase: SupabaseClient, loanId: string): Promise<DeclineRow | null> => {
   const { data, error } = await supabase
      .from('request_declines')
      .select('id, user_id, loan_id, tracking_id, amount, reasons, facts, mode, created_at, told_at')
      .eq('loan_id', loanId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
   if (error) {
      // An older database has no table: nothing to do.
      console.error('request decline lookup failed', error.message);
      return null;
   }
   return (data as DeclineRow | null) ?? null;
};

/**
 * A request parked as 'not_sent': tell the borrower (at most once a day), tell the team, remove the request. Done once:
 * a row already told is left alone. dry = returns the words, sends and changes nothing.
 */
export const runRequestDecline = async (
   supabase: SupabaseClient,
   loanId: string,
   opts: { dry?: boolean } = {},
   out: Senders = senders
): Promise<{ ok: boolean; done?: boolean; reason?: string; borrower?: { title: string; body: string }; team?: string; sent?: string[] }> => {
   const row = await loadDecline(supabase, loanId);
   if (!row || row.mode !== 'on') return { ok: true, done: false, reason: 'no decision' };
   if (row.told_at) return { ok: true, done: false, reason: 'already told' };
   const { data: user } = await supabase
      .from('users')
      .select('id, username, display_name, email, chat_id, messenger_psid, notif_account_activity')
      .eq('id', row.user_id)
      .maybeSingle();
   const who = personOf(user as Borrower | null, row.user_id);
   if (opts.dry) return { ok: true, done: false, borrower: borrowerText(row), team: teamText(row, who, ['(dry run)']) };

   // Claim it first, so two calls never tell twice.
   const { data: claimed, error: claimError } = await supabase
      .from('request_declines')
      .update({ told_at: new Date().toISOString() })
      .eq('id', row.id)
      .is('told_at', null)
      .select('id');
   if (claimError) return { ok: false, reason: claimError.message };
   if (!claimed?.length) return { ok: true, done: false, reason: 'already told' };

   // Asked again the same day after being told: no second message to them.
   const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
   const { data: earlier } = await supabase
      .from('request_declines')
      .select('id')
      .eq('user_id', row.user_id)
      .eq('mode', 'on')
      .neq('id', row.id)
      .gte('told_at', since)
      .contains('told', ['borrower'])
      .limit(1);
   const quiet = Boolean(earlier?.length);
   const sent = quiet ? [] : await tellBorrower(supabase, row, user as Borrower | null, out);

   const { error: delError } = await supabase
      .from('loans')
      .delete()
      .eq('id', loanId)
      .eq('loan_status', 'Requested')
      .is('lender_user_id', null)
      .eq('on_hold_reason', 'not_sent');
   if (delError) console.error('request decline: remove failed', delError.message);
   await supabase
      .from('request_declines')
      .update({ told: [...(sent.length ? ['borrower'] : []), ...sent], removed_at: delError ? null : new Date().toISOString() })
      .eq('id', row.id);

   const team = teamText(row, who, sent, quiet) + (delError ? `\n⚠️ The request could not be removed: ${delError.message}` : '');
   await tellTeam(supabase, team, out);
   console.log(`[requestDecline] ${row.tracking_id ?? loanId} ${row.reasons.join('+')} → ${sent.join(', ') || (quiet ? 'quiet' : 'nobody reached')}`);
   return { ok: true, done: true, sent, team };
};
