import { type SecondContactApp, secondContactLink, showSecondContact } from '@/lib/secondContact';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// "Which do you use most?" at the end of the loan request: the app and number a person typed. Read straight from their row
// (admins may read public.users), so admin_user_dossier stays as it is.

export interface SecondContactRow {
   second_contact_app: string | null;
   second_contact_number: string | null;
   second_contact_checked_at: string | null;
}

export interface SecondContactLine {
   label: string;
   value: string;
   href?: string;
   title?: string;
   note?: string;
}

const APP_NAME: Record<SecondContactApp, string> = { whatsapp: 'WhatsApp', viber: 'Viber' };

/** The line for the person page; null = never answered. */
export function secondContactLine(row: SecondContactRow | null): SecondContactLine | null {
   const app = row?.second_contact_app;
   if (app === 'none') return { label: 'Second contact', value: 'Uses neither WhatsApp nor Viber' };
   const digits = row?.second_contact_number;
   if ((app !== 'whatsapp' && app !== 'viber') || !digits) return null;
   return {
      label: `Second contact: ${APP_NAME[app]}`,
      value: showSecondContact(digits),
      href: secondContactLink(app, digits),
      title: row.second_contact_checked_at
         ? `A ${APP_NAME[app]} message from this number has reached us`
         : 'They typed this number in the loan request. Nobody has checked it.',
      note: row.second_contact_checked_at ? 'checked' : 'not checked yet'
   };
}

/** Null when they never answered, and when it can't be read (a server without the columns yet). */
export async function loadSecondContact(userId: string): Promise<SecondContactLine | null> {
   try {
      const { data, error } = await getSupabaseBrowserClient()
         .from('users')
         .select('second_contact_app, second_contact_number, second_contact_checked_at' as never)
         .eq('id', userId)
         .maybeSingle();
      if (error) throw error;
      return secondContactLine(data as unknown as SecondContactRow | null);
   } catch (err) {
      console.warn('second contact could not be read', err);
      return null;
   }
}
