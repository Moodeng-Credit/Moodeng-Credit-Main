// Swaps the text on the page for its translation, and back. Loaded with the translations themselves
// (LocalizationDomBridge), so people who read the app in English never download either.
import { getTranslation, translateKnownPhrases } from '@/i18n/phraseTranslation';
import type { LocaleCode } from '@/i18n/translations';

const textOriginals = new WeakMap<Text, string>();
const attributeOriginals = new WeakMap<Element, Map<string, string>>();
const translatedTextNodes = new WeakSet<Text>();
// What we last wrote into each text node. If the node now holds something else, React put new text
// there (a reused node, e.g. the next guide card's title) and that new text is the original.
const textWritten = new WeakMap<Text, string>();
export const LOCALIZED_ATTRIBUTES = ['aria-label', 'title', 'alt', 'placeholder'] as const;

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
