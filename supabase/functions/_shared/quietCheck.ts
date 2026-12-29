// The check on quiet applications, every 30 minutes in the daytime (George, 2026-12-27: "an automatic checker every 30
// minutes for if there's no answers or there's like a void of time where nothing is going on ... prompt them to answer or get
// it finished", "if they are just ignoring us after x amount of time, we have to tell them we are going to close their
// application"). Only people we have not said yes or no to, and only while the next move is theirs.
//
//   ask     3 hours quiet: what is still open, in the words of their own Home card (personUpdate.ts). Once more a day later.
//   call    12 hours quiet, and most of their papers are here: "let us finish it together on a call". On the call we tell
//           them what is still missing (George, 2026-12-28). Once. A yes for a call only: public.quiet_call_ready.
//   help    3 days quiet: "what stopped you?" (George, 2026-12-28: "If it's 3 or 4 days old, just reply to them. Why haven't they
//           finished? If there's anything we can do to help them"). Once, and no list of papers a second time. Saved as an ask.
//   warn    5 days quiet: "we will pause your application on <day>".
//   pause   on that day, about 7 days quiet. Not a no: it ends by itself with the next thing they do.
//   lost    no way of ours reaches them (their chat is closed, no email, no app notifications): never warned, never paused.
//           The team is told, once.
//
// This file: which one is due, and the words. Pure. Who, and what stops us: public.quiet_rows. Sending: quietCheckRun.ts.
// FIL: native check
import type { UpdateText } from './personUpdate.ts';

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const MANILA = 8 * HOUR;

export const ASK_AFTER_MS = 3 * HOUR;
/** Quiet, and nothing from us either, for this long: then the call. */
export const CALL_AFTER_MS = 12 * HOUR;
/** Never two reminders of ours (any kind, any way) closer than this. */
export const DAILY_MS = 20 * HOUR;
/** Somebody of the team wrote to them by hand: that counts like a reminder (George, 2026-12-27). quiet_rows has the same 20 hours. */
export const TEAM_HOLD_MS = 20 * HOUR;
export const MAX_ASKS = 2;
/** Someone who comes back for a moment every day still gets at most this many in 14 days. */
export const MAX_ASKS_14_DAYS = 4;
/** From here on we ask what stopped them, once, in place of the reminder. */
export const HELP_AFTER_MS = 3 * DAY;
export const WARN_AFTER_MS = 5 * DAY;
/** The days they had to answer count from our first reminder too: not from a time when they waited for us. */
export const WARN_AFTER_ASK_MS = 4 * DAY;
export const WARN_GAP_MS = 44 * HOUR;
export const PAUSE_AFTER_MS = 7 * DAY;
export const PAUSE_NOTICE_MS = 2 * DAY;
/** Our own cut-off for Messenger's 24 hours, as in prescreenStartNudge.ts. */
export const CHAT_OPEN_MS = 23 * HOUR;
/** Up to here a person of the team can still answer in the chat (Facebook's 7 days, an hour kept free). */
export const TEAM_CHAT_MS = 7 * DAY - HOUR;
export const MAX_FAILS = 2;

/** The steps of their Home card where the next move is theirs, before our yes or no. */
export const THEIR_STEPS = new Set(['start_interview', 'finish_interview', 'answer', 'answer_chat']);

/**
 * Graded, no yes or no from us yet (person_stage): the wait is ours, also when their card still names a paper. The call
 * offer and the reminder that names what is theirs may go out; never "what stopped you", a warning, a pause or "lost".
 */
const OUR_STAGE = 'decision';

export type QuietRow = {
   user_id: string;
   name: string | null;
   username: string | null;
   contact_id: string | null;
   stage: string | null;
   act_at: string;
   wrote_at: string | null;
   out_at: string | null;
   told_at: string | null;
   asks: number;
   asked_first: string | null;
   own_asks: number;
   fails: number;
   lost: boolean;
   warned_at: string | null;
   pause_on: string | null;
   paused_id: string | null;
   paused_at: string | null;
   chat_read: boolean;
   skip: string | null;
   /** Most of their papers are here: what is still missing (public.quiet_call_ready). Filled in by quietCall.ts. */
   call_missing?: string[] | null;
};
export type QuietKind = 'ask' | 'help' | 'call' | 'warn' | 'pause' | 'lost';
export type Due = { kind: QuietKind; why?: undefined } | { kind: null; why: string };

