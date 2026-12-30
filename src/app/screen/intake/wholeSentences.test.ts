// @vitest-environment jsdom
// Bahasa, Thai and Vietnamese come from the page-wide bridge, which looks up one whole piece of text at a time: the lines
// with **bold** words must reach it uncut there, and stay bold in English and Filipino.
import { act, createElement as h } from 'react';

import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { boldText } from '@/app/screen/intake/EvidenceBits';
import DialogueBox from '@/app/screen/intake/interviewCards/DialogueBox';
import MedicalBodyMap from '@/app/screen/MedicalBodyMap';
import { LocalizationProvider } from '@/i18n/LocalizationProvider';
import { LOCALE_STORAGE_KEY } from '@/i18n/translations';
import { EMPTY_MEDICAL } from '@/lib/medicalPick';

const textNodes = (html: string) => {
   const box = document.createElement('div');
   box.innerHTML = html;
   const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
   const out: string[] = [];
   while (walk.nextNode()) if (walk.currentNode.textContent?.trim()) out.push(walk.currentNode.textContent.trim());
   return out;
};
afterEach(() => {
   document.documentElement.lang = 'en';
});

describe('lines with bold words', () => {
   it('English and Filipino: the bold words are bold', () => {
      expect(renderToStaticMarkup(h('p', null, boldText('When did you **start** this job?')))).toContain('<strong');
   });
   it.each(['id', 'th', 'vi'])('%s: one whole sentence, no stars', (lang) => {
      document.documentElement.lang = lang;
      expect(textNodes(renderToStaticMarkup(h('p', null, boldText('When did you **start** this job?'))))).toEqual([
         'When did you start this job?'
      ]);
      const said = textNodes(
         renderToStaticMarkup(h(DialogueBox, { lines: [{ text: 'Welcome back! **2** things left.', now: true }], name: 'Moodeng' }))
      );
      expect(said).toContain('Welcome back! 2 things left.');
   });
});

it.each([
   ['th', ['Got it. Thank you.'], ''],
   ['en', ['Got it. Thank you.'], null]
])('%s: the first of two lines is whole in the pause before the next, and left alone while she types it', async (lang, whole, typing) => {
   vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] });
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   document.documentElement.lang = lang;
   const box = document.createElement('div');
   const root = createRoot(box);
   const lines = [{ text: 'Got it. Thank you.' }, { text: 'Now one bill from your home. Any kind.' }];
   await act(async () => root.render(h(DialogueBox, { lines, name: 'Moodeng' })));
   await act(async () => void vi.advanceTimersByTime(200));
   const piece = () => box.querySelector('p > *') as HTMLElement;
   expect(piece().getAttribute('data-i18n-skip')).toBe(typing);
   await act(async () => void vi.advanceTimersByTime(1000));
   expect(piece().getAttribute('data-i18n-skip')).toBeNull();
   expect(textNodes(box.querySelector('p')?.innerHTML ?? '')).toEqual(whole);
   await act(async () => root.unmount());
   vi.useRealTimers();
});

it('reduced motion, two lines at once: each line is its own piece of text', () => {
   vi.stubGlobal('matchMedia', () => ({ matches: true }));
   document.documentElement.lang = 'id';
   const lines = [{ text: 'Got it. Thank you.' }, { text: 'Now one bill from your home. **Any** kind.' }];
   const html = renderToStaticMarkup(h(DialogueBox, { lines, name: 'Moodeng' }));
   expect(textNodes(html)).toEqual(expect.arrayContaining(['Got it. Thank you.', 'Now one bill from your home. Any kind.']));
   document.documentElement.lang = 'fil';
   expect(textNodes(renderToStaticMarkup(h(DialogueBox, { lines, name: 'Moodeng' })))).toContain(
      'Got it. Thank you. Now one bill from your home.'
   );
   vi.unstubAllGlobals();
});

describe('the sick question', () => {
   const nodesIn = (locale: string) => {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
      const map = h(MedicalBodyMap, {
         onChange: () => undefined,
         value: {
            ...EMPTY_MEDICAL,
            who: 'me',
            parts: ['Back', 'Chest (heart, lungs)'],
            conditions: [],
            detail: 'it hurts',
            since: 'This week',
            future: 'monthly',
            futureAmount: '₱1,000–3,000',
            payer: 'Me'
         }
      });
      const nodes = textNodes(renderToStaticMarkup(h(LocalizationProvider, null, map)));
      window.localStorage.removeItem(LOCALE_STORAGE_KEY);
      return nodes;
   };

   it.each(['fil', 'id', 'th', 'vi'])(
      '%s: the body part is never the word on the Back button, and each pick is its own piece of text',
      (locale) => {
         const nodes = nodesIn(locale);
         expect(nodes).not.toContain('Back');
         for (const piece of ['You', 'The back', 'Chest (heart, lungs)', 'since this week', '₱1,000–3,000 every month', 'paid by me'])
            expect(nodes).toContain(piece);
      }
   );

   it('English: "The back" too, because the screen’s own Back button sits right under it', () => {
      const nodes = nodesIn('en');
      expect(nodes).toContain('The back');
      expect(nodes).not.toContain('Back');
   });
});
