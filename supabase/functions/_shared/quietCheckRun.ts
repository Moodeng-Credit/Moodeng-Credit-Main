// Runs the check on quiet applications: person-update { "quiet_check": true }, pg_cron 'quiet-check-30min', at :22
// and :52 from 09:00 to 21:00 in Manila. When and what: quietCheck.ts. Who, and why somebody is left alone:
// public.quiet_rows (migration 20261227160000).
//
// Order: end the pauses of people who came back → who is due → their Home card says it is their move → nobody of the team is
// in the chat → claimed (one of two runs wins, and the team's own button counts too) → sent → one post for the team.
// Messenger while the chat is open. After that a notification, with WhatsApp or an email beside it.
//
// `dry: true` sends and saves nothing and gives back what it would do; with `ids` (users) for those people only.
// Switch: telegram_bot_settings.quiet_check = 'on'. Anything else = off. The offer of a call has its own: quiet_call_offer.
import { firstNameOf, WA_PERSON_COLUMNS, type WaPerson, whatsAppTarget } from './bookCallLink.ts';
import { isDaytimeManila } from './bookCallNudge.ts';
import { sendEmail } from './email.ts';
import { getAdminChatId, SITE_URL } from './loanAccess.ts';
import { teamStepIn } from './messengerIncomeDocReply.ts';
import { isEmailable } from './messengerStuckAlert.ts';
import { noPapersToday } from './noPapersToday.ts';
import { lookAt, updateWords } from './personUpdateSend.ts';
import { emailHtml } from './proofGuard.ts';
import { sendPushToUser } from './pushDelivery.ts';
import {
   CHAT_OPEN_MS,
   pauseDay,
   quietDue,
   type QuietKind,
   type QuietRow,
   type QuietText,
   quietText,
   quietWhatsApp,
   TEAM_HOLD_MS,
   type TeamLine,
   teamPost,
   THEIR_STEPS
} from './quietCheck.ts';
import { withCallOffer } from './quietCall.ts';
import { sayOnce, unsay } from './sayOnce.ts';
import { FOLLOW_UP_TEMPLATE, getMessengerContact, sendMessengerMessage, sendWhatsAppTemplateTo } from './sendpulse.ts';
import { isSettled } from './settledAccount.ts';
import { firstNameFor } from './signupNoPapers.ts';
import { sendTelegramMessage } from './telegram.ts';
import { unsubscribeUrl } from './unsubscribe.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
type Look = NonNullable<Awaited<ReturnType<typeof lookAt>>>;

const SAY = 'quiet_check';
const SAY_MIN = 20 * 60;
/** People written to in one run: the next one is half an hour away. */
export const MAX_PEOPLE = 10;

/** The ways out, replaceable in tests. */
export const deps = {
   messenger: sendMessengerMessage,
   contact: getMessengerContact,
   push: sendPushToUser,
   whatsapp: sendWhatsAppTemplateTo,
   email: sendEmail,
   telegram: sendTelegramMessage,
   adminChat: getAdminChatId,
   teamStepIn,
   unsubscribe: unsubscribeUrl
};
export type Deps = typeof deps;

const isOn = async (svc: Svc): Promise<boolean> => {
   const { data } = await svc.from('telegram_bot_settings').select('value').eq('key', 'quiet_check').maybeSingle();
   return (data as { value?: string } | null)?.value === 'on';
};

const rowsFor = async (svc: Svc, ids: string[] | null, dry: boolean): Promise<QuietRow[]> => {
   const { data, error } = await svc.rpc('quiet_rows', ids ? { p_users: ids } : {});
   if (error) throw new Error(`quiet_rows: ${error.message}`);
   return await withCallOffer(svc, (data ?? []) as QuietRow[], dry);
};

type Ways = { messenger: boolean; push: boolean; whatsapp: ReturnType<typeof whatsAppTarget>; email: string | null; wa: WaPerson | null };

