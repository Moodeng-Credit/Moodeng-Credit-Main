import { useEffect, useMemo, useState } from 'react';

import { loadScreenCoverage } from '@/i18n/coverage';
import type { LocaleCode } from '@/i18n/translations';
import { loadWithRetry } from '@/lib/lazyPage';

type Translator = typeof import('@/i18n/localizeNode') & typeof import('@/i18n/phraseTranslation');

// The translations and the code that swaps the text on the page: a file of their own, fetched the first time someone
// reads the app in another language. English readers (most borrowers) never download it.
let translator: Translator | null = null;
const loadTranslator = async (): Promise<Translator> => {
   translator ??= await loadWithRetry(async () => {
      const [swap, phrases] = await Promise.all([import('@/i18n/localizeNode'), import('@/i18n/phraseTranslation')]);
      return { ...swap, ...phrases };
   });
   return translator;
};

export function LocalizationDomBridge({ locale }: { locale: LocaleCode }) {
   const [loaded, setLoaded] = useState<Translator | null>(translator);
   const [coverage, setCoverage] = useState<{ locale: LocaleCode; phrases: Record<string, string> } | null>(null);

   useEffect(() => {
      if (locale === 'en') return;
      let cancelled = false;
      // Each shows as soon as it is here. If one can't be fetched, the text stays in English.
      loadTranslator().then(
         (ready) => {
            if (!cancelled) setLoaded(ready);
         },
         () => undefined
      );
      loadScreenCoverage(locale).then(
         (phrases) => {
            if (!cancelled) setCoverage({ locale, phrases });
         },
         () => undefined
      );
      return () => {
         cancelled = true;
      };
   }, [locale]);

   const localeCoverage = coverage?.locale === locale ? coverage.phrases : undefined;
   const phraseMap = useMemo(() => loaded?.buildPhraseMap(locale, localeCoverage), [loaded, locale, localeCoverage]);

   useEffect(() => {
      // English from the start: nothing loaded, no text to change, so don't walk the page on every update. Choosing a
      // language runs this again; back in English after that, it keeps watching (a kept node may still hold a translation).
      if (typeof document === 'undefined' || !loaded || !phraseMap) return;
      const { localizeNode, LOCALIZED_ATTRIBUTES } = loaded;

      const localizeDocument = () => {
         if (document.body) {
            localizeNode(document.body, locale, phraseMap);
         }
      };

      localizeDocument();

      const observer = new MutationObserver((mutations) => {
         mutations.forEach((mutation) => {
            if (mutation.type === 'characterData') {
               localizeNode(mutation.target, locale, phraseMap);
               return;
            }

            if (mutation.type === 'attributes') {
               localizeNode(mutation.target, locale, phraseMap);
               return;
            }

            mutation.addedNodes.forEach((node) => {
               localizeNode(node, locale, phraseMap);
            });
         });
      });

      observer.observe(document.body, {
         attributeFilter: [...LOCALIZED_ATTRIBUTES],
         attributes: true,
         characterData: true,
         childList: true,
         subtree: true
      });

      return () => observer.disconnect();
   }, [locale, loaded, phraseMap]);

   return null;
}
