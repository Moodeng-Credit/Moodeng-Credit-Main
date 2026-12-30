// The ☰ menu on our own app, the part that talks to the database and to Meta. See metaMenu.ts.
import { loadBorrowSteps, loadNextStep, loadPerson } from './botNextStep.ts';
import { saveBotLocale } from './messengerSupport.ts';
import { languageContent, languageSavedText, type MenuAction, menuContent, type OwnMenuMode, ownMenuMode } from './metaMenu.ts';
import { sendMessengerMessage } from './sendpulse.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export const readOwnMenuMode = async (svc: Svc): Promise<OwnMenuMode> => {
   const { data, error } = await svc.from('telegram_bot_settings').select('value').eq('key', 'messenger_own_menu').maybeSingle();
   return error ? 'off' : ownMenuMode((data as { value?: string } | null)?.value);
};

/** Does our app answer the menu for this person? `contactId` is the id on their account (users.messenger_psid). */
export const ownMenuAnswers = async (svc: Svc, contactId: string): Promise<boolean> => {
   const mode = await readOwnMenuMode(svc);
   if (mode !== 'test') return mode === 'on';
   const { data } = await svc.from('users').select('is_test').eq('messenger_psid', contactId);
   const rows = (data ?? []) as { is_test: boolean | null }[];
   return rows.length > 0 && rows.every((r) => r.is_test === true);
};

/**
 * Answers one menu entry. `contactId` is the id the person is known under everywhere else (their SendPulse
 * contact id, or the PSID), so every answer goes out the way any other message does. The next-step and borrow
 * answers are the same code SendPulse's flow called.
 */
export const answerMenuTap = async (svc: Svc, action: MenuAction, contactId: string): Promise<void> => {
   const send = async (content: Parameters<typeof sendMessengerMessage>[1]) => {
      const sent = await sendMessengerMessage(contactId, { ...content, answers: true });
      if (!sent.ok) throw new Error(`send failed: ${sent.reason}`);
   };
   if (action === 'verify' || action === 'borrow') {
      const { reply } = action === 'verify' ? await loadNextStep(svc, contactId) : await loadBorrowSteps(svc, contactId);
      const [button, ...moreButtons] = reply.buttons;
      const imageUrl = (reply as { imageUrl?: string }).imageUrl;
      const card = button ? { title: reply.cardTitle, ...(imageUrl ? { imageUrl } : {}), button, moreButtons } : undefined;
      return send({ text: reply.text, card });
   }
   if (action === 'lang_en' || action === 'lang_fil') {
      const locale = action === 'lang_fil' ? 'fil' : 'en';
      await saveBotLocale(svc, contactId, locale);
      const menu = menuContent(locale);
      return send({ text: `${languageSavedText(locale)}\n\n${menu.text}`, quickReplies: menu.quickReplies });
   }
   const { locale, firstName } = await loadPerson(svc, contactId);
   return send(action === 'language' ? languageContent(locale) : menuContent(locale, action === 'get_started' ? { name: firstName } : null));
};