const no = (why: string): Due => ({ kind: null, why });
const since = (iso: string | null, now: number) => (iso ? now - Date.parse(iso) : Infinity);

/** 09:00 in Manila on that day. Pure. */
export const nineOn = (day: string): number => Date.parse(`${day}T09:00:00+08:00`);

/** The day we name in the warning: 7 days quiet, and two full days after the warning at the least. Pure. */
export const pauseDay = (actAt: string, now: number): string => {
   const at = Math.max(Date.parse(actAt) + PAUSE_AFTER_MS, now + PAUSE_NOTICE_MS);
   // The pause runs from 09:00: a later hour moves it to the next morning.
   return new Date(at + MANILA + 15 * HOUR).toISOString().slice(0, 10);
};

/** What is due for them now. `reach` = is there any way to them at this moment. Pure. */
export const quietDue = (r: QuietRow, now: number, reach: boolean): Due => {
   if (r.skip) return no(r.skip);
   if (r.paused_id) return no('paused');
   const quiet = since(r.act_at, now);
   if (quiet < ASK_AFTER_MS || since(r.out_at, now) < ASK_AFTER_MS) return no('not_quiet_yet');
   const ours = r.stage === OUR_STAGE;
   if (r.warned_at && r.pause_on) {
      if (ours) return no('our_turn');
      if (now < nineOn(r.pause_on) || since(r.warned_at, now) < PAUSE_NOTICE_MS) return no('warned');
      if (since(r.told_at, now) < DAILY_MS) return no('told_lately');
      // They wrote something our reader has not seen: maybe the answer.
      return r.chat_read ? { kind: 'pause' } : no('chat_not_read');
   }
   if (r.lost) return no('lost');
   if (r.call_missing?.length && quiet >= CALL_AFTER_MS && since(r.told_at, now) >= CALL_AFTER_MS && reach && r.fails < MAX_FAILS)
      return r.chat_read ? { kind: 'call' } : no('chat_not_read');
   if (since(r.told_at, now) < DAILY_MS) return no('told_lately');
   // They wait for our yes or no too: the reminder that names what is theirs (their card says so, quietCheckRun), at most
   // MAX_ASKS times. Nothing after it: no "what stopped you", no warning, no pause, not "lost".
   if (ours) return r.asks < MAX_ASKS && r.own_asks < MAX_ASKS_14_DAYS && reach && r.fails < MAX_FAILS ? { kind: 'ask' } : no('our_turn');
   const late = r.asks >= 1 && quiet >= WARN_AFTER_MS && since(r.asked_first, now) >= WARN_AFTER_ASK_MS;
   if (late && since(r.told_at, now) < WARN_GAP_MS) return no('told_lately');
   if (late && !r.chat_read) return no('chat_not_read');
   // Something of ours went out after their third quiet day: that was the question.
   const help = !late && quiet >= HELP_AFTER_MS;
   const helped = r.told_at !== null && Date.parse(r.told_at) >= Date.parse(r.act_at) + HELP_AFTER_MS;
   if (help ? helped : !late && r.asks >= MAX_ASKS) return no('asked');
   if (!late && r.own_asks >= MAX_ASKS_14_DAYS) return no('asked_enough');
   if (!reach || r.fails >= MAX_FAILS) return { kind: 'lost' };
   return { kind: late ? 'warn' : help ? 'help' : 'ask' };
};

// ── the words ──

const dayWords = (day: string, lang: 'en' | 'fil') =>
   new Intl.DateTimeFormat(lang === 'fil' ? 'fil-PH' : 'en-US', {
      timeZone: 'Asia/Manila',
      weekday: 'long',
      month: 'long',
      day: 'numeric'
   }).format(new Date(`${day}T12:00:00+08:00`));

/** The lines of their update that say what is theirs to do: the step, and each thing by name. Pure. */
export const openLines = (w: UpdateText): string[] => w.text.split('\n').filter((l) => l.startsWith('👉') || l.startsWith('• '));

/** The booking page (CONNECT_URL in loanAccess.ts). */
export const CALL_PATH = '/onboarding/connect';

