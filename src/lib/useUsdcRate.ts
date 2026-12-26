import { useEffect, useState } from 'react';

import { getSupabaseBrowserClient } from '@/lib/supabase/client';

type Currency = 'php' | 'usd' | 'eur';

/** Only when we have nothing better. Pesos: about the real rate on 2026-12-24 (it was 58.5, about 9% too low). */
export const FALLBACK_RATE: Record<Currency, number> = { php: 64, usd: 1, eur: 0.86 };

/* Pesos: our own daily rate (public.get_usd_php_rate). Each phone used to ask CoinGecko, and when that refused, Repay
   showed too few pesos for the loan. The last good answer stays on the phone, so a failed call shows that one, and the
   amount doesn't jump while the page opens. public/gcrypto-guide.html and pdax-guide.html read the same key. */
export const PHP_RATE_KEY = 'moodeng.phpRate';
export type PhpRate = { rate: number; rateOn: string };
const ASK_AGAIN_MS = 60 * 60_000;
const FRESH_MS = 4 * 24 * 60 * 60_000;

/** { rate, rateOn } or null for anything that can't be a peso rate. */
export function parsePhpRate(raw: unknown): PhpRate | null {
   const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
   if (typeof r.rate !== 'number' || !(r.rate >= 40 && r.rate <= 90)) return null;
   if (typeof r.rateOn !== 'string' || Number.isNaN(Date.parse(r.rateOn))) return null;
   return { rate: r.rate, rateOn: r.rateOn };
}

function rememberedPhpRate(): PhpRate | null {
   try {
      return parsePhpRate(JSON.parse(window.localStorage.getItem(PHP_RATE_KEY) ?? 'null'));
   } catch {
      return null;
   }
}

let asked: { at: number; answer: Promise<PhpRate | null> } | null = null;

/** One question for the whole page, asked again after an hour, or by the next screen when it failed. */
function askPhpRate(): Promise<PhpRate | null> {
   if (asked && Date.now() - asked.at < ASK_AGAIN_MS) return asked.answer;
   const answer = (async () => {
      const { data, error } = await getSupabaseBrowserClient().rpc('get_usd_php_rate');
      const rate = error ? null : parsePhpRate(data);
      if (!rate) throw new Error('no peso rate');
      try {
         window.localStorage.setItem(PHP_RATE_KEY, JSON.stringify(rate));
      } catch {
         // Storage blocked: the rate still works for this visit.
      }
      return rate;
   })().catch(() => {
      asked = null;
      return null;
   });
   asked = { at: Date.now(), answer };
   return answer;
}

/** For tests: forget what this page already asked. */
export const forgetPhpRateAsked = () => {
   asked = null;
};

type Rate = { value: number; live: boolean };

const fromPhp = (r: PhpRate | null): Rate =>
   r ? { value: r.rate, live: Date.now() - Date.parse(r.rateOn) < FRESH_MS } : { value: FALLBACK_RATE.php, live: false };
const startRate = (currency: Currency): Rate =>
   currency === 'php' ? fromPhp(rememberedPhpRate()) : { value: FALLBACK_RATE[currency], live: false };

/** What one USDC is worth. `live` = a rate from the last few days; false = an estimate. */
export function useUsdcRate(currency: Currency) {
   const [rate, setRate] = useState<Rate>(() => startRate(currency));
   useEffect(() => {
      let cancelled = false;
      setRate(startRate(currency));
      if (currency === 'php') {
         void askPhpRate().then((r) => {
            if (!cancelled && r) setRate(fromPhp(r));
         });
      } else {
         fetch(`https://api.coingecko.com/api/v3/simple/price?ids=usd-coin&vs_currencies=${currency}`)
            .then((r) => (r.ok ? r.json() : Promise.reject()))
            .then((d) => {
               const v = d?.['usd-coin']?.[currency];
               if (!cancelled && typeof v === 'number') setRate({ value: v, live: true });
            })
            .catch(() => {
               /* keep the fallback rate */
            });
      }
      return () => {
         cancelled = true;
      };
   }, [currency]);
   return rate;
}