/** How we can reach them at this moment. Told SendPulse to stop = no email either. */
const waysTo = async (svc: Svc, row: QuietRow, l: Look, now: number, out: Deps): Promise<Ways> => {
   const messenger = Boolean(row.contact_id && row.wrote_at && now - Date.parse(row.wrote_at) < CHAT_OPEN_MS);
   const { data, error } = await svc.from('users').select(`notif_whatsapp, ${WA_PERSON_COLUMNS}`).eq('id', row.user_id).maybeSingle();
   if (error) throw new Error(`users: ${error.message}`);
   const wa = data as (WaPerson & { notif_whatsapp: boolean | null }) | null;
   let email = l.reach?.email === true && isEmailable(l.person.email) ? (l.person.email as string).trim() : null;
   if (email && !messenger && row.contact_id) {
      const contact = await Promise.resolve(out.contact(row.contact_id)).catch(() => null);
      if ([2, 3].includes(Number(contact?.status))) email = null;
   }
   return { messenger, push: l.reach?.push === true, whatsapp: wa?.notif_whatsapp === false ? null : whatsAppTarget(wa), email, wa };
};
const anyWay = (w: Ways) => w.messenger || w.push || Boolean(w.whatsapp) || Boolean(w.email);
const names = (w: Ways) =>
   w.messenger ? ['Messenger'] : ([w.push ? 'push' : null, w.whatsapp ? 'WhatsApp' : w.email ? 'email' : null].filter(Boolean) as string[]);

const send = async (
   svc: Svc,
   row: QuietRow,
   kind: Exclude<QuietKind, 'lost'>,
   t: QuietText,
   lang: 'en' | 'fil',
   w: Ways,
   out: Deps
): Promise<string[]> => {
   const url = `${SITE_URL}${t.button?.path ?? '/continue?via=update'}`;
   const took: string[] = [];
   const attempt = async (name: string, run: () => Promise<boolean>): Promise<boolean> => {
      try {
         if (!(await run())) return false;
         took.push(name);
         return true;
      } catch (err) {
         console.error(`[quiet check] ${name} failed`, err instanceof Error ? err.message : err);
         return false;
      }
   };
   if (w.messenger && row.contact_id) {
      const contactId = row.contact_id;
      const said = await sayOnce(svc, contactId, SAY, SAY_MIN);
      const ok =
         said &&
         (await attempt('Messenger', async () => {
            const card = t.button ? { card: { title: t.title, button: { title: t.button.title, url } } } : {};
            return (await out.messenger(contactId, { text: t.text, ...card, label: 'quiet_check' })).ok;
         }));
      if (ok) return took;
      if (said) await unsay(svc, contactId, SAY);
   }
   if (w.push) {
      await attempt(
         'push',
         async () =>
            (await out.push(svc, row.user_id, () => ({ type: 'loan_access_decision', title: t.title, body: t.short, url, tag: SAY })))
               .sent > 0
      );
   }
   const target = w.whatsapp;
   const byWhatsApp =
      target !== null &&
      (await attempt('WhatsApp', async () => {
         const params = [firstNameOf(w.wa?.display_name, w.wa?.username), quietWhatsApp(kind, t, url)];
         return (await out.whatsapp(target, { name: FOLLOW_UP_TEMPLATE.name, language: FOLLOW_UP_TEMPLATE.language, params })).ok;
      }));
   const email = w.email;
   if (!byWhatsApp && email) {
      await attempt('email', async () => {
         const button = t.button?.title ?? (lang === 'fil' ? 'Buksan ang Moodeng' : 'Open Moodeng');
         const stop = lang === 'fil' ? 'Itigil ang mga email na ito' : 'Stop these emails';
         const off = await out.unsubscribe(row.user_id);
         await out.email(
            email,
            t.title,
            `${t.text}\n\n${button}: ${url}\n\nThe Moodeng Credit team\n\n${stop}: ${off}`,
            `${emailHtml(t.title, t.text, url, button)}<p style="font-family:Arial,sans-serif;font-size:13px;text-align:center"><a href="${off.replace(/&/g, '&amp;')}" style="color:#8a7d9c">${stop}</a></p>`,
            undefined,
            { 'List-Unsubscribe': `<${off}>` }
         );
         return true;
      });
   }
   return took;
};

const whoIs = (r: QuietRow) => `${r.name || r.username || 'Somebody'}${r.username && r.name ? ` (@${r.username})` : ''}`;

type Result = {
   user_id: string;
   kind: QuietKind | null;
   why?: string;
   ways?: string[];
   step?: string;
   pause_on?: string;
   text?: string;
   title?: string;
};

