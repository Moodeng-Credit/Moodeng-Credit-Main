import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { BETTING_RULE, PROMISE_ITEM } from './proofRequests.ts';
import { sendAsking } from './postedCard.ts';
import { BUTTON, emailHtml, senders, type Senders } from './proofSend.ts';

// The mail look and the ways out live in proofSend.ts, a small file with nothing of the paper checks behind it,
// so a function that only sends a message does not have to carry them. They are passed on here for old imports.
export { emailHtml, senders };
export type { Senders };

// Proof guard (see the proof_guard migration): the team asked a borrower for info with a proof link and nothing
// came in. public.proof_guard_sweep() decides what is due and removes the request when its time is up; this file
// only tells people, the borrower AND the team, every time.
//   remind          "we still need your info", with what is missing and by when
//   last_call       the last reminder before the request is removed
//   remove          the request was removed; the link still works, send it and ask again
//   remind_funded   they were funded anyway: one reminder to still send it
//   elsewhere       something came in, on any way in, or our system asked for one more paper by itself (`ours`): only the team
//                   is told, once a day, with what our system finds of the papers (`team_view`). The borrower hears nothing and nothing is removed until a person says no.
// Rides on kyc-cross-check: {"proof_guard": true} (every 15 min), {"proof_guard": true, "dry": true} (shows what it
// would do, sends and changes nothing), {"proof_fund_anyway": id} (the team's post when someone funds without it).

const ADMIN_URL = 'https://moodeng.app/admin/proof-requests';

/** 'elsewhere' (something came in, or our system asked for more by itself) and 'review_due' (sent, not reviewed) are for the team only. */
export type GuardAction = 'remind' | 'last_call' | 'remove' | 'remind_funded' | 'elsewhere' | 'review_due';
export type GuardItem = {
   action: GuardAction;
   proof_id: string;
   user_id: string;
   loan_id: string;
   token: string;
   items: Array<{ label?: string | null }> | null;
   asked_by: string | null;
   asked_at: string;
   opened_at: string | null;
   remove_at: string | null;
   amount: number | string | null;
   tracking_id: string | null;
   /** 'elsewhere': what our system finds of the papers we asked for (20261216170000; an older database sends none). Its
    *  view only: one upload can hold several papers, so it is never told as a fact, and never to the borrower. */
   team_view?: { missing?: Array<string | null> | null; in?: Array<string | null> | null; unsure?: Array<string | null> | null } | null;
   /** 'elsewhere' without anything new from them: our system asked for one more paper by itself. */
   ours?: boolean | null;
};

