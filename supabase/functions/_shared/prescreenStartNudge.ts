// Finish-your-pre-screening reminder (George 2026-11-23). Everyone new is on the pre-screening path
// (prescreen_all, #1611): Facebook first, then /screen. Some connect Facebook and never come back. On
// Android, Messenger's "Back to Moodeng" link opens a browser they aren't signed in on, and people
// gave up there right after connecting. Some Messenger-connected people
// never sent a pre-screening, and nothing reminded them.
//
// loan-access action=start_nudge (pg_cron, hourly) sends at most two reminders per person:
//   1st  ≥ 1h after they connected Facebook (or WhatsApp)
//   2nd  in the last 2 daytime hours before their Messenger chat closes to us (23h after they last wrote),
//        4h or more after the 1st; at the latest 24h after the 1st
// only 09:00–21:00 Manila, only within 7 days of connecting, and only while they haven't sent the
// pre-screening (no row, or a row still 'open'). Each goes out on Messenger (link to /continue, which
// signs them in if needed and sends them on to /screen), as a push, as a text (no links, UniSMS) and
// on WhatsApp (follow-up template) when they have it. One Telegram line per run tells the team.
//
// BY EMAIL when none of those took it (2026-12-27: the 2nd always came after the chat had closed, and 32 of 50
// reached nobody; 25 of the 32 have an email). A 2nd reminder that reached nobody is tried by email on a later
// day; the email itself refused = again a day later, until the 7 days are over. Never to a made-up address or someone
// who unsubscribed or told us to stop on Messenger, nor when they carried on with another account that has the same email.
//
// Nobody whose interview said "not now" and gave them a day to come back, before that day.
// Waits for the next run while they are answering right now (30 min); the early 2nd one also while a person on our team is
// in the chat (2h).
//
// Switch: telegram_bot_settings.prescreen_start_nudge = 'off' stops it (anything else = on).
// Dry run: {"action":"start_nudge","dry":true} lists who would get which, sends nothing.
import { firstNameOf, WA_PERSON_COLUMNS, type WaPerson, whatsAppTarget } from './bookCallLink.ts';
import { isDaytimeManila } from './bookCallNudge.ts';
import { sendEmail } from './email.ts';
import { getAdminChatId, SITE_URL } from './loanAccess.ts';
import { teamStepIn } from './messengerIncomeDocReply.ts';
import { isEmailable } from './messengerStuckAlert.ts';
import { toBotLocale } from './messengerSupport.ts';
import { noPapersToday } from './noPapersToday.ts';
import { sendPushToUser } from './pushDelivery.ts';
import { FOLLOW_UP_TEMPLATE, getMessengerContact, sendMessengerMessage, sendWhatsAppTemplateTo } from './sendpulse.ts';
import { firstNameFor } from './signupNoPapers.ts';
import { sendTelegramMessage } from './telegram.ts';
import { unsubscribeUrl } from './unsubscribe.ts';

// deno-lint-ignore no-explicit-any
type SupabaseClient = any;

export const FIRST_AFTER_MS = 3600000;
export const SECOND_AFTER_MS = 24 * 3600000;
export const GIVE_UP_AFTER_MS = 7 * 86400000;
export const MAX_NUDGES = 2;
/** Our own cut-off for Messenger's 24 hours, the same hour of margin as sendpulse.ts and messengerDirect.ts. */
export const CHAT_OPEN_MS = 23 * 3600000;
/** The 2nd reminder goes out in this last part of the open chat: two hourly runs, so one that is skipped is not the end. */
export const BEFORE_CLOSE_MS = 2 * 3600000;
export const MIN_GAP_MS = 4 * 3600000;
/** A 2nd reminder that reached nobody is tried again by email after this long. */
export const EMAIL_RETRY_AFTER_MS = 20 * 3600000;
const TEAM_QUIET_MS = 2 * 3600000;
const ANSWERING_MS = 30 * 60000;
const MANILA_OFFSET_MS = 8 * 3600000;
const DAY_MS = 86400000;