/** One person. Nothing goes out before the claim, and what stops us is asked again there. */
const one = async (svc: Svc, row: QuietRow, now: number, dry: boolean, out: Deps): Promise<Result> => {
   const no = (why: string, more: Partial<Result> = {}): Result => ({ user_id: row.user_id, kind: null, why, ...more });
   if (await isSettled(svc, row.user_id)) return no('settled');
   // Their own Home card says whose move it is. Ours, or nothing to say = we are the ones they wait for.
   const l = await lookAt(svc, row.user_id);
   const words = l ? updateWords(l, now) : null;
   if (!l || !words) return no('nothing_to_say');
   if (!THEIR_STEPS.has(words.step)) return no('our_turn', { step: words.step });
   const w = await waysTo(svc, row, l, now, out);
   const due = quietDue(row, now, anyWay(w));
   if (!due.kind) return no(due.why);
   // Older than Messenger's 24 hours: quiet_rows has looked at what the team typed.
   if (w.messenger && (await out.teamStepIn(svc, row.contact_id as string, new Date(now - TEAM_HOLD_MS).toISOString())))
      return no('team_in_chat');

   if (due.kind === 'lost') {
      if (dry) return { user_id: row.user_id, kind: 'lost', step: words.step };
      const { data, error } = await svc.rpc('quiet_claim', {
         p_user: row.user_id,
         p_kind: 'lost',
         p_act: row.act_at,
         p_step: words.step,
         p_body: '',
         p_pause_on: null
      });
      if (error) throw new Error(`quiet_claim: ${error.message}`);
      return data ? { user_id: row.user_id, kind: 'lost', step: words.step } : no('claimed');
   }

   const pauseOn = due.kind === 'warn' ? pauseDay(row.act_at, now) : null;
   const t = quietText(due.kind, words, firstNameFor(l.person.name), pauseOn);
   const about = { user_id: row.user_id, kind: due.kind, step: words.step, ...(pauseOn ? { pause_on: pauseOn } : {}) };
   if (dry) return { ...about, ways: names(w), title: t.title, text: t.text };

   const asCall = due.kind === 'call';
   const { data: id, error } = asCall
      ? await svc.rpc('quiet_call_claim', { p_user: row.user_id, p_act: row.act_at, p_step: words.step, p_body: t.text })
      : await svc.rpc('quiet_claim', {
           p_user: row.user_id,
           // 'help' is an ask to the database: counted with the reminders.
           p_kind: due.kind === 'help' ? 'ask' : due.kind,
           p_act: row.act_at,
           p_step: words.step,
           p_body: t.text,
           p_pause_on: pauseOn
        });
   if (error) throw new Error(`${asCall ? 'quiet_call_claim' : 'quiet_claim'}: ${error.message}`);
   if (!id) return no('claimed');
   const ways = await send(svc, row, due.kind, t, words.lang, w, out);
   const { error: unsaved } = await svc.rpc(asCall ? 'quiet_call_sent' : 'quiet_sent', { p_id: id, p_ways: ways });
   if (unsaved) console.error('[quiet check] ways not saved', unsaved.message);
   return { ...about, ways };
};

/** They did something after the pause, or we said yes or no: it is over. Gives back who came back by themselves. */
const endPauses = async (svc: Svc, rows: QuietRow[], now: number, dry: boolean): Promise<QuietRow[]> => {
   const back: QuietRow[] = [];
   for (const r of rows) {
      if (!r.paused_id || !r.paused_at) continue;
      const cameBack = Date.parse(r.act_at) > Date.parse(r.paused_at);
      const decided = r.skip === 'settled' || r.skip === 'other_step';
      if (!cameBack && !decided) continue;
      if (!dry) {
         const { data, error } = await svc
            .from('quiet_steps')
            .update({ ended_at: new Date(now).toISOString() })
            .eq('id', r.paused_id)
            .is('ended_at', null)
            .select('id');
         if (error) {
            console.error('[quiet check] pause not ended', error.message);
            continue;
         }
         if (!data?.length) continue;
      }
      if (cameBack && r.skip !== 'settled') back.push(r);
   }
   return back;
};

const ORDER: Record<QuietKind, number> = { pause: 0, warn: 1, call: 2, help: 3, ask: 4, lost: 5 };

const chatOf = async (svc: Svc, out: Deps): Promise<string | null> => {
   const { data } = await svc.from('telegram_bot_settings').select('key, value').in('key', ['stuck_post_chat_id', 'prescreen_chat_id']);
   const rows = (data ?? []) as Array<{ key: string; value: string | null }>;
   const of = (key: string) => rows.find((r) => r.key === key)?.value?.trim();
   return of('stuck_post_chat_id') || of('prescreen_chat_id') || (await out.adminChat(svc));
};

