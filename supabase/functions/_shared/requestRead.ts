import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { emailHtml, type Senders, senders } from './proofSend.ts';

// A loan request that was sent before we had read its papers (George, 2026-12-31; migration 20261231235500). The database
// holds it and decides; this file only tells the borrower, twice at most in a normal case:
//   {"request_up": loan}      the paper was read and is good: the request is on the board now
//   {"request_needs": loan}   it was read and is not enough for this amount: the one thing to send
// The database calls it once for each (public.request_read_message gives "up" away one time only, and "needs" is counted
// per paper). Never why in words about betting or fakes: those have their own steps, and never come here.

export type RequestRead = { user_id: string; amount: number | string; state?: string; missing?: string | null; months?: number | null };
type Told = { title: string; body: string; button: string; url: string };

const money = (n: number | string) => `$${Number(n).toFixed(2).replace(/\.00$/, '')}`;
const day = (ms: number) => new Date(ms).toLocaleDateString('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric' });
/** "Dec 2, 2026 to Dec 31, 2026": always the exact days, never "the last 30 days". Pure. */
export const daysToSend = (months: number | null | undefined, now: number): string => {
   const days = 30 * Math.max(1, Math.round(months ?? 1));
   return `${day(now - (days - 1) * 86_400_000)} to ${day(now)}`;
};

const WHY: Record<string, string> = {
   weak: 'We read the paper you sent. It does not show your income clearly enough.',
   months: 'We read the paper you sent. It shows too few days for this amount.',
   fresh: 'The paper we have is too old for this loan.',
   unread: 'We could not read the paper you sent. Sorry, that was on our side.'
};

/** What they are told. Pure. */
export const requestReadText = (kind: 'up' | 'needs', r: RequestRead, now = Date.now()): Told =>
   kind === 'up'
      ? {
           title: 'Your request is on the board ✅',
           body: `We read your papers. Moo-lenders can see your ${money(r.amount)} request now. We will tell you if one funds it. Nothing to do now.`,
           button: 'See my request',
           url: 'https://moodeng.app/request-board'
        }
      : {
           title: 'One more thing for your request',
           body: `${WHY[r.missing ?? ''] ?? 'We still need your proof of income.'}\n\nPlease send your GCash, Maya or bank history from ${daysToSend(r.months, now)}, every page. Payslips for the same days are fine too.\n\nYour ${money(r.amount)} request is saved and waits for it.`,
           button: 'Send it now',
           url: 'https://moodeng.app/documents?again=1'
        };

type Person = { email: string | null; chat_id: string | number | null; messenger_psid: string | null; notif_account_activity: boolean | null };

/** Tells them on every way we have. Returns only the ways that took it. Nothing to say (any more) = nothing sent. */
export const tellRequestRead = async (svc: SupabaseClient, loanId: string, kind: 'up' | 'needs', out: Senders = senders) => {
   const { data, error } = await svc.rpc('request_read_message', { p_loan: loanId, p_kind: kind });
   if (error) return { ok: false, error: error.message };
   const r = data as RequestRead | null;
   if (!r?.user_id) return { ok: true, sent: [] as string[], skipped: 'nothing to say' };
   const msg = requestReadText(kind, r);
   const { data: user } = await svc.from('users').select('email, chat_id, messenger_psid, notif_account_activity').eq('id', r.user_id).maybeSingle();
   const u = user as Person | null;
   const sent: string[] = [];
   const attempt = async (name: string, run: () => Promise<boolean>) => {
      try {
         if (await run()) sent.push(name);
      } catch (err) {
         console.error(`request read ${name} failed`, err instanceof Error ? err.message : err);
      }
   };
   await attempt('push', async () => {
      const p = await out.push(svc, r.user_id, () => ({ type: 'income_doc_decision', title: msg.title, body: msg.body, url: msg.url, tag: 'request-read' }), { urgency: 'high' });
      return p.sent > 0;
   });
   await attempt('Messenger', async () => {
      const m = await out.messenger(u?.messenger_psid, { text: `${msg.title}\n\n${msg.body}`, card: { title: kind === 'up' ? 'Your request 👇' : 'When you have it, tap below 👇', button: { title: msg.button, url: msg.url } }, label: `request_read_${kind}` });
      return m.ok;
   });
   const email = u?.email?.trim();
   if (email) {
      await attempt('email', async () => {
         await out.email(email, msg.title, `${msg.body}\n\n${msg.button}: ${msg.url}\n\nThe Moodeng Credit team`, emailHtml(msg.title, msg.body, msg.url, msg.button));
         return true;
      });
   }
   if (u?.chat_id && u.notif_account_activity !== false) {
      await attempt('Telegram', async () => {
         await out.telegram(u.chat_id as string | number, `${msg.title}\n\n${msg.body}`, { inlineKeyboard: [[{ text: msg.button, url: msg.url }]] });
         return true;
      });
   }
   console.log(`[requestRead] ${kind} ${loanId} → ${sent.join(', ') || 'nobody reached'}`);
   return { ok: true, sent };
};