export const continueUrl = (via: 'nudge' | 'push' | 'whatsapp' | 'nudge_email') => `${SITE_URL}/continue?via=${via}`;

export type StartNudgeUser = {
   id: string;
   messenger_verified_at: string | null;
   whatsapp_verified_at: string | null;
   prescreen_start_nudges: number | null;
   prescreen_start_nudged_at: string | null;
};

/** When they connected Facebook (or WhatsApp): the clock for the reminders. Pure. */
export const connectedAt = (u: Pick<StartNudgeUser, 'messenger_verified_at' | 'whatsapp_verified_at'>): number => {
   const times = [u.messenger_verified_at, u.whatsapp_verified_at].map((t) => Date.parse(t ?? '')).filter((t) => !Number.isNaN(t));
   return times.length ? Math.min(...times) : NaN;
};

/**
 * The last daytime moment we can still write to them on Messenger. When the chat closes at night, or before 10:45
 * (fewer than two runs that morning, at 09:40 and 10:40), that is 21:00 the evening before. Pure.
 */
export const lastChatMoment = (lastWroteAt: number): number => {
   const closes = lastWroteAt + CHAT_OPEN_MS;
   const manila = closes + MANILA_OFFSET_MS;
   const midnight = Math.floor(manila / DAY_MS) * DAY_MS;
   const hour = (manila - midnight) / 3600000;
   if (hour >= 10.75 && hour < 21) return closes;
   return midnight - MANILA_OFFSET_MS + (hour >= 21 ? 21 : -3) * 3600000;
};

/**
 * Which reminder (1 or 2) is due now, or null. `submitted` = they sent a pre-screening; `lastWroteAt` = when they
 * last wrote to us on Messenger, null when not known (then the 2nd waits its 24 hours). Pure.
 */
export const startNudgeDue = (u: StartNudgeUser, submitted: boolean, now: number, lastWroteAt: number | null = null): 1 | 2 | null => {
   if (submitted) return null;
   const connected = connectedAt(u);
   if (Number.isNaN(connected) || now - connected > GIVE_UP_AFTER_MS) return null;
   const sent = u.prescreen_start_nudges ?? 0;
   if (sent >= MAX_NUDGES) return null;
   if (sent === 0) return now - connected >= FIRST_AFTER_MS ? 1 : null;
   const last = Date.parse(u.prescreen_start_nudged_at ?? '');
   if (Number.isNaN(last)) return null;
   if (now - last >= SECOND_AFTER_MS) return 2;
   if (lastWroteAt === null || Number.isNaN(lastWroteAt) || now >= lastWroteAt + CHAT_OPEN_MS) return null;
   return now - last >= MIN_GAP_MS && now >= lastChatMoment(lastWroteAt) - BEFORE_CLOSE_MS ? 2 : null;
};

type EmailFields = { email: string | null; email_unsubscribed_at: string | null };
const canEmail = (u: EmailFields) => !u.email_unsubscribed_at && isEmailable(u.email);

/** The 2nd reminder went out and reached nobody: is it time to try it by email? Pure. */
export const emailRetryDue = (
   u: StartNudgeUser & EmailFields & { prescreen_start_nudge_result: string | null },
   submitted: boolean,
   now: number
): boolean => {
   if (submitted || u.prescreen_start_nudge_result !== 'unreached' || (u.prescreen_start_nudges ?? 0) < MAX_NUDGES || !canEmail(u)) return false;
   const connected = connectedAt(u);
   if (Number.isNaN(connected) || now - connected > GIVE_UP_AFTER_MS) return false;
   // Only a reminder that failed after this connection: an old one says nothing about someone who has just come back.
   const last = Date.parse(u.prescreen_start_nudged_at ?? '');
   return last >= connected && now - last >= EMAIL_RETRY_AFTER_MS;
};

