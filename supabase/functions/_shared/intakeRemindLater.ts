// "Remind me later" on the income questions' "Not yet" screen (migration 20261130140000_intake_remind_later.sql).
// The tap stores pre_screenings.intake_remind_at = tap + 30 days. This file is the sender: it rides on
// loan-access action=start_nudge (pg_cron, hourly; the "finish your pre-screening" job), so there is no new
// cron job and no new edge function.
//
// One reminder per row, ever: the row is claimed (intake_reminded_at) before anything is sent.
// Messenger only, through the usual sender (sendMessengerMessage), 09:00-21:00 Manila. That sender does
// not send outside Meta's 24 hours after the person's last message, and 30 days on almost nobody is inside
// them: then NOTHING is sent, the row says why (intake_remind_result) and the team's Telegram line names
// them. No template, no WhatsApp, no SMS here.
//
// An account closed as "Not yet" is a rejected account (loanAccess rejected_not_yet) and only the team can
// reopen it, so the message asks them to reply, which reaches the team's inbox.
//
// Switch: telegram_bot_settings.intake_remind_later = 'off' stops it (anything else = on).
// Dry run: {"action":"start_nudge","dry":true} lists who is due, sends nothing, claims nothing.
import { isDaytimeManila } from './bookCallNudge.ts';
import { getAdminChatId } from './loanAccess.ts';
import { noPapersToday } from './noPapersToday.ts';
import { sendMessengerMessage } from './sendpulse.ts';
import { sendTelegramMessage } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

export const MAX_PER_RUN = 20;

/** The one message. English, and Filipino for an account saved as Filipino. */
export const remindLaterText = (locale: 'en' | 'fil', firstName: string | null): string => {
   const hi = firstName ? `Hi ${firstName}!` : 'Hi!';
   return locale === 'fil'
      ? // NEEDS A NATIVE SPEAKER CHECK (2026-11-30)
        `${hi} Sabi mo i-remind ka namin. Kung may sarili ka nang kita ngayon, o perang dumarating buwan-buwan, mag-reply ka lang dito at titingnan ulit ng team namin ang application mo. 🦛`
      : `${hi} You asked us to remind you. If you now have money you earn, or money that comes in every month, just reply here and our team will look at your application again. 🦛`;
};

type DueRow = { id: string; user_id: string | null; name: string | null; intake_remind_at: string };
type Person = {
   id: string;
   username: string | null;
   display_name: string | null;
   messenger_psid: string | null;
   preferred_locale: string | null;
   loan_access_status: string | null;
   account_status: string | null;
   is_test: boolean | null;
   ghosted_at: string | null;
   blocked_for_good_at: string | null;
};

export type RemindOutcome = 'sent' | `not_sent:${string}` | `skipped:${string}`;

/** Why this person is not messaged at all, or null. Pure. */
export const remindSkipReason = (p: Person | null): string | null => {
   if (!p) return 'no_account';
   if (p.is_test) return 'test_account';
   if (p.ghosted_at || p.blocked_for_good_at) return 'blocked';
   if (p.account_status && p.account_status !== 'active') return 'account_closed';
   // Already let in by the team since: nothing to remind them of.
   if (p.loan_access_status === 'approved') return 'approved_since';
   return null;
};