export type QuietText = { title: string; text: string; short: string; button: { title: string; path: string } | null };

/** The message. `ask` = the update of personUpdate.ts, word for word. `pauseOn` = the day of a warning. Pure. */
export const quietText = (kind: Exclude<QuietKind, 'lost'>, w: UpdateText, first: string | null, pauseOn: string | null): QuietText => {
   if (kind === 'ask') return { title: w.title, text: w.text, short: w.short, button: w.button };
   const fil = w.lang === 'fil';
   const hi = first ? `Hi ${first}!` : 'Hi!';
   if (kind === 'call')
      return fil
         ? {
              title: 'Tapusin natin ito sa isang maikling call',
              text: [
                 `${hi} Malapit mo nang matapos ang application mo. Tapusin natin ito nang magkasama sa isang 15 minutong video call.`,
                 'Sa call, sasabihin namin kung ano na lang ang kulang, at puwede mong itanong ang kahit ano.',
                 'Pumili ng oras na kaya mo. May 3 maikling tanong muna sa camera, tapos lalabas ang calendar.'
              ].join('\n\n'),
              short: 'Malapit ka nang matapos. Pumili ng oras para sa maikling video call at tutulungan ka namin sa natitira.',
              button: { title: 'Pumili ng oras', path: CALL_PATH }
           }
         : {
              title: 'Let us finish it together on a short call',
              text: [
                 `${hi} You are almost done with your application. Let us finish it together on a 15-minute video call.`,
                 'On the call we tell you exactly what is still missing, and you can ask us anything.',
                 'Pick a time that fits you. You will see 3 short camera questions first, then the calendar.'
              ].join('\n\n'),
              short: 'You are almost done. Pick a time for a short video call and we will help you with the rest.',
              button: { title: 'Pick a time', path: CALL_PATH }
           };
   const button = w.button ? { title: fil ? 'Ituloy' : 'Continue', path: w.button.path } : null;
   if (kind === 'help')
      return fil
         ? {
              title: 'Ano ang pumigil sa iyo?',
              text: [
                 `${hi} Hindi pa tapos ang application mo, at gusto ka naming tulungan.`,
                 'Ano ang nangyari? May hindi ba gumana, may hindi malinaw, o may papel na mahirap kunin? O nagbago na ang isip mo? Okay lang din iyon.',
                 'Mag-reply lang dito sa sarili mong salita.'
              ].join('\n\n'),
              short: 'Hindi pa tapos ang application mo. May hindi ba gumana o hindi malinaw? Sabihin mo sa amin at tutulungan ka namin.',
              button
           }
         : {
              title: 'What stopped you?',
              text: [
                 `${hi} Your application is not finished yet, and we would like to help.`,
                 'What happened? Did something not work, was something not clear, or is a paper hard to get? Or did you change your mind? That is okay too.',
                 'Just reply here in your own words.'
              ].join('\n\n'),
              short: 'Your application is not finished yet. Did something not work, or was it not clear? Tell us and we will help.',
              button
           };
   if (kind === 'warn') {
      const day = pauseOn ? dayWords(pauseOn, w.lang) : '';
      return fil
         ? {
              title: 'Gusto mo pa bang tapusin ang Moodeng application mo?',
              text: [
                 `${hi} Nag-message kami sa iyo pero wala pa kaming natatanggap na sagot.`,
                 openLines(w).join('\n'),
                 `Kapag wala pa ring sagot, ipo-pause namin ang application mo sa ${day}. Hindi ito rejection: puwede mo itong ituloy kahit kailan.`,
                 'May hindi malinaw? Mag-reply lang dito at tutulungan ka namin.'
              ].join('\n\n'),
              short: `Ipo-pause namin ang application mo sa ${day}. Gusto mo pa bang tapusin ito?`,
              button
           }
         : {
              title: 'Do you still want to finish your Moodeng application?',
              text: [
                 `${hi} We wrote to you and have not heard back.`,
                 openLines(w).join('\n'),
                 `If we still hear nothing, we will pause your application on ${day}. That is not a no: you can continue any time.`,
                 'Stuck on something? Just reply here and we will help.'
              ].join('\n\n'),
              short: `We will pause your application on ${day}. Do you still want to finish it?`,
              button
           };
   }
   return fil
      ? {
           title: 'Naka-pause na ang Moodeng application mo',
           text: [
              `${hi} Naka-pause muna ang application mo dahil wala kaming natanggap na sagot. Hindi ito rejection, at hindi ka na namin padadalhan ng reminders tungkol dito.`,
              'Handa ka na ulit? Buksan mo lang ang Moodeng o mag-message sa amin, at tuloy na ulit ang application mo.'
           ].join('\n\n'),
           short: 'Hindi ito rejection. Buksan ang Moodeng kapag handa ka na, at tuloy na ulit ito.',
           button: button ?? { title: 'Ituloy', path: '/continue?via=update' }
        }
      : {
           title: 'Your Moodeng application is paused',
           text: [
              `${hi} We paused your application because we have not heard from you. This is not a no, and we will not send you more reminders about it.`,
              'Ready again? Just open Moodeng or write to us, and your application continues.'
           ].join('\n\n'),
           short: 'This is not a no. Open Moodeng when you are ready, and it continues.',
           button: button ?? { title: 'Continue', path: '/continue?via=update' }
        };
};

