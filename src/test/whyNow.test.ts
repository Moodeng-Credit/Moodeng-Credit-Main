import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { filipinoScreenTranslations } from '@/i18n/screenTranslations';
import {
   cleanWhyNowNote,
   shouldShowWhyNow,
   WHY_NOW_FIL,
   WHY_NOW_NEXT,
   WHY_NOW_NOTE_LABEL,
   WHY_NOW_OPTIONS,
   WHY_NOW_PHOTO_LABEL,
   WHY_NOW_SUBTITLE,
   WHY_NOW_TITLE
} from '@/lib/whyNowCopy';
import WhyNowStep from '@/views/dashboard/components/WhyNowStep';

import { WHY_NOW_LABEL } from '../../supabase/functions/_shared/repeatAutoEligible';

describe('Why now? visibility', () => {
   it('only when the server says true, not Indonesia, not yet answered', () => {
      expect(shouldShowWhyNow({ serverSaysShow: true, isIdLoan: false, answered: false })).toBe(true);
      expect(shouldShowWhyNow({ serverSaysShow: true, isIdLoan: false, answered: true })).toBe(false);
      expect(shouldShowWhyNow({ serverSaysShow: true, isIdLoan: true, answered: false })).toBe(false);
   });
   it('switch off, loading or RPC error: hidden, so the modal shows its usual steps', () => {
      expect(shouldShowWhyNow({ serverSaysShow: false, isIdLoan: false, answered: false })).toBe(false);
      expect(shouldShowWhyNow({ serverSaysShow: undefined, isIdLoan: false, answered: false })).toBe(false);
   });
});

describe('Why now? words', () => {
   it('title, line, the five options in order and one Next', () => {
      expect(WHY_NOW_TITLE).toBe('Why now?');
      expect(WHY_NOW_SUBTITLE).toBe('No wrong answers. It helps us say yes faster.');
      expect(WHY_NOW_OPTIONS.map((o) => o.label)).toEqual([
         'My salary is delayed',
         'An emergency',
         'Stock for my business',
         'Bills are due',
         'I just want to keep building'
      ]);
      expect(WHY_NOW_NEXT).toBe('Next');
   });
   it('every category is one the server and the team card know', () => {
      for (const o of WHY_NOW_OPTIONS) expect(WHY_NOW_LABEL[o.value]).toBeTruthy();
      expect(Object.keys(WHY_NOW_LABEL).sort()).toEqual(WHY_NOW_OPTIONS.map((o) => o.value).sort());
   });
   it('every English string has Filipino in the screen dictionary', () => {
      for (const en of [WHY_NOW_TITLE, WHY_NOW_SUBTITLE, WHY_NOW_NOTE_LABEL, WHY_NOW_PHOTO_LABEL, ...WHY_NOW_OPTIONS.map((o) => o.label)]) {
         expect(WHY_NOW_FIL[en], en).toBeTruthy();
         expect(filipinoScreenTranslations[en], en).toBe(WHY_NOW_FIL[en]);
      }
      expect(filipinoScreenTranslations[WHY_NOW_NEXT]).toBe('Susunod');
   });
   it('note is trimmed to one line of at most 200 characters', () => {
      expect(cleanWhyNowNote('  salary   came late \n again ')).toBe('salary came late again');
      expect(cleanWhyNowNote('x'.repeat(250))).toHaveLength(200);
   });
   it('the card renders the title, line, 5 single-choice options, note (max 200), photo and a disabled Next', () => {
      const html = renderToStaticMarkup(createElement(WhyNowStep, { onNext: () => undefined }));
      expect(html).toContain('Why now?');
      expect(html).toContain('No wrong answers. It helps us say yes faster.');
      expect(html.match(/role="radio"/g)).toHaveLength(5);
      expect(html).toContain('maxLength="200"');
      expect(html).toContain('Add a photo (optional)');
      expect(html.match(/<button[^>]*disabled=""/g)).toHaveLength(1);
      expect(html).toContain('>Next<');
   });
});
