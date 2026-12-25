// The three rules a partner signs before they get a code, and once before they see their page again (migration
// 20261226040000): never take a borrower's payment, never interview borrowers, never say you are Moodeng.
// The server decides who is asked and owns the words, so what is saved is exactly what they read.
import type { DealLang, DealSign } from '@/lib/firstLoanDeal';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export type PartnerRules = Record<DealLang, string>;

// PLAIN TEXT, and the same words live in the database (src/test/partnerRules.test.ts keeps the two equal): groups are
// split by one blank line, the first line of a group is its heading. No apostrophes (the text goes into SQL).
// FIL: native check
export const PARTNER_RULES_TEXT: PartnerRules = {
   en: [
      'My promise',
      'I never take a payment from a borrower. They pay only in their own account at moodeng.app',
      'I never do interviews or video calls with borrowers',
      'I never say that I am Moodeng',
      '',
      'If I break a rule',
      'I lose the money that is not paid to me yet',
      'My account is banned'
   ].join('\n'),
   fil: [
      'Ang pangako ko',
      'Hindi ako kukuha ng bayad mula sa borrower. Sa sarili nilang account lang sa moodeng.app sila magbabayad',
      'Hindi ako mag-iinterview o makikipag-video call sa mga borrower',
      'Hindi ko sasabihing ako ang Moodeng',
      '',
      'Kapag lumabag ako',
      'Mawawala ang perang hindi pa naibabayad sa akin',
      'Maba-ban ang account ko'
   ].join('\n')
};

/** Pure: the words from the server, in both languages; anything odd = the words above. */
export const readPartnerRules = (raw: unknown): PartnerRules => {
   const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
   const word = (lang: DealLang) => {
      const text = o[lang];
      return typeof text === 'string' && text.trim() ? text : PARTNER_RULES_TEXT[lang];
   };
   return { en: word('en'), fil: word('fil') };
};

/** The rules when this person still has to sign them, else null (signed, or the switch is off). */
export async function fetchPartnerRules(): Promise<PartnerRules | null> {
   const { data, error } = await getSupabaseBrowserClient().rpc('partner_rules_state' as never);
   if (error) throw error;
   const o = (data ?? {}) as Record<string, unknown>;
   return o.needed === true ? readPartnerRules(o.text) : null;
}

export async function signPartnerRules(name: string, lang: DealLang): Promise<DealSign> {
   const { data, error } = await getSupabaseBrowserClient().rpc('partner_rules_sign' as never, { p_name: name, p_lang: lang } as never);
   const o = (data ?? {}) as Record<string, unknown>;
   if (!error && o.ok === true) return { ok: true };
   return { ok: false, problem: !error && o.reason === 'name' ? 'name' : 'other' };
}
