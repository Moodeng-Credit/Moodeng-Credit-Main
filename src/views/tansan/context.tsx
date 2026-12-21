// Which API the tansan screens talk to: the real one in the app, the mock in tests / the harness.

import { createContext, useContext, useEffect, useState } from 'react';

import { useOptionalLocalization } from '@/i18n/LocalizationProvider';
import { tansanApi } from '@/views/tansan/api';
import { tansanLangOf, tansanT } from '@/views/tansan/strings';
import type { TansanApi } from '@/views/tansan/types';

export const TansanApiContext = createContext<TansanApi>(tansanApi);
export const useTansanApi = () => useContext(TansanApiContext);

export function useTansanCopy() {
   const loc = useOptionalLocalization();
   const lang = tansanLangOf(loc?.locale);
   return { lang, t: tansanT(lang) };
}

export function useReducedMotion(): boolean {
   const q = '(prefers-reduced-motion: reduce)';
   const get = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(q).matches;
   const [rm, setRm] = useState(get);
   useEffect(() => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
      const m = window.matchMedia(q);
      const on = () => setRm(m.matches);
      m.addEventListener?.('change', on);
      return () => m.removeEventListener?.('change', on);
   }, []);
   return rm;
}
