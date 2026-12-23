// The proof-of-income screens in Filipino: every line a borrower can meet there has one, whatever they pick.
import { describe, expect, it } from 'vitest';

import { askFor, EARN_TYPES, EXAMPLE_MUST_SHOW, moreNeededHint } from '@/app/documents/incomeDocKinds';
import { screenCoverage } from '@/i18n/coverage/fil';
import { buildPhraseMap, getTranslation } from '@/i18n/phraseTranslation';

import { CLOSED_WORDS } from '../../supabase/functions/_shared/closedWords';

const map = buildPhraseMap('fil', screenCoverage);
const fil = (text: string) => getTranslation(map, text);
// Names of papers and places that are said the same in Filipino.
const SAME = new Set([
   'Payslip',
   'SSS contributions',
   'Business permit',
   'Bank statement',
   'Grab, Lalamove, foodpanda, Angkas',
   'Shopee, Lazada, TikTok Shop',
   'Upwork, OnlineJobs',
   'Palawan, Cebuana, Western Union, GCash Remit'
]);

describe('/documents in Filipino', () => {
   it('every way to earn, paper, hint, ask and example line', () => {
      const missing: string[] = [];
      const need = (text: string | null | undefined) => {
         if (text && !SAME.has(text) && !fil(text)) missing.push(text);
      };
      EXAMPLE_MUST_SHOW.forEach(need);
      for (const earn of EARN_TYPES) {
         need(earn.label);
         for (const kind of earn.kinds) {
            [kind.title, kind.hint, askFor(kind, 0), askFor(kind, 3), kind.example.wrong.caption, ...(kind.mustShow ?? [])].forEach(need);
         }
      }
      need(moreNeededHint(2, [{ isPdf: false }]));
      expect(missing).toEqual([]);
   });

   it('the closed card', () => {
      for (const { title, lines } of Object.values(CLOSED_WORDS))
         for (const text of [title, ...lines]) expect(fil(text), text).toBeTruthy();
      expect(fil('You can ask again from March 5.')).toBe('Puwede kang mag-request ulit simula Marso 5.');
   });

   it('any time and number of files', () => {
      expect(fil('We’ll reply by tomorrow 11:07 PM')).toBe('Sasagot kami bago mag-11:07 PM bukas');
      expect(fil('Sent 3 files yesterday 9:12 AM')).toBe('Na-send ang 3 files kahapon 9:12 AM');
      expect(fil('Sent 1 file Monday 9:12 AM')).toBe('Na-send ang 1 file noong Lunes 9:12 AM');
      expect(fil('That didn’t open it. 2 tries left.')).toBe('Hindi ito nabuksan. 2 na subok pa.');
   });
});