/** {{2}} of the WhatsApp template: one line (Meta refuses new lines). Pure. */
export const quietWhatsApp = (kind: Exclude<QuietKind, 'lost'>, t: QuietText, url: string): string =>
   `${kind === 'ask' ? '' : `${t.title.replace(/[.?!]?$/, (end) => end || '.')} `}${t.short} ${url}`.replace(/\s+/g, ' ').trim();

// ── the post for the team ──

export type TeamLine = {
   kind: 'warn' | 'pause' | 'lost' | 'back' | 'call';
   /** call: what they still have to send. */
   missing?: string[] | null;
   userId?: string;
   who: string;
   ways?: string[];
   pauseOn?: string | null;
   wroteAt?: string | null;
};
const MAX_LINES = 12;
const when = (at: number) =>
   new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Bangkok',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
   }).format(at);
const HEADS: Record<TeamLine['kind'], string> = {
   back: '👋 Back again, the pause ended:',
   call: '📞 Most papers are in, then 12 hours quiet. We offered them a call. Tell them on the call what is still missing. The yes is for a call only:',
   pause: '⏸ Paused: we warned them and heard nothing. Not rejected, it opens again when they come back:',
   warn: '⏰ Quiet for 5 days. We told them we will pause it:',
   lost: '📵 Quiet, and our automatic messages cannot reach them (chat closed, no email, no app notifications). Only you can write to them:'
};

/** One post per run, nothing to tell = null. Reminders are not in it: their page shows them. Pure. */
export const teamPost = (lines: TeamLine[], now: number): string | null => {
   if (!lines.length) return null;
   const parts = (['call', 'back', 'pause', 'warn', 'lost'] as const).flatMap((kind) => {
      const mine = lines.filter((l) => l.kind === kind);
      if (!mine.length) return [];
      const rows = mine.slice(0, MAX_LINES).map((l) => {
         if (kind === 'call')
            return `• ${l.who}: still missing ${(l.missing ?? []).join(' and ')}${l.ways?.length ? ` (${l.ways.join(' + ')})` : ' (this message did not reach them)'}${l.userId ? `\n  https://moodeng.app/admin/user/${l.userId}` : ''}`;
         if (kind === 'warn') return `• ${l.who}: on ${l.pauseOn ? dayWords(l.pauseOn, 'en') : '?'} (${(l.ways ?? []).join(' + ')})`;
         if (kind === 'pause') return `• ${l.who}${l.ways?.length ? '' : ' (this last message did not reach them)'}`;
         if (kind === 'lost') {
            const until = l.wroteAt ? Date.parse(l.wroteAt) + TEAM_CHAT_MS : NaN;
            return `• ${l.who}: ${until > now ? `until ${when(until)}, "Send an update" on Stuck people` : 'the 7 days for a reply on Messenger are over'}`;
         }
         return `• ${l.who}`;
      });
      return [[HEADS[kind], ...rows, ...(mine.length > MAX_LINES ? [`• and ${mine.length - MAX_LINES} more`] : [])].join('\n')];
   });
   return parts.join('\n\n');
};
