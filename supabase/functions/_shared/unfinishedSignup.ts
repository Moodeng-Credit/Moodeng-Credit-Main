// "Your sign-up is not finished yet": for people who sent us papers or answers, stopped before the end and may think they
// are only waiting for us (George, 2026-12-26: "it is not getting the user to get us the Maya or whatever it needs to be").
// Who, when, and what is missing: public.unfinished_signup_due (migration 20261226060000). This file writes the words and
// sends them: Messenger and push together; an email only when neither took it. Two per sign-up, never more.
// It names the one thing that is missing. It never says the sign-up will be approved.
// Runs from loan-access {"unfinished_signup": true}, every 10 minutes. Dry look, sends and saves nothing, works with the
// switch off: add "dry": true. SWITCH: telegram_bot_settings 'unfinished_signup_nudge' = on.
import { sendEmail } from './email.ts';
import { getAdminChatId, SITE_URL } from './loanAccess.ts';
import { teamStepIn } from './messengerIncomeDocReply.ts';
import { isPlaceholderEmail } from './placeholderEmail.ts';
import { sendPushToUser } from './pushDelivery.ts';
import { sendMessengerMessage } from './sendpulse.ts';
import { firstNameFor } from './signupNoPapers.ts';
import { statementApp } from './statementWords.ts';
import { sendTelegramMessage } from './telegram.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
type Lang = 'en' | 'fil';

export const UNFINISHED_URL = `${SITE_URL}/continue?via=unfinished`;
// A person on the team wrote in the chat this recently: they are on it, the next run looks again.
const TEAM_QUIET_MS = 2 * 3600_000;

export type Missing = {
   blocker?: string;
   answered?: number;
   total?: number;
   /** The money history step was opened and not finished. */
   history?: boolean;
   app?: string;
   /** First day we still need, "2026-11-27". */
   from?: string;
   /** All they put in that step was a different paper. */
   wrong_file?: boolean;
};
export type UnfinishedItem = {
   pre_screening_id: string;
   user_id: string;
   username: string | null;
   name: string | null;
   step: 1 | 2;
   psid: string | null;
   locale: string | null;
   email: string | null;
   quiet_minutes: number;
   missing: Missing;
};

const langOf = (locale: string | null): Lang => (locale === 'fil' ? 'fil' : 'en');

/** "Nov 27" from "2026-11-27". Null when it is not a date. Pure. */
export const dayText = (iso: string | undefined): string | null => {
   if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
   const at = Date.parse(`${iso}T00:00:00Z`);
   return Number.isNaN(at) ? null : new Date(at).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
};

/** The one thing that is missing, in a line, and why what they sent did not count. Pure. */
export const missingLine = (m: Missing, lang: Lang): string => {
   const fil = lang === 'fil';
   if (m.history) {
      const app = m.app && m.app !== 'other' ? statementApp(m.app) : null;
      const from = dayText(m.from);
      // FIL: native check
      const what = fil
         ? `Ang ${app ? `${app} history` : 'GCash, Maya o bank history'} mo${from ? ` mula ${from} hanggang ngayon` : ' sa huling 30 araw'}. I-screenshot ang buong listahan, hanggang dulo.`
         : `Your ${app ? `${app} history` : 'GCash, Maya or bank history'} ${from ? `from ${from} to today` : 'for the last 30 days'}. Screenshot the whole list, down to the end.`;
      const why = m.wrong_file
         ? fil
            ? ' Ibang papel ang na-send mo sa step na iyon, kaya kulang pa.' // FIL: native check
            : ' The file you added there was a different paper, so it is still missing.'
         : '';
      return what + why;
   }
   switch (m.blocker) {
      case 'videos_left':
         return fil ? 'Ang maikling video mo.' : 'Your short video.'; // FIL: native check
      case 'papers_left':
         return fil ? 'Isang photo o papel na hinihingi ng app.' : 'A photo or paper the app asks for.'; // FIL: native check
      case 'not_sent':
         return fil ? 'I-tap ang Send sa dulo.' : 'Tap Send at the end.'; // FIL: native check
      default:
         return fil ? 'Ang mga huling tanong sa app.' : 'The last questions in the app.'; // FIL: native check
   }
};

