// One Messenger message when our questions about a paper they sent are waiting on the website (George, 2026-12-18).
// Who, when and how often: public.paper_questions_to_tell (migrations 20261218010000, 20261224220000). Papers and answers stay on the
// website: the message only says what we need and opens it. Never while a team member is in that chat, and never about something
// that was settled in the chat already (settledInChat.ts, George 2026-12-28).
// Switch telegram_bot_settings.paper_questions_messenger: on | off (no row = off).
import { langOf, type Lang, teamStepIn } from './messengerIncomeDocReply.ts';
import { getMessengerContact, isInsideMessagingWindow, sendMessengerMessage } from './sendpulse.ts';
import { type OpenQuestion, saveSettled, settledInChat } from './settledInChat.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
type Item = { doc: string; user_id: string; psid: string; locale: string | null; market: string | null; question: string; count: number; token: string | null; files_only?: boolean; request?: boolean; open?: OpenQuestion[] };

const SITE = 'https://moodeng.app';
/** A team member wrote in the chat this recently: they are talking, we stay quiet. The next run looks again. */
const TEAM_QUIET_MS = 2 * 60 * 60 * 1000;
/** The same wait as in paper_questions_to_tell, a little shorter so the clock of either side never blocks it. */
const TRY_AGAIN_MS = 2.5 * 60 * 60 * 1000;
/** Reading a chat takes a while: after this long no new person is started, the next run goes on. */
const RUN_MS = 90_000;

/** Where they answer: their own send link when we only need files, else Moodeng's home screen (PaperQuestionsCard). Pure. */
export const answerUrl = (token: string | null | undefined): string => (token && /^[0-9a-f]{24}$/.test(token) ? `${SITE}/send/${token}` : `${SITE}/dashboard`);

/**
 * The message: it isn't complete, what is missing, and back to the app (George, 2026-12-24). `request`: they have a loan
 * request waiting (called "your request", as on the card); else it is about their papers only. `files`: we only need files; else there is a question to answer in
 * words. Pure.
 */
export const nudgeText = (question: string, count: number, lang: Lang, url: string, files = true, request = false): string => {
   const more = count > 1;
   return {
      en: `Your ${request ? 'request isn’t' : 'papers aren’t'} complete yet. We still need ${more ? `${count} things from you. First:` : 'one thing from you:'}\n\n${question}\n\nPlease go back to the Moodeng app and ${files ? 'send it' : 'answer'} there, not in this chat 👉 ${url}`,
      // FIL: native check
      fil: `Hindi pa kumpleto ang ${request ? 'request' : 'papers'} mo. May ${more ? `${count} pa kaming kailangan. Una:` : 'isa pa kaming kailangan:'}\n\n${question}\n\nBumalik sa Moodeng app at doon ${files ? 'i-send' : 'sumagot'}, hindi dito sa chat 👉 ${url}`,
      // ID: native check
      id: `${request ? 'Permintaanmu' : 'Dokumenmu'} belum lengkap. Kami masih perlu ${more ? `${count} hal. Pertama:` : 'satu hal:'}\n\n${question}\n\nKembali ke aplikasi Moodeng dan ${files ? 'kirim' : 'jawab'} di sana, bukan di chat ini 👉 ${url}`
   }[lang];
};

/** Would Messenger take it now? (they wrote to us in the last 24 hours) Only for the dry run: a send asks Messenger itself. */
const takes = async (psid: string): Promise<boolean> => isInsideMessagingWindow(await getMessengerContact(psid));
const senders = { send: sendMessengerMessage, teamStepIn, takes, settled: settledInChat };

/** The 15-minute run. dry: who would get it and the words, nothing sent or saved, switch on or off. Never throws. */
export const tellAboutQuestions = async (svc: Svc, opts: { dry?: boolean } = {}, out = senders) => {
   try {
      const dry = opts.dry === true;
      const { data, error } = await svc.rpc('paper_questions_to_tell', { p_dry: dry });
      if (error) throw new Error(error.message);
      const { on, items = [] } = (data ?? {}) as { on?: boolean; items?: Item[] };
      if (dry) {
         const would = [];
         for (const i of items) {
            const url = i.files_only ? `${SITE}/send/…` : answerUrl(null);
            const settled = await out.settled(svc, i.psid, i.open ?? [], i.doc).catch(() => 'chat not readable: nothing would go out');
            would.push({ user: i.user_id, doc: i.doc, messenger_takes_it: await out.takes(i.psid), settled, text: nudgeText(i.question, i.count, langOf(i.locale, i.market), url, i.files_only === true, i.request === true) });
         }
         return { on: on === true, would };
      }
      let sent = 0;
      let settledCount = 0;
      const started = Date.now();
      const teamIn = (psid: string) => out.teamStepIn(svc, psid, new Date(Date.now() - TEAM_QUIET_MS).toISOString());
      for (const i of items) {
         if (Date.now() - started > RUN_MS) break;
         if (await teamIn(i.psid)) continue;
         // The try is saved first, so two runs never send it together. "Told" only when Messenger took it. Told before = told
         // about an earlier round: paper_questions_to_tell only gives it again when something new was asked since.
         const now = new Date();
         const free = `questions_tried_at.is.null,questions_tried_at.lt.${new Date(now.getTime() - TRY_AGAIN_MS).toISOString()}`;
         const { data: mine } = await svc.from('income_documents').update({ questions_tried_at: now.toISOString() }).eq('id', i.doc).or(free).select('id').maybeSingle();
         if (!mine) continue;
         // Settled in the chat already? Can't tell = nothing goes out, and it looks again in 3 hours.
         let settled;
         try {
            settled = await out.settled(svc, i.psid, i.open ?? [], i.doc);
         } catch (err) {
            console.error('questions nudge: chat not read', err instanceof Error ? err.message.slice(0, 120) : 'error');
            continue;
         }
         if (settled.length) {
            // What is left is asked at the next run, in words that fit what is left.
            if (await saveSettled(svc, i.doc, i.user_id, settled)) {
               settledCount += settled.length;
               await svc.from('income_documents').update({ questions_tried_at: null }).eq('id', i.doc);
            }
            continue;
         }
         // Somebody of the team may have started to write while we read.
         if (await teamIn(i.psid)) continue;
         const res = await out.send(i.psid, { text: nudgeText(i.question, i.count, langOf(i.locale, i.market), answerUrl(i.token), i.files_only === true, i.request === true), label: 'questions_nudge' });
         if (res.ok) {
            sent++;
            const { error: toldError } = await svc.from('income_documents').update({ questions_told_at: new Date().toISOString() }).eq('id', i.doc);
            if (toldError) console.error('questions nudge: told not saved', toldError.message);
         } else console.error('questions nudge: not delivered', res.reason);
      }
      return { on: on === true, sent, settled: settledCount };
   } catch (err) {
      console.error('questions nudge failed', err instanceof Error ? err.message : err);
      return { on: false, error: true };
   }
};
