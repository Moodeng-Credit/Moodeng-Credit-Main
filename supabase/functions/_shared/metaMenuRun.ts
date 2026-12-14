// The ☰ menu on our own app, the part that talks to the database and to Meta. See metaMenu.ts.
import { loadBorrowSteps, loadNextStep, loadPerson } from './botNextStep.ts';
import { saveBotLocale } from './messengerSupport.ts';
import { languageMessage, languageSavedText, type MenuAction, menuMessage, type OwnMenuMode, ownMenuMode } from './metaMenu.ts';
import { sendPageMessage, sendPageText } from './metaMessenger.ts';
import { sendMessengerMessage } from './sendpulse.ts';

// deno-lint-ignore no-explicit-any
type Svc = any;

export const readOwnMenuMode = async (svc: Svc): Promise<OwnMenuMode> => {
   const { data, error } = await svc.from('telegram_bot_settings').select('value').eq('key', 'messenger_own_menu').maybeSingle();
   return error ? 'off' : ownMenuMode((data as { value?: string } | null)?.value);
};

/** Does our app answer the menu for this person? (A typed "menu" asks this; a tap goes through runOwnMenu.) */
export const ownMenuAnswers = async (svc: Svc, psid: string): Promise<boolean> => {
   const mode = await readOwnMenuMode(svc);
   if (mode !== 'test') return mode === 'on';
   const { data } = await svc.rpc('messenger_inbound_route', { p_psid: psid });
   return (data as { is_test?: boolean } | null)?.is_test === true;
};

/**
 * Answers one menu button. `contactId` is the id the person is known under everywhere else (their SendPulse
 * contact id, or the PSID): the next-step and borrow answers are the same code SendPulse's flow calls.
 */
export const answerMenuTap = async (svc: Svc, action: MenuAction, psid: string, contactId: string): Promise<void> => {
   if (action === 'verify' || action === 'borrow') {
      const { reply } = action === 'verify' ? await loadNextStep(svc, contactId) : await loadBorrowSteps(svc, contactId);
      const [button, ...moreButtons] = reply.buttons;
      const imageUrl = (reply as { imageUrl?: string }).imageUrl;
      const card = button ? { title: reply.cardTitle, ...(imageUrl ? { imageUrl } : {}), button, moreButtons } : undefined;
      const sent = await sendMessengerMessage(contactId, { text: reply.text, card });
      if (!sent.ok) throw new Error(`send failed: ${sent.reason}`);
      return;
   }
   if (action === 'lang_en' || action === 'lang_fil') {
      const locale = action === 'lang_fil' ? 'fil' : 'en';
      await saveBotLocale(svc, contactId, locale);
      await sendPageText(svc, psid, languageSavedText(locale));
      const menu = await sendPageMessage(svc, psid, menuMessage(psid, locale), 'menu');
      if (!menu.ok) throw new Error(`send failed: ${menu.reason}`);
      return;
   }
   const { locale, firstName } = await loadPerson(svc, contactId);
   const body = action === 'language' ? languageMessage(psid, locale) : menuMessage(psid, locale, action === 'get_started' ? { name: firstName } : null);
   const sent = await sendPageMessage(svc, psid, body, `menu ${action}`);
   if (!sent.ok) throw new Error(`send failed: ${sent.reason}`);
};