export const unfinishedText = (item: Pick<UnfinishedItem, 'name' | 'locale' | 'missing' | 'step'>) => {
   const lang = langOf(item.locale);
   const first = firstNameFor(item.name);
   const line = missingLine(item.missing, lang);
   if (lang === 'fil') {
      // FIL: native check
      return {
         title: 'Hindi pa tapos ang sign-up mo 📎',
         body: `${first ? `Hi ${first}! ` : ''}Hindi pa napapadala sa amin ang sign-up mo, kaya hindi pa ito matitingnan ng team.\n\nKulang pa:\n• ${line}\n\nNaka-save ang mga sagot mo. I-tap para ituloy.`,
         button: 'Ituloy'
      };
   }
   return {
      title: 'Your sign-up is not finished yet 📎',
      body: `${first ? `Hi ${first}! ` : ''}Your sign-up has not been sent to us yet, so our team can't look at it.\n\nStill missing:\n• ${line}\n\nYour answers are saved. Tap to continue.`,
      button: 'Continue'
   };
};

export const senders = { messenger: sendMessengerMessage, push: sendPushToUser, email: sendEmail, teamStepIn, telegram: sendTelegramMessage, adminChat: getAdminChatId };
export type Senders = typeof senders;

const tell = async (svc: Svc, item: UnfinishedItem, out: Senders): Promise<string[]> => {
   const lang = langOf(item.locale);
   const msg = unfinishedText(item);
   const url = `${UNFINISHED_URL}&lang=${lang}`;
   const ways: string[] = [];
   const attempt = async (name: string, run: () => Promise<boolean>) => {
      try {
         if (await run()) ways.push(name);
      } catch (err) {
         console.error(`unfinishedSignup: ${name} failed`, item.user_id, err instanceof Error ? err.message : err);
      }
   };
   if (item.psid) {
      await attempt('Messenger', async () => {
         const r = await out.messenger(item.psid as string, { text: `${msg.title}\n\n${msg.body}`, card: { title: msg.title, button: { title: msg.button, url } }, label: 'unfinished_signup' });
         return r.ok;
      });
   }
   await attempt('push', async () => {
      const r = await out.push(svc, item.user_id, () => ({ type: 'loan_access_decision', title: msg.title, body: missingLine(item.missing, lang), url, tag: 'unfinished-signup' }));
      return r.sent > 0;
   });
   const email = item.email?.trim() ?? '';
   if (!ways.length && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !isPlaceholderEmail(email)) {
      await attempt('email', async () => {
         await out.email(email, msg.title, `${msg.body}\n\n${msg.button}: ${url}\n\nThe Moodeng Credit team`);
         return true;
      });
   }
   return ways;
};

export const runUnfinishedSignup = async (svc: Svc, opts: { dry?: boolean } = {}, out: Senders = senders) => {
   const dry = opts.dry === true;
   const { data, error } = await svc.rpc('unfinished_signup_due', { p_dry: dry });
   if (error) {
      console.error('unfinishedSignup: due failed', error.message);
      return { ok: false, error: error.message };
   }
   const { on, items } = (data ?? { on: false, items: [] }) as { on: boolean; items: UnfinishedItem[] };
   if (dry) {
      return { ok: true, dry: true, on, would: items.map((i) => ({ user_id: i.user_id, step: i.step, quiet_minutes: i.quiet_minutes, missing: i.missing, text: unfinishedText(i) })) };
   }
   if (!on) return { ok: true, on: false, sent: 0 };

   const done: Array<{ user_id: string; step: number; ways: string[] }> = [];
   const lines: string[] = [];
   for (const item of items) {
      if (item.psid && (await out.teamStepIn(svc, item.psid, new Date(Date.now() - TEAM_QUIET_MS).toISOString()))) continue;
      // Saved first: the key is (sign-up, step), so two runs never send the same one twice.
      const { error: claimError } = await svc
         .from('unfinished_signup_nudges')
         .insert({ pre_screening_id: item.pre_screening_id, step: item.step, user_id: item.user_id, missing: item.missing });
      if (claimError) continue;
      const ways = await tell(svc, item, out);
      const { error: saveError } = await svc.from('unfinished_signup_nudges').update({ ways }).eq('pre_screening_id', item.pre_screening_id).eq('step', item.step);
      if (saveError) console.error('unfinishedSignup: ways not saved', saveError.message);
      done.push({ user_id: item.user_id, step: item.step, ways });
      lines.push(`• ${item.username ? `@${item.username}` : item.user_id}: ${missingLine(item.missing, 'en')} (${ways.length ? ways.join(' + ') : '⚠️ could not reach them'})`);
   }
   if (lines.length) {
      const chat = await out.adminChat(svc).catch(() => null);
      if (chat) {
         await out
            .telegram(chat, ['📎 Stopped before the end of sign-up. We told them what is missing:', ...lines].join('\n').slice(0, 3900), { aboutUserIds: done.map((d) => d.user_id) })
            .catch((err: unknown) => console.error('unfinishedSignup: telegram failed', err instanceof Error ? err.message : err));
      }
   }
   return { ok: true, on: true, sent: done.length, people: done };
};
