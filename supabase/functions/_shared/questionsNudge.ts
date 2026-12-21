// One Messenger message when our questions about a paper they sent are waiting on the website (George, 2026-12-18).
// Who, when and how often: public.paper_questions_to_tell (migration 20261218010000). Papers and answers stay on the
// website: the message only says what we need and opens it. Never while a team member is in that chat.
// Switch telegram_bot_settings.paper_questions_messenger: on | off (no row = off).
import { langOf, type Lang, teamStepIn } from './messengerIncomeDocReply.ts';
import { getMessengerContact, isInsideMessagingWindow, sendMessengerMessage } from './sendpulse.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;
type Item = { doc: string; user_id: string; psid: string; locale: string | null; market: string | null; question: string; count: number; token: string | null; files_only?: boolean };

const SITE = 'https://moodeng.app';
/** A team member wrote in the chat this recently: they are talking, we stay quiet. The next run looks again. */
const TEAM_QUIET_MS = 2 * 60 * 60 * 1000;

/** Where they answer: their own send link when we only need files, else Moodeng's home screen (PaperQuestionsCard). Pure. */
export const answerUrl = (token: string | null | undefined): string => (token && /^[0-9a-f]{24}$/.test(token) ? `${SITE}/send/${token}` : `${SITE}/dashboard`);

/** The message. `files`: we only need files; else there is a question to answer in words. Pure. */
export const nudgeText = (question: string, count: number, lang: Lang, url: string, files = true): string => {
   const more = count > 1;
   return {
      en: `Thank you for your papers 🙏 ${more ? `We have ${count} more things to ask. First:` : 'One more thing:'}\n\n${question}\n\nPlease ${files ? 'send it' : 'answer'} here, not in this chat 👉 ${url}`,
      // FIL: native check
      fil: `Salamat sa papers mo 🙏 ${more ? `May ${count} pa kaming kailangan. Una:` : 'May isa pa kaming kailangan:'}\n\n${question}\n\nDito mo ${files ? 'i-send' : 'sagutin'}, hindi sa chat 👉 ${url}`,
      // ID: native check
      id: `Terima kasih atas dokumenmu 🙏 ${more ? `Kami perlu ${count} hal lagi. Pertama:` : 'Kami perlu satu hal lagi:'}\n\n${question}\n\n${files ? 'Kirim' : 'Jawab'} di sini, bukan di chat 👉 ${url}`
   }[lang];
};

/** Would Messenger take it now? (they wrote to us in the last 24 hours) Only for the dry run: a send asks Messenger itself. */
const takes = async (psid: string): Promise<boolean> => isInsideMessagingWindow(await getMessengerContact(psid));
const senders = { send: sendMessengerMessage, teamStepIn, takes };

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
            would.push({ user: i.user_id, doc: i.doc, messenger_takes_it: await out.takes(i.psid), text: nudgeText(i.question, i.count, langOf(i.locale, i.market), url, i.files_only === true) });
         }
         return { on: on === true, would };
      }
      let sent = 0;
      for (const i of items) {
         if (await out.teamStepIn(svc, i.psid, new Date(Date.now() - TEAM_QUIET_MS).toISOString())) continue;
         // The try is saved first, so two runs never send it together. "Told" only when Messenger took it.
         const { data: mine } = await svc.from('income_documents').update({ questions_tried_at: new Date().toISOString() }).eq('id', i.doc).is('questions_told_at', null).select('id').maybeSingle();
         if (!mine) continue;
         const res = await out.send(i.psid, { text: nudgeText(i.question, i.count, langOf(i.locale, i.market), answerUrl(i.token), i.files_only === true) });
         if (res.ok) {
            sent++;
            const { error: toldError } = await svc.from('income_documents').update({ questions_told_at: new Date().toISOString() }).eq('id', i.doc);
            if (toldError) console.error('questions nudge: told not saved', toldError.message);
         } else console.error('questions nudge: not delivered', res.reason);
      }
      return { on: on === true, sent };
   } catch (err) {
      console.error('questions nudge failed', err instanceof Error ? err.message : err);
      return { on: false, error: true };
   }
};