const LEAD: Record<1 | 2, { en: string; fil: string }> = {
   1: {
      en: "👋 You're almost in! Next: a few questions about your work and income (about 30 minutes). Then you book your call.",
      fil: '👋 Malapit ka na! Susunod: ilang tanong tungkol sa trabaho at kita mo (mga 30 minuto). Tapos mag-book ka ng call.'
   },
   2: {
      en: '👋 Your spot is still open! Finish the short questions about your work and income, then you can book your call.',
      fil: '👋 Bukas pa ang slot mo! Tapusin ang maikling tanong tungkol sa trabaho at kita mo, tapos puwede ka nang mag-book ng call.'
   }
};

const SIGN_IN_HINT = {
   en: 'Asked to sign in? Use the number or email you signed up with, we text you a code.',
   fil: 'Pinapa-sign in ka? Gamitin ang number o email na ginamit mo, ite-text namin ang code.'
};

/** The Messenger text. Pure. */
export const startNudgeText = (nudge: 1 | 2, locale: 'en' | 'fil', firstName: string | null) =>
   `${firstName ? `Hi ${firstName}! ` : ''}${LEAD[nudge][locale]}\n\n👉 ${continueUrl('nudge')}\n${SIGN_IN_HINT[locale]}`;

/** {{2}} of the WhatsApp follow-up template: one line, no new lines (Meta refuses them). Pure. */
export const startNudgeWhatsAppText = (nudge: 1 | 2) =>
   (nudge === 1
      ? "You're almost in! Next is a few questions about your work and income (about 30 minutes), then you book your call. "
      : 'Your spot is still open! Finish the short questions about your work and income, then you can book your call. ') +
   `Open ${continueUrl('whatsapp')} and sign in with the number or email you signed up with.`;

const EMAIL_WORDS = {
   en: {
      subject: 'Your Moodeng sign-up is not finished yet',
      hi: (first: string | null) => `Hi ${first ?? 'there'},`,
      lead: "Your sign-up has not been sent to us yet, so our team can't look at it.",
      left: 'What is left: a few questions about your work and income (about 30 minutes).',
      button: 'Continue',
      signIn: 'Asked to sign in? Use the number or email you signed up with. We send you a code.',
      help: 'Stuck? Reply to this email and our team will help you.',
      stop: 'Stop these emails'
   },
   // FIL: native check
   fil: {
      subject: 'Hindi pa tapos ang sign-up mo sa Moodeng',
      hi: (first: string | null) => `Hi${first ? ` ${first}` : ''},`,
      lead: 'Hindi pa napapadala sa amin ang sign-up mo, kaya hindi pa ito matitingnan ng team.',
      left: 'Kulang pa: ilang tanong tungkol sa trabaho at kita mo (mga 30 minuto).',
      button: 'Ituloy',
      signIn: 'Pinapa-sign in ka? Gamitin ang number o email na ginamit mo. Magse-send kami ng code.',
      help: 'May problema? Mag-reply sa email na ito at tutulungan ka ng team.',
      stop: 'Itigil ang mga email na ito'
   }
};

const escapeHtml = (s: string) =>
   s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The email, when nothing else reached them. Plain, no promise of a loan. Pure. */
export const startNudgeEmail = (locale: 'en' | 'fil', firstName: string | null, unsubscribe: string) => {
   const w = EMAIL_WORDS[locale];
   const url = `${continueUrl('nudge_email')}&lang=${locale}`;
   const text = [w.hi(firstName), '', w.lead, w.left, '', `${w.button}: ${url}`, '', w.signIn, w.help, '', 'The Moodeng Credit team', '', `${w.stop}: ${unsubscribe}`].join(
      '\n'
   );
   const html = `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#2d2340;max-width:520px">
<p>${escapeHtml(w.hi(firstName))}</p>
<p>${escapeHtml(w.lead)}</p>
<p>${escapeHtml(w.left)}</p>
<p><a href="${escapeHtml(url)}" style="display:inline-block;background:#f5b400;color:#2d2340;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:10px">${w.button}</a></p>
<p style="color:#6b5b86">${escapeHtml(w.signIn)}<br>${escapeHtml(w.help)}</p>
<p>The Moodeng Credit team</p>
<p style="font-size:13px;color:#8a7d9c"><a href="${escapeHtml(unsubscribe)}" style="color:#8a7d9c">${w.stop}</a></p>
</div>`;
   return { subject: w.subject, text, html };
};