const firstName = (p: Person, rowName: string | null) => {
   const raw = (p.display_name ?? rowName ?? '').trim().split(/\s+/)[0] ?? '';
   return /^[\p{L}][\p{L}'-]{1,24}$/u.test(raw) ? raw : null;
};

export type RemindDeps = {
   send?: typeof sendMessengerMessage;
   post?: (chat: string, text: string, options: { aboutUserIds: string[] }) => Promise<unknown>;
   adminChat?: (svc: SupabaseClient) => Promise<string | null>;
};

export const runIntakeRemindLater = async (svc: SupabaseClient, now = Date.now(), opts: { dry?: boolean } = {}, deps: RemindDeps = {}) => {
   const { data: setting } = await svc.from('telegram_bot_settings').select('value').eq('key', 'intake_remind_later').maybeSingle();
   const off =
      String(setting?.value ?? '')
         .trim()
         .toLowerCase() === 'off';
   if (!opts.dry && off) return { ok: true, skipped: 'off', sent: 0 };
   if (!opts.dry && !isDaytimeManila(now)) return { ok: true, skipped: 'night', sent: 0 };

   const { data, error } = await svc
      .from('pre_screenings')
      .select('id, user_id, name, intake_remind_at')
      .lte('intake_remind_at', new Date(now).toISOString())
      .is('intake_reminded_at', null)
      .order('intake_remind_at', { ascending: true })
      .limit(MAX_PER_RUN);
   if (error) throw new Error(error.message);
   const due = ((data ?? []) as DueRow[]).filter((r) => r.intake_remind_at);
   if (!due.length) return opts.dry ? { ok: true, dry: true, would: [] } : { ok: true, sent: 0, people: [] };

   const ids = [...new Set(due.map((r) => r.user_id).filter((v): v is string => Boolean(v)))];
   const people = new Map<string, Person>();
   if (ids.length) {
      const { data: users, error: usersError } = await svc
         .from('users')
         .select('id, username, display_name, messenger_psid, preferred_locale, loan_access_status, account_status, is_test, ghosted_at, blocked_for_good_at')
         .in('id', ids);
      if (usersError) throw new Error(usersError.message);
      for (const u of (users ?? []) as Person[]) people.set(u.id, u);
   }

   if (opts.dry) {
      return {
         ok: true,
         dry: true,
         daytime: isDaytimeManila(now),
         switched_off: off,
         would: due.map((r) => {
            const p = r.user_id ? (people.get(r.user_id) ?? null) : null;
            return { pre_screening: r.id, user_id: r.user_id, due: r.intake_remind_at, skip: remindSkipReason(p), messenger: Boolean(p?.messenger_psid) };
         })
      };
   }

   const done: Array<{ id: string; userId: string | null; username: string | null; outcome: RemindOutcome }> = [];
   // Not on a day they already got a "no papers" message (signupNoPapers.ts): left for the next run.
   const noPapers = await noPapersToday(svc, ids, now);
   for (const r of due) {
      if (r.user_id && noPapers.has(r.user_id)) continue;
      // Claim it first, so two runs never send the same reminder twice. A send that fails is not tried again.
      const { data: claimed } = await svc
         .from('pre_screenings')
         .update({ intake_reminded_at: new Date(now).toISOString() })
         .eq('id', r.id)
         .is('intake_reminded_at', null)
         .select('id')
         .maybeSingle();
      if (!claimed) continue;
      const p = r.user_id ? (people.get(r.user_id) ?? null) : null;
      let outcome: RemindOutcome;
      const skip = remindSkipReason(p);
      if (skip) outcome = `skipped:${skip}`;
      else if (!p?.messenger_psid) outcome = 'not_sent:no_messenger';
      else {
         try {
            const res = await (deps.send ?? sendMessengerMessage)(p.messenger_psid, {
               text: remindLaterText(p.preferred_locale === 'fil' ? 'fil' : 'en', firstName(p, r.name)),
               label: 'remind_later'
            });
            // 'send_failed' is what the sender answers outside Messenger's 24 hours (and for a refused send).
            outcome = res.ok ? 'sent' : `not_sent:${res.reason === 'send_failed' ? 'outside_24h_or_refused' : (res.reason ?? 'unknown')}`;
         } catch (err) {
            console.error('intakeRemindLater: send failed', r.id, err instanceof Error ? err.message : err);
            outcome = 'not_sent:error';
         }
      }
      await svc.from('pre_screenings').update({ intake_remind_result: outcome }).eq('id', r.id);
      done.push({ id: r.id, userId: r.user_id, username: p?.username ?? null, outcome });
   }

   // One line for the team: who asked to be reminded, and whether anything reached them.
   const told = done.filter((d) => !d.outcome.startsWith('skipped:'));
   if (told.length) {
      const chat = await (deps.adminChat ?? getAdminChatId)(svc);
      if (chat) {
         const lines = told.map(
            (d) =>
               `• ${d.username ? `@${d.username}` : (d.userId ?? d.id)} — ${
                  d.outcome === 'sent' ? 'sent on Messenger' : `⚠️ nothing sent (${d.outcome.slice('not_sent:'.length).replace(/_/g, ' ')})`
               }`
         );
         const post = deps.post ?? ((c: string, t: string, o: { aboutUserIds: string[] }) => sendTelegramMessage(c, t, o));
         await post(
            chat,
            [
               '⏰ "Remind me later" (income questions said Not yet, 30 days ago). Messenger only reaches people who wrote to us in the last 24 hours:',
               ...lines
            ].join('\n'),
            { aboutUserIds: told.map((d) => d.userId).filter((v): v is string => Boolean(v)) }
         ).catch((err: unknown) => console.error('intakeRemindLater: telegram failed', err instanceof Error ? err.message : err));
      }
   }
   return {
      ok: true,
      sent: done.filter((d) => d.outcome === 'sent').length,
      not_sent: done.filter((d) => d.outcome.startsWith('not_sent:')).length,
      people: done.map((d) => ({ pre_screening: d.id, user_id: d.userId, outcome: d.outcome }))
   };
};
