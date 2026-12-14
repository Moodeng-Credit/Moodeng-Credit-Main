import type { HelpLanguage, HelpText } from '@/lib/evidence/helpCards';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

// The loan form's GScore question (switch gscore_ask, migration 20261214190000): every Philippine borrower, new or
// returning, sends a screenshot of their GScore page or taps "I don't have a GScore" before a request goes out.
// Asked once, then again after 180 days (the database decides: public.gscore_ask_state).
//
// The screenshot goes through the dashboard's own send (cardSend.ts → check-loan-input evidence_card_read), so the
// SERVER reads it and writes the team's record; the phone never learns the number. Team only: no rule, limit or
// decision reads the answer.
//
// Anything unexpected (the RPC not deployed yet, a network error, still loading) reads as "don't ask", so this can
// never lock a borrower out.

export type GscoreAskState = { ask: boolean; why: 'never' | 'old' | null };
export const GSCORE_ASK_OFF: GscoreAskState = Object.freeze({ ask: false, why: null }) as GscoreAskState;

/** The database's answer → a state. Anything unexpected = don't ask. Pure. */
export function parseGscoreAsk(raw: unknown): GscoreAskState {
   if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return GSCORE_ASK_OFF;
   const r = raw as Record<string, unknown>;
   if (r.ask !== true) return GSCORE_ASK_OFF;
   return { ask: true, why: r.why === 'old' ? 'old' : 'never' };
}

export const fetchGscoreAsk = async (): Promise<GscoreAskState> => {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('gscore_ask_state' as never);
      return error ? GSCORE_ASK_OFF : parseGscoreAsk(data);
   } catch {
      return GSCORE_ASK_OFF;
   }
};

/** "I don't have a GScore" (none) or "three screenshots could not be read" (cant). Never throws. */
export async function answerGscoreAsk(answer: 'none' | 'cant'): Promise<boolean> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('gscore_ask_answer' as never, { p_answer: answer } as never);
      return !error && (data as { ok?: unknown } | null)?.ok === true;
   } catch {
      return false;
   }
}

/** Screenshots that could not be read before the form lets them go on without one. */
export const GSCORE_ASK_MAX_TRIES = 3;

const t = (en: string, fil: string): HelpText => ({ en, fil });

export const GSCORE_ASK_COPY = {
   title: t('One more thing: your GScore', 'Isa pa: ang GScore mo'), // FIL: native check
   titleOld: t('Send your latest GScore', 'Ipadala ang pinakabagong GScore mo'), // FIL: native check
   body: t(
      'A screenshot of your GScore page helps us approve you faster.',
      'Mas mabilis ka naming maa-approve kapag may screenshot ng GScore page mo.' // FIL: native check
   ),
   send: t('Send screenshot', 'Ipadala ang screenshot'), // FIL: native check
   none: t('I don’t have a GScore', 'Wala akong GScore'), // FIL: native check
   /** Under the example: what the screenshot must show. */
   mustShow: [
      t('The word GScore', 'Ang salitang GScore'), // FIL: native check
      t('Your score', 'Ang score mo'), // FIL: native check
      t('The whole page', 'Ang buong page') // FIL: native check
   ] as readonly HelpText[],
   wrong: t('Not your GCash home screen', 'Hindi ang GCash home screen mo'), // FIL: native check
   retry: t(
      'I can’t read it. Try again with the whole GScore page in the screenshot.',
      'Hindi ko ito mabasa. Subukan ulit, kita dapat ang buong GScore page sa screenshot.' // FIL: native check
   ),
   stuck: t(
      'We still can’t read it. That’s okay, show it to us in your call.',
      'Hindi pa rin namin mabasa. Okay lang, ipakita mo na lang sa call mo.' // FIL: native check
   ),
   goOn: t('Send my request', 'Ipadala ang request ko'), // FIL: native check
   noneFailed: t('Couldn’t save. Check your connection and try again.', 'Hindi na-save. I-check ang connection at subukan ulit.') // FIL: native check
} as const;

export type GscoreAskView = {
   /** ready = no try yet; retry = 1-2 tries that could not be read; stuck = 3 tries: they may go on without it. */
   stage: 'ready' | 'retry' | 'stuck';
   line: string | null;
};

/** What the step shows after `tries` screenshots that could not be read. Pure. */
export function gscoreAskView(tries: number, lang: HelpLanguage): GscoreAskView {
   if (tries >= GSCORE_ASK_MAX_TRIES) return { stage: 'stuck', line: GSCORE_ASK_COPY.stuck[lang] };
   if (tries > 0) return { stage: 'retry', line: GSCORE_ASK_COPY.retry[lang] };
   return { stage: 'ready', line: null };
}

/**
 * A reply the borrower can do nothing about (the switch went off, today's reads are used up, signed out): the form
 * lets the request go on instead of holding them. Pure.
 */
export const gscoreAskLetsThrough = (reason: string): boolean => ['off', 'limit', 'signed_out', 'bad_card', 'bad_request'].includes(reason);