/** The ways out, replaceable in tests. */
export const senders = {
   messenger: sendMessengerMessage,
   contact: getMessengerContact,
   push: sendPushToUser,
   whatsapp: sendWhatsAppTemplateTo,
   email: sendEmail,
   telegram: sendTelegramMessage,
   adminChat: getAdminChatId,
   teamStepIn
};
export type Senders = typeof senders;

type Candidate = StartNudgeUser & EmailFields & {
   prescreen_start_nudge_result: string | null;
   username: string | null;
   display_name: string | null;
   messenger_psid: string | null;
   preferred_locale: string | null;
} & WaPerson;

type Sent = { userId: string; username: string | null; nudge: 1 | 2; ways: string[]; note: string };

/** They wrote STOP on Messenger (our own flag, or SendPulse has them as unsubscribed or disabled): no email instead. Never throws. */
const toldUsToStop = async (u: Candidate, stopped: Set<string>, out: Senders): Promise<boolean> => {
   if (!u.messenger_psid) return false;
   if (stopped.has(u.messenger_psid)) return true;
   const contact = await Promise.resolve(out.contact(u.messenger_psid)).catch(() => null);
   return [2, 3].includes(Number(contact?.status));
};

type Twin = { loan_access_status: string | null; messenger_verified_at: string | null; whatsapp_verified_at: string | null };
/**
 * May this reminder go by email? Not after a STOP, and not when they carried on with another account that has the same
 * email: it connected after this one did, it has sent its sign-up, or the team decided on it. (An older one that stopped
 * too is no reason: the made-up address of a sign-up in Facebook's browser cannot get an email at all.)
 * Could not check = no. Never throws.
 */
const mayEmail = async (svc: SupabaseClient, u: Candidate, stopped: Set<string>, out: Senders): Promise<boolean> => {
   if (!canEmail(u) || (await toldUsToStop(u, stopped, out))) return false;
   try {
      const { data, error } = await svc.rpc('same_email_accounts', { p_user_id: u.id });
      if (error) throw new Error(error.message);
      const ids = ((data ?? []) as Array<{ id: string }>).map((t) => t.id);
      if (!ids.length) return true;
      const [accounts, screenings] = await Promise.all([
         svc.from('users').select('loan_access_status, messenger_verified_at, whatsapp_verified_at').in('id', ids),
         svc.from('pre_screenings').select('status, team_decision').in('user_id', ids)
      ]);
      const failed = accounts.error ?? screenings.error;
      if (failed) throw new Error(failed.message);
      const mine = connectedAt(u);
      const elsewhere = ((accounts.data ?? []) as Twin[]).some(
         (t) => (t.loan_access_status ?? 'none') !== 'none' || [t.messenger_verified_at, t.whatsapp_verified_at].some((at) => Date.parse(at ?? '') > mine)
      );
      const sent = ((screenings.data ?? []) as Array<{ status: string | null; team_decision: string | null }>).some(
         (r) => (r.status && r.status !== 'open') || r.team_decision
      );
      return !elsewhere && !sent;
   } catch (err) {
      console.error('prescreenStartNudge: email check failed', u.id, err instanceof Error ? err.message : err);
      return false;
   }
};

/** Never throws. False = the email did not go out. */
const emailOne = async (u: Candidate, out: Senders): Promise<boolean> => {
   try {
      const unsubscribe = await unsubscribeUrl(u.id);
      const mail = startNudgeEmail(toBotLocale(u.preferred_locale), firstNameFor(u.display_name), unsubscribe);
      await out.email((u.email as string).trim(), mail.subject, mail.text, mail.html, undefined, { 'List-Unsubscribe': `<${unsubscribe}>` });
      return true;
   } catch (err) {
      console.error('prescreenStartNudge: email failed', u.id, err instanceof Error ? err.message : err);
      return false;
   }
};

