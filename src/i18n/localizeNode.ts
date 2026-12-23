// Swaps the text on the page for its translation, and back. Loaded with the translations themselves
// (LocalizationDomBridge), so people who read the app in English never download either.
import { getTranslation, translateKnownPhrases } from '@/i18n/phraseTranslation';
import type { LocaleCode } from '@/i18n/translations';

const textOriginals = new WeakMap<Text, string>();
// Per attribute: the English that was there, and what we last wrote over it.
const attributeOriginals = new WeakMap<Element, Map<string, { original: string; written: string }>>();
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

/** One attribute, or a button's value. */
function localizeValue(
   element: Element,
   name: string,
   currentValue: string | null,
   write: (value: string) => void,
   locale: LocaleCode,
   phraseMap: Map<string, string>
) {
   if (!currentValue) return;
   const known = attributeOriginals.get(element);
   const saved = known?.get(name);
   // React put a new value there (the same box with the next question's hint): that one is the original now.
   const stillOurs = saved !== undefined && saved.written === currentValue;
   if (!stillOurs) known?.delete(name);

   if (locale === 'en') {
      if (stillOurs) write(saved.original);
      known?.delete(name);
      return;
   }

   const original = stillOurs ? saved.original : currentValue;
   const translatedValue = getTranslation(phraseMap, original);
   if (!translatedValue || translatedValue === currentValue) return;
   const originals = known ?? new Map<string, { original: string; written: string }>();
   originals.set(name, { original, written: translatedValue });
   attributeOriginals.set(element, originals);
   write(translatedValue);
}

function localizeElementAttributes(element: Element, locale: LocaleCode, phraseMap: Map<string, string>) {
   LOCALIZED_ATTRIBUTES.forEach((name) =>
      localizeValue(element, name, element.getAttribute(name), (value) => element.setAttribute(name, value), locale, phraseMap)
   );

   if (element instanceof HTMLInputElement && ['button', 'submit', 'reset'].includes(element.type)) {
      localizeValue(
         element,
         'value',
         element.value,
         (value) => {
            element.value = value;
         },
         locale,
         phraseMap
      );
   }
}

function shouldSkipElement(element: Element) {
   return Boolean(element.closest('[data-i18n-skip], script, style, textarea, code, pre'));
}

/** What someone typed in a big text box is never touched, but its hint and its name are ours to translate. */
function shouldSkipAttributes(element: Element) {
   return Boolean(element.closest('[data-i18n-skip], script, style, code, pre'));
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
   if (shouldSkipAttributes(rootElement)) return;

   localizeElementAttributes(rootElement, locale, phraseMap);
   if (shouldSkipElement(rootElement)) return;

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
         if (!shouldSkipAttributes(element)) {
            localizeElementAttributes(element, locale, phraseMap);
         }
      }

      nextNode = walker.nextNode();
   }
}
