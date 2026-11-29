import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import IntakeCard from '@/app/screen/intake/IntakeCard';
import IntakeEnd from '@/app/screen/intake/IntakeEnd';
import { CARD_IDS, type IntakeAnswers } from '@/lib/intake/cards';
import { evaluateIntake } from '@/lib/intake/evaluate';

// The screens have no browser tests here (no React Testing Library): this renders every card and every end
// screen to HTML in both languages, so a card that throws, an empty option list, or forbidden words show up.
const answers: IntakeAnswers = {
   work: 'job',
   band: 'b20',
   side: { has: 'yes', from: ['sell'], amount: 1000 },
   debts: { has: 'yes', who: ['app'], monthly: 1000, late: 'no' },
   bills: { none: true, amount: null },
   purpose: { v: 'health', forWho: 'family' }
};
const noop = () => undefined;

describe('income question screens render', () => {
   for (const lang of ['en', 'fil'] as const) {
      it.each(CARD_IDS)(`card %s (${lang})`, (card) => {
         const html = renderToStaticMarkup(
            createElement(IntakeCard, {
               card,
               answers,
               lang,
               onCommit: noop,
               onUpload: noop,
               onSkipUpload: noop,
               uploadState: 'idle',
               uploadError: null
            })
         );
         expect(html.length).toBeGreaterThan(20);
         expect(html.toLowerCase()).not.toContain('wallet');
      });
   }

   it('the ₱20k+ lending-app card asks "Why add Moodeng?"', () => {
      const html = renderToStaticMarkup(
         createElement(IntakeCard, {
            card: 'appdebt',
            answers,
            lang: 'en',
            onCommit: noop,
            onUpload: noop,
            onSkipUpload: noop,
            uploadState: 'idle',
            uploadError: null
         })
      );
      expect(html).toContain('Why add Moodeng?');
      expect(html).toContain('I like having options');
   });

   const end = (a: IntakeAnswers, locale: string) =>
      renderToStaticMarkup(createElement(IntakeEnd, { result: evaluateIntake(a), locale, onDone: noop }));
   for (const locale of ['en', 'fil']) {
      it(`"Not yet" (${locale}): no earn offer, no money, no invite code; remind + free lessons`, () => {
         const html = end({ work: 'student' }, locale);
         expect(html).not.toMatch(/earn|kumita|invite|imbita|\$|affiliate|₱/i);
         expect(html).toContain('/academy/money');
         expect(html).toContain(locale === 'en' ? 'Remind me later' : 'Paalalahanan');
         expect(html).toContain(locale === 'en' ? 'Come back when you have your own income.' : 'Bumalik ka kapag');
      });
      it(`"A person will look at this" (${locale}) gives no reason`, () => {
         const html = end({ work: 'job', band: 'b20' }, locale);
         expect(html).toContain(locale === 'en' ? 'A person on our team will look at this' : 'Titingnan ito');
         expect(html).not.toMatch(/proof|read|hold|incomplete/i);
      });
   }
   it('"You\'re set" shows their own first loan and one growth line that is the same for everyone (no cap, no step, nothing about tiers)', () => {
      // No proof read: nobody is placed above the second band, so the first loan is $10 whatever they said.
      const result = { ...evaluateIntake({ work: 'job', band: 'b20' }), outcome: 'result' as const, holds: [] };
      const html = renderToStaticMarkup(createElement(IntakeEnd, { result, locale: 'en', onDone: noop }));
      expect(html).toMatch(/>\$(<!-- -->)?10</);
      expect(html).toContain('Pay it back on time and it can grow, little by little.');
      expect(html).not.toMatch(/up to \$|tier|STARTER|CORE|GROWTH|PRIME|\$25|\$35|\$60|\$80/i);
   });
});