const sendOne = async (svc: SupabaseClient, u: Candidate, nudge: 1 | 2, stopped: Set<string>, out: Senders): Promise<{ ways: string[]; note: string }> => {
   const locale = toBotLocale(u.preferred_locale);
   const first = (u.display_name ?? '').trim().split(/\s+/)[0] || null;
   const target = whatsAppTarget(u);
   const [messenger, push, sms, whatsapp] = await Promise.all([
      u.messenger_psid
         ? out.messenger(u.messenger_psid, {
              text: startNudgeText(nudge, locale, first),
              card: {
                 title: locale === 'fil' ? 'Ituloy sa Moodeng' : 'Continue on Moodeng',
                 button: { title: locale === 'fil' ? 'Ituloy' : 'Continue', url: `${continueUrl('nudge')}&lang=${locale}` }
              }
           }).then(
              (r: { ok: boolean }) => r.ok,
              () => false
           )
         : Promise.resolve(false),
      out.push(svc, u.id, () => ({
         type: 'loan_access_decision',
         title: nudge === 1 ? "You're almost in ✍️" : 'Your spot is still open ✍️',
         body: 'A few questions about your work and income, then you book your call.',
         url: continueUrl('push'),
         tag: 'prescreen-start-nudge'
      })).catch(() => null),
      svc.rpc('prescreen_start_sms', { p_user: u.id, p_nudge: nudge }).then(
         ({ data }: { data: unknown }) => (typeof data === 'string' ? data : 'failed'),
         () => 'failed'
      ),
      target
         ? out.whatsapp(target, {
              name: FOLLOW_UP_TEMPLATE.name,
              language: FOLLOW_UP_TEMPLATE.language,
              params: [firstNameOf(u.display_name, u.username), startNudgeWhatsAppText(nudge)]
           }).then(
              (r: { ok: boolean }) => r.ok,
              () => false
           )
         : Promise.resolve(false)
   ]);
   const pushed = Boolean(push && (push as { sent?: number }).sent);
   const texted = sms === 'sent' || sms === 'unconfirmed';
   const ways = [messenger ? 'Messenger' : null, whatsapp ? 'WhatsApp' : null, pushed ? 'push' : null, texted ? 'text' : null].filter(
      Boolean
   ) as string[];
   if (!ways.length && (await mayEmail(svc, u, stopped, out)) && (await emailOne(u, out))) ways.push('email');
   const note =
      sms === 'rejected_network' ? 'no text: Smart/TNT/Sun' : sms === 'no_number' ? 'no number to text' : sms === 'off' ? 'texts off' : '';
   return { ways, note };
};

