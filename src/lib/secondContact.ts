import { formatPhPhone } from '@/lib/phoneAuth';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// "Which do you use most?": WhatsApp or Viber, and the number (George, 2026-12-30). A second way to reach someone, asked
// once at the end of a loan request. Typed, never proven here: it is not users.whatsapp_number, and it does not turn
// Viber reminders on. Database side: supabase/migrations/20261231010000_second_contact.sql.

export type SecondContactApp = 'whatsapp' | 'viber';

/** What the field starts with: nearly everyone here has a Philippine number. */
export const SECOND_CONTACT_START = '+63 ';

/**
 * The digits we save, or null while it is not a whole number. Reads 09…, 9…, +63 9…, +63 09… (the zero typed behind our
 * +63) and 00 63 9…; another country needs its own + and code. Same reading as save_my_second_contact, only stricter on
 * Philippine numbers: those must be a whole mobile number, so a missing digit is seen.
 */
export function secondContactDigits(raw: string): string | null {
   const international = /^\s*(\+|00)/.test(raw);
   let digits = raw.replace(/\D/g, '').replace(/^00/, '');
   if (/^09\d{9}$/.test(digits)) digits = `63${digits.slice(1)}`;
   else if (/^6309\d{9}$/.test(digits)) digits = `63${digits.slice(3)}`;
   else if (!international && /^9\d{9}$/.test(digits)) digits = `63${digits}`;
   if (digits.startsWith('63')) return /^639\d{9}$/.test(digits) ? digits : null;
   return international && /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

/** 639170000001 → "+63 917 000 0001"; another country's number stays in one piece. */
export const showSecondContact = (digits: string): string => formatPhPhone(`+${digits}`);

/** Opens a chat with that number in the app they named. */
export const secondContactLink = (app: SecondContactApp, digits: string): string =>
   app === 'whatsapp' ? `https://wa.me/${digits}` : `viber://chat?number=%2B${digits}`;

/** Is this person asked? The server decides (switch second_contact_question). */
export async function fetchSecondContactAsksMe(): Promise<boolean> {
   const { data, error } = await getSupabaseBrowserClient().rpc('second_contact_asks_me' as never);
   if (error) throw error;
   return (data as unknown) === true;
}

const SAVE_WAIT_MS = 6000;

/**
 * Saves the answer. Never throws and never takes longer than 6 seconds: the loan request goes on whatever happens here.
 * False = not saved (it is logged, without the number).
 */
export async function saveSecondContact(app: SecondContactApp | 'none', digits: string | null): Promise<boolean> {
   let timer: ReturnType<typeof setTimeout> | undefined;
   try {
      const late = new Promise<never>((_, reject) => {
         timer = setTimeout(() => reject(new Error('no answer in time')), SAVE_WAIT_MS);
      });
      const save = async () => getSupabaseBrowserClient().rpc('save_my_second_contact' as never, { p_app: app, p_number: digits } as never);
      const { data, error } = await Promise.race([save(), late]);
      if (error) throw error;
      if ((data as unknown) !== true) throw new Error('the server did not take it');
      return true;
   } catch (err) {
      console.error('save second contact failed, going on:', (err as { message?: string } | null)?.message ?? err);
      return false;
   } finally {
      clearTimeout(timer);
   }
}