const money = (n: unknown) => `$${Number(n ?? 0).toFixed(2).replace(/\.00$/, '')}`;
/** "Tue, Dec 15, 2:00 PM" in that zone. Takes the weekday from the clock, never typed by hand. */
export const clock = (iso: string, timeZone: string) =>
   new Date(iso).toLocaleString('en-US', { timeZone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const words = (list: Array<string | null> | null | undefined) => (Array.isArray(list) ? list : []).map((l) => l?.trim()).filter(Boolean) as string[];
const labelsOf = (item: GuardItem) => (item.items ?? []).map((i) => i.label?.trim()).filter(Boolean) as string[];

/** What the borrower is told. Pure. */
export const borrowerText = (item: GuardItem): { title: string; body: string } | null => {
   const list = labelsOf(item)
      .map((l) => `• ${l}`)
      .join('\n');
   const by = item.remove_at ? `${clock(item.remove_at, 'Asia/Manila')} (Philippine time)` : null;
   switch (item.action) {
      case 'elsewhere':
      case 'review_due':
         return null;
      case 'remind':
         return {
            title: 'We still need your info ⏳',
            body: `Your ${money(item.amount)} loan request is waiting for this:\n${list}\n\nPlease send it by ${by}. If we don't get it, your request will be removed. It takes about 2 minutes.`
         };
      case 'last_call':
         return {
            title: 'Last reminder: send your info today ⏳',
            body: `We still don't have this:\n${list}\n\nYour ${money(item.amount)} loan request will be removed on ${by} if we don't get it. Can't send one of them? Tap below and tell us why.`
         };
      case 'remove':
         return {
            title: 'Your loan request was removed',
            body: `We didn't get the info we asked for, so we removed your ${money(item.amount)} request:\n${list}\n\nYou can still send it with the button below, then make a new request.`
         };
      case 'remind_funded':
         return {
            title: 'One thing left to send 📎',
            body: `Your ${money(item.amount)} loan is funded, but we still need this from you:\n${list}\n\nPlease send it today. It takes about 2 minutes.`
         };
   }
};

/** What the team is told: who, what is missing, whether they even opened it, and what happens next. Bangkok time. Pure. */
export const teamText = (item: GuardItem, who: string, sent: string[], now = Date.now()) => {
   const hours = Math.max(1, Math.round((now - new Date(item.asked_at).getTime()) / 3600000));
   const asked = `Asked${item.asked_by ? ` by ${item.asked_by}` : ''} ${hours}h ago · ${item.opened_at ? 'they opened it' : 'NOT opened yet'}`;
   const owed = money(item.amount);
   const head = {
      remind: `⏳ ${who} has NOT sent their info. Their ${owed} request is off the board until it comes.`,
      last_call: `⏳ LAST REMINDER: ${who} still has not sent their info (${owed} request).`,
      remove: `🗑 Removed ${who}'s ${owed} request: they never sent their info.`,
      remind_funded: `📎 ${who} was funded (${owed}) but still has NOT sent their info.`,
      elsewhere: item.ours
         ? `📎 Our system asked ${who} for one more paper by itself. Nothing new came in since.`
         : `📥 ${who} sent something. Please check if it's what we asked for.`,
      review_due: `👀 ${who} sent the info we asked for. Nobody has reviewed it yet.`
   }[item.action];
   const removedBy = item.remove_at ? `Removed on its own on ${clock(item.remove_at, 'Asia/Bangkok')} (Bangkok) if nothing comes.` : '';
   const next = {
      remind: removedBy,
      last_call: removedBy,
      remove: 'Their link still works: they can send it and ask again.',
      remind_funded: '',
      // Never an invitation to a blind OK: what to look for comes before the button.
      elsewhere: item.ours
         ? `Their ${owed} request stays off the board. No reminder goes out and nothing is removed until someone decides: ✅ We have what we need, or ↩️ Ask again (that starts the usual reminders).`
         : `Their ${owed} request stays off the board. No reminder goes out and nothing is removed until someone has looked. Open what they sent and look for each thing above first. All there: ✅ We have what we need. Something missing: ↩️ Ask again.`,
      review_due: `Their ${owed} request stays off the board until you tap ✅ Looks good or ↩️ Ask again.`
   }[item.action];
   // "Sent" is all we know: Facebook can still drop a Messenger message without telling us.
   const told = item.action === 'elsewhere' || item.action === 'review_due' ? '' : sent.length ? `Borrower messaged on: ${sent.join(', ')}` : '⚠️ Could NOT reach the borrower on any channel. Message them by hand.';
   const missing = words(item.team_view?.missing);
   const have = words(item.team_view?.in);
   const unsure = words(item.team_view?.unsure);
   const seen = [
      missing.length ? `Our system can't find: ${missing.join(' · ')}.${item.ours ? '' : ' One upload can hold several papers, so please check.'}` : '',
      have.length ? `In, or waiting for you to check: ${have.join(' · ')}` : '',
      unsure.length ? `Our system can't tell if this came, please look: ${unsure.join(' · ')}` : ''
   ].filter(Boolean);
   const labels = labelsOf(item).join(' · ');
   const wants = item.action === 'elsewhere' && seen.length ? seen : [`${item.action === 'elsewhere' || item.action === 'review_due' ? 'We asked for' : 'Missing'}: ${labels}`];
   return [head, ...wants, asked, told, next].filter(Boolean).join('\n');
};


type Borrower = {
   id: string;
   username: string | null;
   display_name: string | null;
   email: string | null;
   chat_id: string | number | null;
   messenger_psid: string | null;
   notif_account_activity: boolean | null;
};


const personOf = (u: Pick<Borrower, 'username' | 'display_name'> | null, id: string) =>
   u?.display_name?.trim() || (u?.username ? `@${u.username}` : id.slice(0, 8));

/** Tell the borrower on every channel they have. Returns only the channels that took the message. */
const tellBorrower = async (supabase: SupabaseClient, item: GuardItem, user: Borrower | null, out: Senders) => {
   const msg = borrowerText(item);
   if (!msg) return [];
   const url = `https://moodeng.app/proof/${item.token}`;
   const sent: string[] = [];
   const attempt = async (name: string, run: () => Promise<boolean>) => {
      try {
         if (await run()) sent.push(name);
      } catch (err) {
         console.error(`proof guard ${name} failed`, err instanceof Error ? err.message : err);
      }
   };
   await attempt('push', async () => {
      const r = await out.push(supabase, item.user_id, () => ({ type: 'proof_request', title: msg.title, body: msg.body, url, tag: `proof-${item.proof_id}` }), {
         urgency: 'high'
      });
      return r.sent > 0;
   });
   await attempt('Messenger', async () => {
      const r = await out.messenger(user?.messenger_psid, { text: `${msg.title}\n\n${msg.body}`, card: { title: msg.title, button: { title: BUTTON, url } }, label: `proof_guard_${item.action}` });
      return r.ok;
   });
   const email = user?.email?.trim();
   if (email) {
      await attempt('email', async () => {
         await out.email(email, msg.title, `${msg.body}\n\n${BUTTON}: ${url}\n\nThe Moodeng Credit team`, emailHtml(msg.title, msg.body, url));
         return true;
      });
   }
   if (user?.chat_id && user.notif_account_activity !== false) {
      await attempt('Telegram', async () => {
         await out.telegram(user.chat_id as string | number, `${msg.title}\n\n${msg.body}`, { inlineKeyboard: [[{ text: BUTTON, url }]] });
         return true;
      });
   }
   return sent;
};

/** `about` = it asks for someone to decide this link: kept, and closed when that is done (closePosts.ts). */
const tellTeam = async (supabase: SupabaseClient, text: string, out: Senders, about?: { link: string; user: string; name: string }) => {
   const { data } = await supabase.from('telegram_bot_settings').select('value').eq('key', 'kyc_alert_chat_id').maybeSingle();
   if (data?.value) {
      const options = { inlineKeyboard: [[{ text: '👀 Proof requests', url: ADMIN_URL }]] };
      const words = text.slice(0, 3900);
      await (about
         ? sendAsking(supabase, { kind: 'proof_link', ref: about.link, user: about.user, name: about.name }, data.value, words, options, out.telegram)
         : out.telegram(data.value, words, options)
      ).catch((err: unknown) => console.error('proof guard team ping failed', err));
   }
   await out
      .discord({ embeds: [{ title: text.split('\n')[0].slice(0, 250), description: `${text.split('\n').slice(1).join('\n').slice(0, 3800)}\n${ADMIN_URL}`, color: 0xd97706 }] }, { prefer: ['DISCORD_KYC_WEBHOOK_URL'] })
      .catch(() => undefined);
};

export const runProofGuard = async (supabase: SupabaseClient, opts: { dry?: boolean } = {}, out: Senders = senders) => {
   const dry = opts.dry === true;
   const { data, error } = await supabase.rpc('proof_guard_sweep', { p_dry: dry });
   if (error) {
      console.error('proof guard sweep failed', error.message);
      return { ok: false, error: error.message };
   }
   const res = (data ?? {}) as { on?: boolean; items?: GuardItem[]; too_many?: number | null };
   const items = res.items ?? [];
   if (dry) {
      return { ok: true, dry: true, too_many: res.too_many ?? null, would: items.map((i) => ({ action: i.action, user: i.user_id, loan: i.tracking_id, remove_at: i.remove_at, text: borrowerText(i) })) };
   }
   const done: Array<{ action: GuardAction; proof_id: string; sent: string[] }> = [];
   for (const item of items) {
      const { data: user } = await supabase
         .from('users')
         .select('id, username, display_name, email, chat_id, messenger_psid, notif_account_activity')
         .eq('id', item.user_id)
         .maybeSingle();
      const sent = await tellBorrower(supabase, item, user as Borrower | null, out);
      // The request is only ever removed after a last reminder that went out somewhere.
      if (item.action === 'last_call' && sent.length) {
         const { error: okError } = await supabase.from('proof_requests').update({ last_call_ok: true }).eq('id', item.proof_id);
         if (okError) console.error('proof guard: last_call_ok not saved', okError.message);
      }
      const name = personOf(user as Borrower | null, item.user_id);
      await tellTeam(supabase, teamText(item, name, sent), out, item.action === 'review_due' ? { link: item.proof_id, user: item.user_id, name } : undefined);
      console.log(`[proofGuard] ${item.action} ${item.tracking_id ?? item.loan_id} → ${sent.join(', ') || 'nobody reached'}`);
      done.push({ action: item.action, proof_id: item.proof_id, sent });
   }
   if (res.too_many) {
      await tellTeam(supabase, `🚨 ${res.too_many} loan requests were due to be removed at once for missing info. That is not normal, so NONE were removed. Please check Proof requests.`, out);
   }
   return { ok: true, on: res.on === true, done };
};

/** The team tapped "Looks good": the parked request is back on the board. */
export const postBackOnBoard = async (supabase: SupabaseClient, id: string, out: Senders = senders) => {
   const { data: row } = await supabase.from('proof_requests').select('id, user_id, reviewed_by, review_note, items').eq('id', id).maybeSingle();
   if (!row) return { ok: false, error: 'not found' };
   const [{ data: user }, { data: loan }, { data: next }] = await Promise.all([
      supabase.from('users').select('username, display_name').eq('id', row.user_id).maybeSingle(),
      supabase.from('loans').select('id, on_hold_since').eq('borrower_user_id', row.user_id).eq('loan_status', 'Requested').is('funded_at', null).order('created_at', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('proof_requests').select('items').eq('user_id', row.user_id).eq('status', 'open').eq('created_by', BETTING_RULE).order('created_at', { ascending: false }).limit(1).maybeSingle()
   ]);
   const byItself = row.reviewed_by === 'Papers last check';
   const bet = ((next?.items ?? []) as Array<{ id?: string; bet?: { php?: number | null } }>).find((i) => i.id === 'bet_explain');
   const signed = ((row.items ?? []) as Array<{ id?: string }>).some((i) => i.id === PROMISE_ITEM);
   const toSign = ((next?.items ?? []) as Array<{ id?: string }>).some((i) => i.id === PROMISE_ITEM);
   const what = signed
      ? `✍️ ${personOf(user, row.user_id)} signed the promise that they don't gamble.`
      : byItself
        ? `✅ Last check: ${personOf(user, row.user_id)}'s papers are all in and read, and nothing is open.`
        : `✅ ${personOf(user, row.user_id)}'s info is OK${row.reviewed_by ? ` (${row.reviewed_by})` : ''}.`;
   // Held for a proof of income Claude has not read, or that is not enough: said, so nobody looks for a mistake.
   const { data: read } = loan?.on_hold_since
      ? await supabase.rpc('request_read_message', { p_loan: loan.id, p_kind: 'state' }).then(
           (r) => r,
           () => ({ data: null })
        )
      : { data: null };
   const readState = (read as { state?: string } | null)?.state;
   // It can be held again in the same moment: the promise comes after the proof, and a person looks at a little betting.
   const now = !loan?.on_hold_since
      ? 'Their loan request is back on the board.'
      : toSign
        ? 'Their loan request waits until they sign the promise that they don’t gamble. We sent it to them.'
        : byItself && bet
          ? `The app now asks them about ₱${Number(bet.bet?.php ?? 0).toLocaleString('en-US')} of betting. Their request waits for that answer.`
          : readState === 'unread'
            ? 'Their loan request still waits until Claude has read their proof of income. It goes up by itself when it is good.'
            : readState === 'needs' || readState === 'question'
              ? 'Their loan request still waits for a clearer proof of income: the app asks them.'
              : 'Their loan request still waits: see Admin → Requests.';
   const known = byItself && row.review_note ? `\nGood to know: ${row.review_note}` : '';
   await tellTeam(supabase, `${what} ${now}${known}`, out);
   return { ok: true };
};

/** Someone funds without the info: the team sees who, and why. */
export const postFundAnyway = async (supabase: SupabaseClient, id: string, out: Senders = senders) => {
   const { data: row } = await supabase
      .from('proof_requests')
      .select('id, user_id, items, status, funded_anyway_by, funded_anyway_reason')
      .eq('id', id)
      .maybeSingle();
   if (!row?.funded_anyway_reason) return { ok: false, error: 'not found' };
   const { data: user } = await supabase.from('users').select('username, display_name').eq('id', row.user_id).maybeSingle();
   const labels = ((row.items ?? []) as Array<{ label?: string }>).map((i) => i.label).filter(Boolean);
   await tellTeam(
      supabase,
      `⚠️ ${row.funded_anyway_by ?? 'An admin'} chose to fund ${personOf(user, row.user_id)} WITHOUT the info we asked for. This loan only: their next request is checked like anyone's.\nMissing: ${labels.join(' · ')}\nWhy: “${row.funded_anyway_reason}”`,
      out
   );
   return { ok: true };
};

/** Papers they sent wait for a person (20261215250000_papers_gaps): the request is off the board until someone looks. */
export const postPapersWaiting = async (supabase: SupabaseClient, id: string, out: Senders = senders) => {
   const { data: row } = await supabase.from('proof_requests').select('id, user_id, items, status').eq('id', id).maybeSingle();
   if (!row || row.status !== 'submitted') return { ok: false, error: 'not waiting' };
   // "later": a row the papers rule only keeps until it may ask (a file not read yet, the team in the chat, night). Nobody's work.
   // "enough": asked for 3 times already and still not here. The app stops asking: a person decides (20261230064000).
   // "claude": in Claude's waiting line, read at the next batch. A tap on "Looks good" would let an unread paper through
   // (20261231235500, app_private.papers_for_person: the database calls again when a person has to look).
   const items = ((row.items ?? []) as Array<{ id?: string; label?: string; later?: string; enough?: boolean; claude?: boolean }>).filter((i) => !i.later && !i.claude);
   if (!items.length) return { ok: false, error: 'nothing to look at yet' };
   const names = (list: typeof items) =>
      list
         .map((i) => i.label?.trim())
         .filter(Boolean)
         .join(' · ');
   const sent = items.filter((i) => !i.enough);
   const enough = items.filter((i) => i.enough);
   const [{ data: user }, { data: cash }] = await Promise.all([
      supabase.from('users').select('username, display_name').eq('id', row.user_id).maybeSingle(),
      supabase.from('paid_in_cash_says').select('said_at').eq('user_id', row.user_id).maybeSingle()
   ]);
   const saidCash = !!cash && items.some((i) => i.id === 'papers_pay_lands');
   await tellTeam(
      supabase,
      [
         `👀 ${personOf(user, row.user_id)}'s papers need a look. No loan request of theirs goes on the board before that.`,
         ...(sent.length ? [`Papers: ${names(sent)}`] : []),
         ...(enough.length
            ? [
                 `Asked for 3 times and still not here: ${names(enough)}. The app does not ask again. "Looks good" lets the request go on without it.`
              ]
            : []),
         ...(saidCash ? ['They say they are paid in cash.'] : []),
         'Tap ✅ Looks good, or ↩️ Ask again.'
      ].join('\n'),
      out,
      { link: row.id, user: row.user_id, name: personOf(user, row.user_id) }
   );
   return { ok: true };
};