export const runPrescreenStartNudges = async (svc: SupabaseClient, now = Date.now(), opts: { dry?: boolean } = {}, out: Senders = senders) => {
   const { data: setting } = await svc.from('telegram_bot_settings').select('value').eq('key', 'prescreen_start_nudge').maybeSingle();
   if (
      !opts.dry &&
      String(setting?.value ?? '')
         .trim()
         .toLowerCase() === 'off'
   )
      return { ok: true, skipped: 'off', sent: 0 };
   if (!opts.dry && !isDaytimeManila(now)) return { ok: true, skipped: 'night', sent: 0 };

   const since = new Date(now - GIVE_UP_AFTER_MS).toISOString();
   const { data, error } = await svc
      .from('users')
      .select(
         `id, username, display_name, messenger_psid, preferred_locale, messenger_verified_at, whatsapp_verified_at, prescreen_start_nudges, prescreen_start_nudged_at, prescreen_start_nudge_result, email, email_unsubscribed_at, ${WA_PERSON_COLUMNS}`
      )
      .eq('prescreen_path', true)
      .eq('is_test', false)
      .eq('loan_access_status', 'none')
      .eq('account_status', 'active')
      .neq('user_role', 'lender')
      .is('ghosted_at', null)
      .is('blocked_for_good_at', null)
      .or(`messenger_verified_at.gte.${since},whatsapp_verified_at.gte.${since}`)
      .or(`prescreen_start_nudges.lt.${MAX_NUDGES},prescreen_start_nudge_result.eq.unreached`);
   if (error) throw new Error(error.message);
   const people = (data ?? []) as Candidate[];
   if (!people.length)
      return opts.dry ? { ok: true, dry: true, daytime: isDaytimeManila(now), would: [] } : { ok: true, sent: 0, people: [] };

   // Sent = any pre-screening past 'open' (sent / graded / failed), or one the team already decided.
   const { data: rows, error: rowsError } = await svc
      .from('pre_screenings')
      .select('id, user_id, status, team_decision, draft_at')
      .in(
         'user_id',
         people.map((p) => p.id)
      );
   if (rowsError) throw new Error(rowsError.message);
   const submitted = new Set<string>();
   const started = new Set<string>();
   const answering = new Set<string>();
   const screenings = (rows ?? []) as Array<{ id: string; user_id: string; status: string | null; team_decision: string | null; draft_at?: string | null }>;
   for (const r of screenings) {
      started.add(r.user_id);
      if (now - Date.parse(r.draft_at ?? '') < ANSWERING_MS) answering.add(r.user_id);
      if ((r.status && r.status !== 'open') || r.team_decision) submitted.add(r.user_id);
   }

   // The money questions save here, not in draft_at. Could not read it = nobody this hour.
   const notNow = new Set<string>();
   const open = new Map(screenings.filter((r) => !submitted.has(r.user_id)).map((r) => [r.id, r.user_id]));
   if (open.size) {
      const { data: talks, error: talksError } = await svc
         .from('intake_interviews')
         .select('pre_screening_id, updated_at, not_now_until, closed:help->>closed')
         .in('pre_screening_id', [...open.keys()]);
      if (talksError) {
         console.error('prescreenStartNudge: interviews not read', talksError.message);
         return { ok: false, error: talksError.message, sent: 0 };
      }
      const today = new Date(now + MANILA_OFFSET_MS).toISOString().slice(0, 10);
      for (const t of (talks ?? []) as Array<{ pre_screening_id: string; updated_at: string | null; not_now_until: string | null; closed: string | null }>) {
         const who = open.get(t.pre_screening_id) as string;
         if (now - Date.parse(t.updated_at ?? '') < ANSWERING_MS) answering.add(who);
         // The date stays when a later round went well: only while "not now" is still the answer.
         if (t.closed === 'not_now' && t.not_now_until && t.not_now_until > today) notNow.add(who);
      }
   }

   const sent: Sent[] = [];
   const would: Array<Record<string, unknown>> = [];
   // Not on a day they already got a "no papers" message (signupNoPapers.ts).
   const noPapers = await noPapersToday(
      svc,
      people.map((p) => p.id),
      now
   );
   // When each of them last wrote to us: Messenger's 24 hours count from there. Could not read it = the 2nd waits its 24 hours.
   const psids = people.map((p) => p.messenger_psid).filter((p): p is string => Boolean(p));
   const { data: chats, error: chatsError } = psids.length
      ? await svc.from('messenger_contacts').select('contact_id, last_seen_at, stopped_at').in('contact_id', psids)
      : { data: [], error: null };
   if (chatsError) console.error('prescreenStartNudge: last chat times not read', chatsError.message);
   const talked = (chats ?? []) as Array<{ contact_id: string; last_seen_at: string; stopped_at: string | null }>;
   const lastWrote = new Map(talked.map((c) => [c.contact_id, Date.parse(c.last_seen_at)]));
   // Writing to us again after a STOP undoes it, as in messengerOwnOnly.ts.
   const stopped = new Set(talked.filter((c) => c.stopped_at && !(Date.parse(c.last_seen_at) > Date.parse(c.stopped_at))).map((c) => c.contact_id));
   for (const u of people) {
      if (noPapers.has(u.id) || answering.has(u.id) || notNow.has(u.id)) continue;
      const nudge = startNudgeDue(u, submitted.has(u.id), now, lastWrote.get(u.messenger_psid ?? '') ?? null);
      const retry = !nudge && emailRetryDue(u, submitted.has(u.id), now);
      if (!nudge && !retry) continue;
      // Only the early 2nd one asks (it lands in an open chat). "Cannot tell" counts as yes there, and must never stop the others.
      const early = nudge === 2 && now - Date.parse(u.prescreen_start_nudged_at ?? '') < SECOND_AFTER_MS;
      if (early && u.messenger_psid && (await out.teamStepIn(svc, u.messenger_psid, new Date(now - TEAM_QUIET_MS).toISOString()))) continue;
      if (retry) {
         if (!(await mayEmail(svc, u, stopped, out))) continue;
         if (opts.dry) {
            would.push({ user_id: u.id, username: u.username, nudge: 2, email_retry: true, started: started.has(u.id) });
            continue;
         }
         // Claimed by its time (conditional on the one we read), so two runs never send the same one twice. The result is
         // emptied with it: a run that dies half-way leaves nothing that would send it again.
         const { data: claimed } = await svc
            .from('users')
            .update({ prescreen_start_nudged_at: new Date(now).toISOString(), prescreen_start_nudge_result: null })
            .eq('id', u.id)
            .eq('prescreen_start_nudge_result', 'unreached')
            .eq('prescreen_start_nudged_at', u.prescreen_start_nudged_at)
            .select('id')
            .maybeSingle();
         if (!claimed) continue;
         const mailed = await emailOne(u, out);
         await svc
            .from('users')
            .update({ prescreen_start_nudge_result: mailed ? 'email' : 'unreached' })
            .eq('id', u.id);
         if (mailed) sent.push({ userId: u.id, username: u.username, nudge: 2, ways: ['email'], note: 'the first try reached nobody' });
         continue;
      }
      if (!nudge) continue;
      if (opts.dry) {
         would.push({
            user_id: u.id,
            username: u.username,
            nudge,
            started: started.has(u.id),
            messenger: Boolean(u.messenger_psid),
            whatsapp: Boolean(whatsAppTarget(u)),
            email: canEmail(u)
         });
         continue;
      }
      // Claim it first (conditional on the count we read), so two runs never send the same one twice.
      const { data: claimed } = await svc
         .from('users')
         .update({ prescreen_start_nudges: nudge, prescreen_start_nudged_at: new Date(now).toISOString(), prescreen_start_nudge_result: null })
         .eq('id', u.id)
         .eq('prescreen_start_nudges', nudge - 1)
         .select('id')
         .maybeSingle();
      if (!claimed) continue;
      try {
         const result = await sendOne(svc, u, nudge, stopped, out);
         await svc
            .from('users')
            .update({ prescreen_start_nudge_result: result.ways.join('+') || 'unreached' })
            .eq('id', u.id);
         sent.push({ userId: u.id, username: u.username, nudge, ...result });
      } catch (err) {
         console.error('prescreenStartNudge: send failed', u.id, err instanceof Error ? err.message : err);
      }
   }

   if (opts.dry) return { ok: true, dry: true, daytime: isDaytimeManila(now), would };

   if (sent.length) {
      const chat = await out.adminChat(svc);
      if (chat) {
         const lines = sent.map((s) => {
            const how = s.ways.length ? s.ways.join(' + ') : '⚠️ could not reach them';
            return `• ${s.username ? `@${s.username}` : s.userId} — ${s.nudge === 1 ? '1st' : '2nd'} reminder (${how}${s.note ? `; ${s.note}` : ''})`;
         });
         await out.telegram(
            chat,
            ['✍️ Finish-your-pre-screening reminder sent (connected Facebook, no pre-screening yet):', ...lines].join('\n'),
            {
               aboutUserIds: sent.map((s) => s.userId)
            }
         ).catch((err: unknown) => console.error('prescreenStartNudge: telegram failed', err instanceof Error ? err.message : err));
      }
   }
   return { ok: true, sent: sent.length, people: sent.map((s) => ({ user_id: s.userId, nudge: s.nudge, ways: s.ways, note: s.note })) };
};
