// The helper's date and name lines in Bahasa, Thai and Vietnamese (built in words.ts), and that English and Filipino
// stay exactly as they were.
import { afterEach, describe, expect, it } from 'vitest';

import { STATEMENT_STRINGS, STATEMENT_WHOLE, type StatementKey } from '@/lib/statement/strings';
import { coverageLines, type CoverageView, dayWord, longDayWord, monthWord, oneDayRanges, S, seenLabel } from '@/lib/statement/words';

const page = (lang: string) => (document.documentElement.lang = lang);
const blanks = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join();
const COV: CoverageView = {
   days: 20,
   complete: true,
   all: false,
   seen: [{ from: '2026-11-01', to: '2026-11-12' }],
   need: [{ from: '2026-10-20', to: '2026-10-31' }]
};
const said = (c: CoverageView, lang: 'en' | 'fil' = 'en') => coverageLines(c, lang).map((l) => l.text);

describe('statement lines in the page’s language', () => {
   afterEach(() => page('en'));

   it('keeps every blank, and no bold marks, in each language', () => {
      for (const [k, by] of Object.entries(STATEMENT_WHOLE))
         for (const text of Object.values(by)) {
            expect(blanks(text), k).toBe(blanks(STATEMENT_STRINGS[k as StatementKey].en));
            expect(text, k).not.toContain('**');
         }
   });

   it('says the dates in Bahasa, Thai and Vietnamese', () => {
      page('id');
      expect(said(COV)).toEqual(['Aku bisa lihat 1 Nov sampai 12 Nov.', 'Aku masih butuh 20 Okt sampai 31 Okt.']);
      expect(longDayWord('2026-10-14T03:00:00Z')).toBe('14 Oktober');
      page('th');
      expect(said(COV)[0]).toBe('ฉันเห็น 1 พ.ย. ถึง 12 พ.ย. แล้ว');
      expect(monthWord('2026-11-01')).toBe('พฤศจิกายน');
      page('vi');
      expect(said(COV)[0]).toBe('Mình thấy 1/11 đến 12/11.');
      expect(seenLabel(COV, 'en')).toBe('Đã thấy: 1/11 – 12/11');
   });

   it('a one-day range is said as that one day, and only then', () => {
      for (const lang of ['id', 'th', 'vi']) {
         page(lang);
         const d = dayWord('2026-11-29');
         const one = { ...COV, seen: [{ from: '2026-11-29', to: '2026-11-29' }], need: [] };
         expect(said(one)[0].split(d)).toHaveLength(2);
      }
      expect(oneDayRanges('1/1 đến 1/11')).toBe('1/1 đến 1/11');
   });

   it('names the "that is all I have" button by its own translation', () => {
      page('id');
      expect(S('u_quiet', 'en', { a: '12 Nov' })).toBe('Tidak ada lagi setelah 12 Nov? Ketuk “Hanya ini yang aku punya”.');
   });

   it('leaves English and Filipino alone', () => {
      expect(said(COV)).toEqual(['I can see **1 Nov** to **12 Nov**.', 'I still need **20 Oct** to **31 Oct**.']);
      page('fil');
      expect(said(COV, 'fil')[0]).toBe('Kita ko ang **1 Nov** hanggang **12 Nov**.');
      expect(dayWord('2026-10-20')).toBe('20 Oct');
      page('id');
      expect(said(COV, 'fil')[0]).toBe('Kita ko ang **1 Nov** hanggang **12 Nov**.');
   });
});
