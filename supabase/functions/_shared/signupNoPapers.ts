// New sign-ups who send no papers (GAPS2.md part C, George 2026-12-15; switch signup_no_papers, default off).
// Someone who started pre-screening, is not decided yet and sent NOT ONE money paper from anywhere is reminded on
// day 2 and day 5 and turned down on day 7. Migration 20261215260000_signup_no_papers.sql decides everything:
//   signup_no_papers_void()       first, in its own short call: cycles that a break, a pause or a dead run ended start again
//   signup_no_papers_sweep(dry)   who is due; each reminder is claimed there once (two runs never send it twice);
//                                 08:00-21:00 Manila only; at most 10 turn-downs listed
//   signup_no_papers_reject(user) checks every rule again with the person locked, and only then sets them to
//                                 rejected (reason no_papers), all in one transaction
// This file only tells people. Reminders go out like the start nudge's (Messenger, push, WhatsApp follow-up
// template; no text message: every text we send is a fixed message in SQL, and adding one is a new sender). A
// reminder counts as sent only when a channel took it; the turn-down needs the day 5 one sent 24+ hours before.
// The turn-down itself is the existing one (loanAccess.rejectUser: cards, call, their message, Discord) plus one
// Telegram line for the team.
//
// Each run, in this order (20261215280000), with the void step between (1) and (2): (1) tell anyone the database turned down whom an earlier run never told
// (signup_no_papers_claim_untold: 'flipped' → 'telling', once each); (2) today's turn-downs, each told at once, and
// the team line for them; (3) reminders, plus people whose warning went out on WhatsApp (or email) at all, for the team to decide (a WhatsApp
// or email reply is invisible to us, so such a warning never turns anyone down, also when it reached another channel too), and people reminded
// in 2 cycles already ("reminded twice, no papers: your call"; no 3rd cycle, no turn-down; a team /reopen resets).
// Spacing goes by what was delivered: day 5 only 3+ days after a delivered day 2, turn-down only after a date 2+
// days after the day 5 one (2/5/7); a day 2 that reached no channel means no day 5 and no turn-down. The closing message
// also goes by the WhatsApp follow-up template when their WhatsApp is verified; 'told' saves the channels.
//
// Rides on loan-access action=start_nudge (hourly). Dry run: loan-access {"signup_no_papers": true, "dry": true}
// returns who would get what and the words; sends nothing, writes nothing.
import { whatsAppTarget } from './bookCallLink.ts';
import { REJECT_LABEL } from './callStrikes.ts';
import { getAdminChatId, rejectUser, SITE_URL } from './loanAccess.ts';
import { sendPushToUser } from './pushDelivery.ts';
import { FOLLOW_UP_TEMPLATE, sendMessengerMessage, sendWhatsAppTemplateTo } from './sendpulse.ts';
import { sendTelegramMessage } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

export const MAX_REJECTS_PER_RUN = 10;
export const NO_PAPERS_URL = `${SITE_URL}/continue?via=no_papers`;

export type NoPapersItem = {
   user_id: string;
   step: 'day2' | 'day5';
   step_id: string | null;
   deadline: string | null;
   deadline_en: string | null;
   deadline_fil: string | null;
   name: string | null;
   username: string | null;
   locale: string | null;
   messenger_psid: string | null;
   whatsapp_contact_id: string | null;
   whatsapp_number: string | null;
   whatsapp_verified_at: string | null;
};

type Lang = 'en' | 'fil';
const langOf = (locale: string | null | undefined): Lang => (locale === 'fil' ? 'fil' : 'en');

