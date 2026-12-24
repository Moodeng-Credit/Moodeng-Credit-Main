// The two screens before the income questions and papers at sign-up (migration 20261224230000): what a first loan
// usually is ($15, 10% fee, $16.50 back), then a short agreement about the papers, signed with their full name.
// The server decides who sees them and owns the words, so what is saved is exactly what they read.
// Off, unknown, already signed or any failure = not asked: straight on to the papers, as before.
import { useCallback, useEffect, useRef, useState } from 'react';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export type DealLang = 'en' | 'fil';
export type Deal = { rate: number | null; text: Record<DealLang, string> };
export type DealSign = { ok: true } | { ok: false; problem: 'name' | 'other' };

/** A slow server never keeps them waiting on an empty screen. */
export const DEAL_WAIT_MS = 5_000;

/** Pure: the server's answer. Anything odd = not asked. */
export const readDeal = (raw: unknown): Deal | null => {
   const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
   const text = (o.text ?? {}) as Record<string, unknown>;
   if (o.needed !== true || typeof text.en !== 'string' || !text.en.trim()) return null;
   const rate = Number(o.rate);
   return {
      rate: rate >= 40 && rate <= 90 ? rate : null,
      text: { en: text.en, fil: typeof text.fil === 'string' && text.fil.trim() ? text.fil : text.en }
   };
};

export async function fetchDeal(): Promise<Deal | null> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc('first_loan_agreement_state' as never);
      return error ? null : readDeal(data);
   } catch {
      return null;
   }
}

export async function signDeal(name: string, lang: DealLang): Promise<DealSign> {
   try {
      const { data, error } = await getSupabaseBrowserClient().rpc(
         'first_loan_agreement_sign' as never,
         { p_name: name, p_lang: lang } as never
      );
      const o = (data ?? {}) as Record<string, unknown>;
      if (!error && o.ok === true) return { ok: true };
      return { ok: false, problem: !error && o.reason === 'name' ? 'name' : 'other' };
   } catch {
      return { ok: false, problem: 'other' };
   }
}

/**
 * Asked as soon as `wanted` (the start of the questions), so the answer is there before the papers. `deal`: undefined =
 * not known yet, null = nothing to ask. Too slow = null for this visit; it is asked again next time.
 */
export function useFirstLoanDeal(wanted: boolean, preview?: Deal | null) {
   const [deal, setDeal] = useState<Deal | null | undefined>(preview);
   const asked = useRef(false);
   useEffect(() => {
      if (!wanted || preview !== undefined || asked.current) return;
      asked.current = true;
      const slow = window.setTimeout(() => setDeal((d) => d ?? null), DEAL_WAIT_MS);
      void fetchDeal().then((d) => {
         window.clearTimeout(slow);
         // The slow answer already let them through: never pull the papers away from under them.
         setDeal((now) => (now === undefined ? d : now));
      });
   }, [wanted, preview]);
   const done = useCallback(() => setDeal(null), []);
   return { deal, done };
}
