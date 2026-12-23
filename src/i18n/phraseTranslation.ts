// Phrase lookup behind LocalizationDomBridge, which translates rendered text in place.
import { screenTranslationsByLocale } from '@/i18n/screenTranslations';
import { type LocaleCode, translations } from '@/i18n/translations';

export function normalizePhrase(value: string) {
   return value.replace(/\s+/g, ' ').trim();
}

function escapeRegExp(value: string) {
   return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getPhrasePattern(phrase: string) {
   const startsWithWord = /^[A-Za-z0-9]/.test(phrase);
   const endsWithWord = /[A-Za-z0-9]$/.test(phrase);
   const phrasePattern = escapeRegExp(phrase).replace(/\s+/g, '\\s+');
   const leadingBoundary = startsWithWord ? '(^|[^\\p{L}\\p{N}])' : '()';
   const trailingBoundary = endsWithWord ? '($|[^\\p{L}\\p{N}])' : '()';

   return new RegExp(`${leadingBoundary}(${phrasePattern})${trailingBoundary}`, 'gu');
}

// `coverage` is the lazily loaded map from src/i18n/coverage; the keyed and screen translations
// are applied after it so they win when both define the same English text.
export function buildPhraseMap(locale: LocaleCode, coverage?: Record<string, string>) {
   if (locale === 'en') return new Map<string, string>();

   const phraseMap = new Map<string, string>();

   Object.entries(coverage ?? {}).forEach(([englishValue, translatedValue]) => {
      phraseMap.set(normalizePhrase(englishValue), translatedValue);
   });

   Object.entries(translations.en).forEach(([key, englishValue]) => {
      const translatedValue = translations[locale][key as keyof typeof translations.en];
      if (englishValue && translatedValue && englishValue !== translatedValue) {
         phraseMap.set(normalizePhrase(englishValue), translatedValue);
      }
   });

   Object.entries(screenTranslationsByLocale[locale] ?? {}).forEach(([englishValue, translatedValue]) => {
      phraseMap.set(normalizePhrase(englishValue), translatedValue);
   });

   return phraseMap;
}

// Sentences built from a number ("Repay on time to reach Level 3 — up to $35.") have one translation
// per number someone wrote down. When a new number has none, reuse the sentence's translation for
// another number: "…Level 2 — up to $20." teaches "…Level {0} — up to ${1}.". Only translations that
// carry every number of the English (each once) become templates, so nothing is guessed.
const NUMBER = /\d+(?:[.,]\d+)*/g;
// Placeholders use private-use characters, which never appear in real text.
const slot = (index: number) => `\uE000${index}\uE001`;
const numberTemplateCache = new WeakMap<Map<string, string>, Map<string, string>>();

function getNumberTemplates(phraseMap: Map<string, string>) {
   let templates = numberTemplateCache.get(phraseMap);
   if (templates) return templates;
   templates = new Map<string, string>();
   for (const [english, translated] of phraseMap) {
      const numbers = english.match(NUMBER);
      if (!numbers || new Set(numbers).size !== numbers.length) continue;
      let foreign = false;
      const value = translated.replace(NUMBER, (found) => {
         const index = numbers.indexOf(found);
         if (index < 0) foreign = true;
         return index < 0 ? found : slot(index);
      });
      if (foreign || !numbers.every((_, index) => value.includes(slot(index)))) continue;
      let index = 0;
      const key = english.replace(NUMBER, () => slot(index++));
      if (!templates.has(key)) templates.set(key, value);
   }
   numberTemplateCache.set(phraseMap, templates);
   return templates;
}

function getNumberTemplateTranslation(phraseMap: Map<string, string>, normalized: string) {
   const numbers = normalized.match(NUMBER);
   if (!numbers) return null;
   let index = 0;
   const template = getNumberTemplates(phraseMap).get(normalized.replace(NUMBER, () => slot(index++)));
   return template ? template.replace(/\uE000(\d+)\uE001/g, (_match, at: string) => numbers[Number(at)] ?? '') : null;
}

export function getTranslation(phraseMap: Map<string, string>, value: string) {
   const normalized = normalizePhrase(value);
   if (!normalized) return null;
   return phraseMap.get(normalized) ?? getNumberTemplateTranslation(phraseMap, normalized);
}

// Replaces known phrases inside a longer string that has no full translation of its own. Only
// multi-word phrases qualify: swapping single words mid-sentence produced half-translated labels
// like "Make Your Permintaan", "Lanjutkan to application" and "Set Repayment Tanggal", which
// Indonesian-locale borrowers were shown in the loan request (seen in PostHog, 2026-09). A string
// with no translation stays in readable English instead.
// The qualifying phrases, longest first, listed once per phrase map. A phrase's pattern is only compiled
// when a text really contains it: compiling all ~4,400 for the first untranslated text froze the page.
type KnownPhrase = { english: string; normalized: string; translated: string; pattern?: RegExp };
const phrasePatternCache = new WeakMap<Map<string, string>, KnownPhrase[]>();

function getKnownPhrases(phraseMap: Map<string, string>) {
   let patterns = phrasePatternCache.get(phraseMap);
   if (!patterns) {
      patterns = Array.from(phraseMap.entries())
         .filter(
            ([englishValue, translatedPhrase]) => englishValue.length >= 4 && englishValue !== translatedPhrase && /\s/.test(englishValue)
         )
         .sort(([left], [right]) => right.length - left.length)
         .map(([english, translated]): KnownPhrase => ({ english, normalized: normalizePhrase(english), translated }));
      phrasePatternCache.set(phraseMap, patterns);
   }
   return patterns;
}

// Names an English sentence can start with and still read right in any language ("WhatsApp · …").
const NAMES = new Set(
   'Moodeng Pandesal GCash GCrypto Maya PDAX Moneybees Coinbase Kraken Base USDC Messenger Facebook WhatsApp Telegram Viber Walt TikTok Google'.split(
      ' '
   )
);
// Swapped phrases wait as one private-use character pair each while the words around them are checked.
const swapped = (index: number) => `\uE002${index}\uE003`;
const SWAPPED = /\uE002(\d+)\uE003/g;

/** Are there English words left around the swapped phrases? A capitalised word later on is a name or an app's button. */
function hasEnglishLeft(sentence: string) {
   const left = sentence.replace(SWAPPED, '\uE002');
   if (/(?:^|[^\p{L}\p{N}])[a-z]{2,}(?!\p{L})/u.test(left)) return true;
   const first = /^[^\p{L}\p{N}\uE002]*([A-Z][A-Za-z’']*) *\uE002/u.exec(left);
   return Boolean(first && !NAMES.has(first[1]));
}

// A sentence is swapped whole or not at all (2026-12-24): phrases alone gave Filipino readers "Show us 1 buwan
// of your income", "Magkano to pay" and "Show your income ang kailangan higher". A sentence with English words left
// over goes back to English; "Couldn’t save it. Try again." may still have its second sentence translated.
export function translateKnownPhrases(phraseMap: Map<string, string>, value: string) {
   // The text with runs of spaces as one: when the phrase isn't in it, its pattern can't match either.
   let searchable = normalizePhrase(value);
   if (searchable.length > 96) return null;

   let marked = value;
   const swaps: { from: string; to: string }[] = [];

   getKnownPhrases(phraseMap).forEach((known) => {
      if (!searchable.includes(known.normalized)) return;
      known.pattern ??= getPhrasePattern(known.english);
      const next = marked.replace(known.pattern, (_match, leadingBoundary, phrase, trailingBoundary) => {
         swaps.push({ from: phrase, to: known.translated });
         return `${leadingBoundary}${swapped(swaps.length - 1)}${trailingBoundary}`;
      });
      if (next === marked) return;
      marked = next;
      searchable = normalizePhrase(marked);
   });
   if (!swaps.length) return null;

   const translatedValue = marked
      .split(/(?<=[.!?]\s+)/)
      .map((sentence) => {
         const back = hasEnglishLeft(sentence);
         return sentence.replace(SWAPPED, (_match, at: string) => swaps[Number(at)][back ? 'from' : 'to']);
      })
      .join('');

   return translatedValue === value ? null : translatedValue;
}