/** "Maria" from "Maria Santos"; nothing that does not look like a name. Pure. */
export const firstNameFor = (name: string | null | undefined): string | null => {
   const raw = (name ?? '').trim().split(/\s+/)[0] ?? '';
   return /^[\p{L}][\p{L}'-]{1,24}$/u.test(raw) ? raw : null;
};

/** The reminder, in their language. The day 5 date comes from SQL (to_char), never worked out here. Pure. */
export const reminderText = (item: Pick<NoPapersItem, 'step' | 'name' | 'locale' | 'deadline_en' | 'deadline_fil'>): string => {
   const lang = langOf(item.locale);
   const first = firstNameFor(item.name);
   const hi = first ? `Hi ${first}!` : 'Hi!';
   if (item.step === 'day2') {
      return lang === 'fil'
         ? // FIL: native check
           `${hi} Isa na lang: ang GCash o bank history mo sa huling 30 araw. Okay lang ang screenshots.`
         : `${hi} One thing left: your last 30 days of GCash or bank history. Screenshots are fine.`;
   }
   return lang === 'fil'
      ? // FIL: native check
        `${hi} Kailangan pa namin ang GCash o bank history mo. Paki-send bago matapos ang ${item.deadline_fil}, kung hindi ay isasara namin ang application mo.`
      : `${hi} We still need your GCash or bank history. Please send it by ${item.deadline_en} or we'll close your application.`;
};

const PUSH_TITLE: Record<NoPapersItem['step'], Record<Lang, string>> = {
   day2: { en: 'One thing left 📎', fil: 'Isa na lang 📎' }, // FIL: native check
   day5: { en: 'We still need your history 📎', fil: 'Kailangan pa namin ang history mo 📎' } // FIL: native check
};
const BUTTON: Record<Lang, string> = { en: 'Send my history', fil: 'I-send ang history' }; // FIL: native check

/** The ways out, replaceable in tests. */
export const senders = {
   messenger: sendMessengerMessage,
   push: sendPushToUser,
   whatsapp: sendWhatsAppTemplateTo,
   telegram: sendTelegramMessage,
   adminChat: getAdminChatId,
   reject: rejectUser
};
export type Senders = typeof senders;

/**
 * Every channel the start nudge uses (but text). Returns only the ones that took it. `took` runs right after each one
 * that did, before the next channel: a run that dies half-way has saved that they were reached. Never throws.
 */
const tell = async (svc: SupabaseClient, item: NoPapersItem, out: Senders, took: (ways: string[]) => Promise<void>): Promise<string[]> => {
   const lang = langOf(item.locale);
   const text = reminderText(item);
   const ways: string[] = [];
   const attempt = async (name: string, run: () => Promise<boolean>) => {
      try {
         if (!(await run())) return;
         ways.push(name);
         await took([...ways]);
      } catch (err) {
         console.error(`signupNoPapers: ${name} failed`, item.user_id, err instanceof Error ? err.message : err);
      }
   };
   await attempt('Messenger', async () => {
      if (!item.messenger_psid) return false;
      const r = await out.messenger(item.messenger_psid, {
         text: `${text}\n\n👉 ${NO_PAPERS_URL}`,
         card: { title: PUSH_TITLE[item.step][lang], button: { title: BUTTON[lang], url: `${NO_PAPERS_URL}&lang=${lang}` } },
         label: 'signup_no_papers'
      });
      return Boolean(r?.ok);
   });
   await attempt('push', async () => {
      const r = await out.push(svc, item.user_id, () => ({
         type: 'loan_access_decision',
         title: PUSH_TITLE[item.step][lang],
         body: text,
         url: NO_PAPERS_URL,
         tag: 'signup-no-papers'
      }));
      return Boolean(r && (r as { sent?: number }).sent);
   });
   await attempt('WhatsApp', async () => {
      const target = whatsAppTarget({
         whatsapp_contact_id: item.whatsapp_contact_id,
         whatsapp_number: item.whatsapp_number,
         whatsapp_verified_at: item.whatsapp_verified_at
      });
      if (!target) return false;
      // {{2}} is one line: Meta refuses new lines there. English, as the approved template is.
      const line = `${reminderText({ ...item, locale: 'en', name: null }).replace(/^Hi! /, '')} Open ${NO_PAPERS_URL}`;
      const r = await out.whatsapp(target, {
         name: FOLLOW_UP_TEMPLATE.name,
         language: FOLLOW_UP_TEMPLATE.language,
         params: [firstNameFor(item.name) ?? 'there', line]
      });
      return Boolean(r?.ok);
   });
   return ways;
};

const who = (item: { username?: string | null; user_id: string }) => (item.username ? `@${item.username}` : item.user_id);

export const CLOSING_TEXT = "We closed your application because we didn't get your papers. Thank you for your time.";

type Untold = {
   step_id: string;
   user_id: string;
   username: string | null;
   name: string | null;
   whatsapp_contact_id: string | null;
   whatsapp_number: string | null;
   whatsapp_verified_at: string | null;
};

/**
 * Tells one person the database already turned down and this run claimed ('telling'): the existing reject
 * (push, Messenger, Telegram, email, cards, call, Discord), plus the WhatsApp follow-up template when their
 * WhatsApp is verified. Saves 'told' with the channels that took it. Returns the team line. Never throws.
 */
const tellTurnDown = async (svc: SupabaseClient, u: Untold, out: Senders): Promise<string> => {
   const ways: string[] = [];
   let summary = `🚫 Rejected automatically ${who(u)}`;
   try {
      const result = await out.reject(svc, u.user_id, REJECT_LABEL.no_papers, { strikeReason: 'no_papers', flipped: true });
      if (!result?.ok) {
         // No longer rejected for this reason (the team reopened them in between): nothing goes to them.
         const { error } = await svc.rpc('signup_no_papers_told', { p_step: u.step_id, p_ways: [] });
         if (error) console.error('signupNoPapers: told not saved', u.step_id, error.message);
         return `↩️ ${who(u)} is no longer turned down for missing papers (reopened?): nothing was sent to them.`;
      }
      summary = result.summary;
      ways.push(...(result.ways ?? []));
   } catch (err) {
      console.error('signupNoPapers: after-reject failed', u.user_id, err instanceof Error ? err.message : err);
   }
   if (u.whatsapp_verified_at) {
      try {
         const target = whatsAppTarget(u);
         const r = target
            ? await out.whatsapp(target, {
                 name: FOLLOW_UP_TEMPLATE.name,
                 language: FOLLOW_UP_TEMPLATE.language,
                 params: [firstNameFor(u.name) ?? 'there', CLOSING_TEXT]
              })
            : null;
         if (r?.ok) ways.push('WhatsApp');
      } catch (err) {
         console.error('signupNoPapers: closing WhatsApp failed', u.user_id, err instanceof Error ? err.message : err);
      }
   }
   const { error } = await svc.rpc('signup_no_papers_told', { p_step: u.step_id, p_ways: ways });
   if (error) console.error('signupNoPapers: told not saved', u.step_id, error.message);
   return `${summary}\nReason: No papers sent in 7 days (reminded on day 2 and day 5). Told: ${
      ways.length ? ways.join(' + ') : '⚠️ could not reach them'
   }. Undo: /reopen`;
};

const claimUntold = async (svc: SupabaseClient, userId: string | null): Promise<Untold[]> => {
   const { data, error } = await svc.rpc('signup_no_papers_claim_untold', { p_user: userId });
   if (error) {
      console.error('signupNoPapers: claim failed', error.message);
      return [];
   }
   return Array.isArray(data) ? (data as Untold[]) : [];
};

const postTeam = async (svc: SupabaseClient, out: Senders, title: string, lines: string[], about: string[]) => {
   if (!lines.length) return;
   const chat = await out.adminChat(svc).catch(() => null);
   if (!chat) return;
   await out
      .telegram(chat, [title, ...lines].join('\n').slice(0, 3900), { aboutUserIds: about })
      .catch((err: unknown) => console.error('signupNoPapers: telegram failed', err instanceof Error ? err.message : err));
};

export const runSignupNoPapers = async (svc: SupabaseClient, opts: { dry?: boolean } = {}, out: Senders = senders) => {
   const dry = opts.dry === true;

   // 1. Anyone the database turned down whom an earlier run never told (it died in between): once each.
   const turnLines: string[] = [];
   const told: string[] = [];
   if (!dry) {
      for (const u of await claimUntold(svc, null)) {
         turnLines.push(await tellTurnDown(svc, u, out));
         told.push(u.user_id);
      }
      // A run that died while telling (claimed, never 'told'): never sent again; the team checks them, once.
      const { data: stuck, error: stuckError } = await svc.rpc('signup_no_papers_stuck_telling');
      if (stuckError) console.error('signupNoPapers: stuck check failed', stuckError.message);
      for (const u of Array.isArray(stuck) ? (stuck as Array<{ user_id: string; username: string | null }>) : []) {
         turnLines.push(`⚠️ ${who(u)} was turned down for missing papers but may not have been told: please check and message them.`);
         told.push(u.user_id);
      }
   }

   // Open cycles first, in their own short call (it commits before the sweep): a break, a pause or a run that died
   // starts the cycle again. If it fails, nothing is decided on old warnings: no sweep.
   let restarted = 0;
   if (!dry) {
      const { data: n, error: voidError } = await svc.rpc('signup_no_papers_void');
      if (voidError) {
         console.error('signupNoPapers: void step failed', voidError.message);
         await postTeam(svc, out, '📎 New sign-ups who sent no papers: turned down', turnLines, told);
         return { ok: false, error: voidError.message, rejected: told.length };
      }
      restarted = typeof n === 'number' ? n : 0;
   }

   const { data, error } = await svc.rpc('signup_no_papers_sweep', { p_dry: dry });
   if (error) {
      console.error('signupNoPapers: sweep failed', error.message);
      await postTeam(svc, out, '📎 New sign-ups who sent no papers: turned down', turnLines, told);
      return { ok: false, error: error.message, rejected: told.length };
   }
   const res = (data ?? {}) as {
      on?: boolean;
      preview?: boolean;
      night?: boolean;
      paused?: boolean;
      items?: NoPapersItem[];
      rejects?: string[];
      check_whatsapp?: Array<{ user_id: string; username: string | null }>;
      reminded_twice?: Array<{ user_id: string; username: string | null }>;
      skipped?: Record<string, number>;
   };
   const items = res.items ?? [];
   const rejects = (res.rejects ?? []).slice(0, MAX_REJECTS_PER_RUN);
   const checkWhatsApp = res.check_whatsapp ?? [];
   const remindedTwice = res.reminded_twice ?? [];
   if (dry) {
      return {
         ok: true,
         dry: true,
         on: res.on === true,
         preview: res.preview === true,
         night: res.night === true,
         skipped: res.skipped ?? {},
         would: items.map((i) => ({ user_id: i.user_id, username: i.username, step: i.step, deadline: i.deadline, text: reminderText(i) })),
         would_reject: rejects,
         check_whatsapp: checkWhatsApp,
         reminded_twice: remindedTwice
      };
   }

   // 2. Today's turn-downs: the database decides and flips; then this run claims and tells each one.
   if (res.on === true && !res.night && !res.paused) {
      for (const userId of rejects) {
         const { data: verdict, error: rejectError } = await svc.rpc('signup_no_papers_reject', { p_user: userId });
         if (rejectError || verdict !== 'rejected') {
            if (rejectError) console.error('signupNoPapers: turn-down check failed', userId, rejectError.message);
            continue;
         }
         for (const u of await claimUntold(svc, userId)) {
            turnLines.push(await tellTurnDown(svc, u, out));
            told.push(u.user_id);
         }
      }
   }
   // The team hears about turn-downs straight away, before any reminder goes out.
   await postTeam(svc, out, '📎 New sign-ups who sent no papers: turned down', turnLines, told);

   if (res.on !== true || res.night || res.paused)
      return {
         ok: true,
         on: res.on === true,
         night: res.night === true,
         paused: res.paused === true,
         restarted,
         sent: 0,
         rejected: told.length
      };

   // 3. Reminders.
   const lines: string[] = [];
   const sent: Array<{ user_id: string; step: string; ways: string[] }> = [];
   for (const item of items) {
      if (!item.step_id) continue;
      const save = async (values: Record<string, unknown>) => {
         const { error: saveError } = await svc.from('signup_no_papers_steps').update(values).eq('id', item.step_id);
         if (saveError) console.error('signupNoPapers: result not saved', item.step_id, saveError.message);
      };
      // sent_at only when a channel took it, saved at once: a day 5 reminder that reached nobody never leads to a
      // turn-down, and one that did is never sent again because this run died before the end.
      const ways = await tell(svc, item, out, (now) => save({ ways: now, sent_at: new Date().toISOString() }));
      await save(ways.length ? { result: 'sent' } : { ways, sent_at: null, result: 'unreached' });
      sent.push({ user_id: item.user_id, step: item.step, ways });
      lines.push(
         `• ${who(item)} — ${item.step === 'day2' ? 'day 2 reminder' : `day 5 reminder (send by ${item.deadline_en})`}: ${ways.length ? ways.join(' + ') : '⚠️ could not reach them'}`
      );
   }
   // A day 5 warning that went out on WhatsApp (or email), alone or with others: we cannot see their reply, so a person decides.
   for (const c of checkWhatsApp) {
      lines.push(`• ${who(c)} — warned on WhatsApp (maybe elsewhere too): please check WhatsApp, then decide`);
   }
   // Two cycles used (since the team's last /reopen): no more messages, no turn-down; listed once.
   for (const c of remindedTwice) {
      lines.push(`• ${who(c)} — reminded twice, no papers: your call`);
   }
   await postTeam(svc, out, '📎 New sign-ups who sent no papers:', lines, [
      ...sent.map((s) => s.user_id),
      ...checkWhatsApp.map((c) => c.user_id),
      ...remindedTwice.map((c) => c.user_id)
   ]);
   return {
      ok: true,
      on: true,
      restarted,
      sent: sent.length,
      rejected: told.length,
      people: sent,
      rejected_ids: told,
      check_whatsapp: checkWhatsApp.length,
      reminded_twice: remindedTwice.length
   };
};
