import { useEffect, useMemo, useState } from 'react';

import { loadScreenCoverage } from '@/i18n/coverage';
import { buildPhraseMap, getTranslation, translateKnownPhrases } from '@/i18n/phraseTranslation';
import type { LocaleCode } from '@/i18n/translations';

const textOriginals = new WeakMap<Text, string>();
const attributeOriginals = new WeakMap<Element, Map<string, string>>();
const translatedTextNodes = new WeakSet<Text>();
// What we last wrote into each text node. If the node now holds something else, React put new text
// there (a reused node, e.g. the next guide card's title) and that new text is the original.
const textWritten = new WeakMap<Text, string>();
// Whether this page load has written any translation yet. Until then there is nothing to put back in English.
let hasTranslated = false;
const LOCALIZED_ATTRIBUTES = ['aria-label', 'title', 'alt', 'placeholder'] as const;

function localizeTextNode(node: Text, locale: LocaleCode, phraseMap: Map<string, string>) {
   const currentValue = node.nodeValue ?? '';

   const stillOurs = translatedTextNodes.has(node) && textWritten.get(node) === currentValue;

   if (locale === 'en') {
      const originalValue = textOriginals.get(node);
      if (stillOurs && originalValue && currentValue !== originalValue) {
         node.nodeValue = originalValue;
      }
      translatedTextNodes.delete(node);
      return;
   }

   const originalValue = stillOurs ? (textOriginals.get(node) ?? currentValue) : currentValue;
   if (!stillOurs) translatedTextNodes.delete(node);
   const translatedValue = getTranslation(phraseMap, originalValue) ?? translateKnownPhrases(phraseMap, originalValue);
   if (!translatedValue) return;

   const leadingWhitespace = originalValue.match(/^\s*/)?.[0] ?? '';
   const trailingWhitespace = originalValue.match(/\s*$/)?.[0] ?? '';
   const nextValue = `${leadingWhitespace}${translatedValue}${trailingWhitespace}`;

   if (currentValue !== nextValue) {
      textOriginals.set(node, originalValue);
      translatedTextNodes.add(node);
      textWritten.set(node, nextValue);
      hasTranslated = true;
      node.nodeValue = nextValue;
   }
}

function localizeElementAttributes(element: Element, locale: LocaleCode, phraseMap: Map<string, string>) {
   LOCALIZED_ATTRIBUTES.forEach((attributeName) => {
      const currentValue = element.getAttribute(attributeName);
      if (!currentValue) return;

      if (locale === 'en') {
         const originalValue = attributeOriginals.get(element)?.get(attributeName);
         if (originalValue && currentValue !== originalValue) {
            element.setAttribute(attributeName, originalValue);
         }
         attributeOriginals.get(element)?.delete(attributeName);
         return;
      }

      const originalValue = attributeOriginals.get(element)?.get(attributeName) ?? currentValue;
      const translatedValue = getTranslation(phraseMap, originalValue);
      if (translatedValue && currentValue !== translatedValue) {
         let originalAttributes = attributeOriginals.get(element);
         if (!originalAttributes) {
            originalAttributes = new Map<string, string>();
            attributeOriginals.set(element, originalAttributes);
         }
         originalAttributes.set(attributeName, originalValue);
         hasTranslated = true;
         element.setAttribute(attributeName, translatedValue);
      }
   });

   if (element instanceof HTMLInputElement && ['button', 'submit', 'reset'].includes(element.type)) {
      const currentValue = element.value;
      if (!currentValue) return;

      if (locale === 'en') {
         const originalValue = attributeOriginals.get(element)?.get('value');
         if (originalValue && currentValue !== originalValue) {
            element.value = originalValue;
         }
         attributeOriginals.get(element)?.delete('value');
         return;
      }

      const originalValue = attributeOriginals.get(element)?.get('value') ?? currentValue;
      const translatedValue = getTranslation(phraseMap, originalValue);
      if (translatedValue && currentValue !== translatedValue) {
         let originalAttributes = attributeOriginals.get(element);
         if (!originalAttributes) {
            originalAttributes = new Map<string, string>();
            attributeOriginals.set(element, originalAttributes);
         }
         originalAttributes.set('value', originalValue);
         hasTranslated = true;
         element.value = translatedValue;
      }
   }
}

function shouldSkipElement(element: Element) {
   return Boolean(element.closest('[data-i18n-skip], script, style, textarea, code, pre'));
}

export function localizeNode(root: Node, locale: LocaleCode, phraseMap: Map<string, string>) {
   if (root.nodeType === Node.TEXT_NODE) {
      const parentElement = root.parentElement;
      if (!parentElement || shouldSkipElement(parentElement)) return;
      localizeTextNode(root as Text, locale, phraseMap);
      return;
   }

   if (root.nodeType !== Node.ELEMENT_NODE) return;

   const rootElement = root as Element;
   if (shouldSkipElement(rootElement)) return;

   localizeElementAttributes(rootElement, locale, phraseMap);

   const walker = document.createTreeWalker(rootElement, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
   let nextNode = walker.nextNode();

   while (nextNode) {
      if (nextNode.nodeType === Node.TEXT_NODE) {
         const parentElement = nextNode.parentElement;
         if (parentElement && !shouldSkipElement(parentElement)) {
            localizeTextNode(nextNode as Text, locale, phraseMap);
         }
      }

      if (nextNode.nodeType === Node.ELEMENT_NODE) {
         const element = nextNode as Element;
         if (!shouldSkipElement(element)) {
            localizeElementAttributes(element, locale, phraseMap);
         }
      }

      nextNode = walker.nextNode();
   }
}

export function LocalizationDomBridge({ locale }: { locale: LocaleCode }) {
   const [coverage, setCoverage] = useState<{ locale: LocaleCode; phrases: Record<string, string> } | null>(null);

   useEffect(() => {
      if (locale === 'en') return;
      let cancelled = false;
      void loadScreenCoverage(locale).then((phrases) => {
         if (!cancelled) setCoverage({ locale, phrases });
      });
      return () => {
         cancelled = true;
      };
   }, [locale]);

   const localeCoverage = coverage?.locale === locale ? coverage.phrases : undefined;
   const phraseMap = useMemo(() => buildPhraseMap(locale, localeCoverage), [locale, localeCoverage]);

   useEffect(() => {
      if (typeof document === 'undefined') return;
      // English from the start: no text to change, so don't walk the page on every update. Choosing a language
      // runs this again; back in English after that, it keeps watching (a kept node may still hold a translation).
      if (locale === 'en' && !hasTranslated) return;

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
   }, [locale, phraseMap]);

   return null;
}