/** Never throws. */
export const runQuietCheck = async (
   svc: Svc,
   o: { dry?: boolean; ids?: unknown } = {},
   now = Date.now(),
   out: Deps = deps
): Promise<Record<string, unknown>> => {
   try {
      const dry = o.dry === true;
      const ids = dry && Array.isArray(o.ids) ? o.ids.filter((i): i is string => typeof i === 'string').slice(0, 20) : null;
      if (!dry && !(await isOn(svc))) return { ok: true, skipped: 'off' };
      if (!dry && !isDaytimeManila(now)) return { ok: true, skipped: 'night' };

      const rows = await rowsFor(svc, ids, dry);
      const back = await endPauses(svc, rows, now, dry);
      // Reachable or not is asked per person below; here, who is due at all.
      const due = rows
         .map((row) => ({ row, due: quietDue(row, now, true) }))
         .flatMap(({ row, due: d }) => (d.kind ? [{ row, kind: d.kind }] : []))
         // An open chat first: it closes.
         .sort(
            (a, b) =>
               ORDER[a.kind] - ORDER[b.kind] || Date.parse(b.row.wrote_at ?? '1970-01-01') - Date.parse(a.row.wrote_at ?? '1970-01-01')
         );
      const today = await noPapersToday(
         svc,
         due.map((d) => d.row.user_id),
         now
      );

      const results: Result[] = [];
      let written = 0;
      let later = 0;
      for (const { row } of due) {
         if (today.has(row.user_id)) {
            results.push({ user_id: row.user_id, kind: null, why: 'reminded_today' });
            continue;
         }
         if (!dry && written >= MAX_PEOPLE) {
            later += 1;
            continue;
         }
         try {
            const r = await one(svc, row, now, dry, out);
            results.push(r);
            if (r.kind && r.kind !== 'lost') written += 1;
         } catch (err) {
            console.error('[quiet check] one failed', row.user_id.slice(0, 8), err instanceof Error ? err.message : err);
            results.push({ user_id: row.user_id, kind: null, why: 'error' });
         }
      }

      const of = new Map(rows.map((r) => [r.user_id, r]));
      const lines: TeamLine[] = back.map((r) => ({ kind: 'back', who: whoIs(r) }));
      const about = back.map((r) => r.user_id);
      for (const r of results) {
         const row = of.get(r.user_id) as QuietRow;
         // A warning nobody got is no warning: tried again, then they are on the "cannot reach" list.
         if (r.kind === 'lost' || r.kind === 'pause' || r.kind === 'call' || (r.kind === 'warn' && r.ways?.length)) {
            lines.push({ kind: r.kind, who: whoIs(row), ways: r.ways, pauseOn: r.pause_on, wroteAt: row.wrote_at, missing: row.call_missing, userId: r.user_id });
            about.push(r.user_id);
         }
      }
      const post = teamPost(lines, now);
      if (post && !dry) {
         try {
            const chat = await chatOf(svc, out);
            if (chat)
               await out.telegram(chat, post, {
                  aboutUserIds: about,
                  inlineKeyboard: [[{ text: '👀 Stuck people', url: `${SITE_URL}/admin/stuck` }]]
               });
         } catch (err) {
            console.error('[quiet check] team post failed', err instanceof Error ? err.message : err);
         }
      }
      const count = (kind: QuietKind) =>
         results.filter((r) => r.kind === kind && (kind === 'lost' || kind === 'pause' || dry || r.ways?.length)).length;
      const skipped: Record<string, number> = {};
      for (const r of rows) {
         const d = quietDue(r, now, true);
         if (!d.kind) skipped[d.why] = (skipped[d.why] ?? 0) + 1;
      }
      return {
         ok: true,
         ...(dry ? { dry, daytime: isDaytimeManila(now) } : {}),
         people: rows.length,
         asked: count('ask'),
         asked_what_stopped: count('help'),
         offered_call: count('call'),
         warned: count('warn'),
         paused: count('pause'),
         lost: count('lost'),
         back: back.length,
         later,
         left_alone: skipped,
         results,
         ...(dry ? { post } : {})
      };
   } catch (err) {
      console.error('[quiet check] run failed', err instanceof Error ? err.message : err);
      return { ok: false, error: err instanceof Error ? err.message : 'failed' };
   }
};
