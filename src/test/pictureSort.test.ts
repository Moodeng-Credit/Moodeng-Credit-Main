// All papers at once, sorted: which pile, which account, which days. Made-up papers.
import { describe, expect, it } from 'vitest';

import { loadScreenCoverage } from '@/i18n/coverage';
import { buildPhraseMap, getTranslation } from '@/i18n/phraseTranslation';
import { calendarOf, daysInHand, runsOf, stillMissing } from '@/lib/historyDays';
import { SORTER_COPY } from '@/lib/paperSorterCopy';
import type { Paper } from '@/lib/papersStep';
import { historyNow, mainApp, parseLook, type Picture, type PictureKind, sortPictures } from '@/lib/pictureSort';

const paper = (id: Paper['id'], over: Partial<Paper> = {}): Paper => ({
   id,
   label: 'x',
   hint: '',
   state: 'missing',
   code: null,
   days: null,
   doc: null,
   ...over
});
let n = 0;
const pic = (kind: PictureKind, app: string | null = null, from: string | null = null, to = from, over: object = {}): Picture => {
   n += 1;
   return {
      id: `p${n}`,
      stage: 'looked',
      look: { path: `u/${n}`, name: 'x', mime: 'image/png', size: 1, hash: `h${n}`, kind, app, from, to, have: false, ...over }
   };
};
const HISTORY = paper('papers_history');
const TWO = paper('papers_history', { label: 'Two months of GCash or bank history' });
const NOW = new Date('2026-12-31T04:00:00Z');

describe('sortPictures', () => {
   it('a bill goes to the electric row, or to the bill row when only that is asked', () => {
      const bill = pic('electric_bill');
      expect(sortPictures([bill], [paper('papers_electric'), paper('papers_bill')]).piles.papers_electric).toEqual([bill]);
      expect(sortPictures([bill], [paper('papers_bill')]).piles.papers_bill).toEqual([bill]);
   });
   it('a row that is done takes nothing more', () => {
      expect(sortPictures([pic('payslip')], [paper('papers_payslips', { state: 'done' }), HISTORY]).other).toHaveLength(1);
   });
   it('a picture we could not sort is never left out', () => {
      expect(sortPictures([pic('unknown')], [HISTORY]).piles.papers_history).toHaveLength(1);
   });
   it('"use these too" puts it with the first paper that is asked', () => {
      expect(sortPictures([{ ...pic('other'), keep: true }], [paper('papers_payslips')]).piles.papers_payslips).toHaveLength(1);
   });
   it('the account their pay goes into has its own row when both are asked', () => {
      const spend = ['2026-12-01', '2026-12-10', '2026-12-20'].map((d) => pic('money_history', 'maribank', d));
      const pay = pic('money_history', 'securitybank', '2026-12-15');
      const { piles } = sortPictures([pay, ...spend], [HISTORY, paper('papers_pay_lands')]);
      expect(piles.papers_history).toHaveLength(3);
      expect(piles.papers_pay_lands).toEqual([pay]);
      // Only the history is asked: it all goes there.
      expect(sortPictures([pay, ...spend], [HISTORY]).piles.papers_history).toHaveLength(4);
   });
   it('a file we already read is a double', () => {
      expect(sortPictures([pic('payslip', null, null, null, { have: true })], [paper('papers_payslips')]).doubles).toHaveLength(1);
   });
});

describe('the days of a history', () => {
   it('two pictures less than a week apart: a quiet stretch, not a hole', () => {
      expect(
         daysInHand(
            [],
            [
               { from: '2026-12-01', to: '2026-12-02' },
               { from: '2026-12-09', to: '2026-12-09' }
            ]
         )
      ).toHaveLength(1);
      expect(
         daysInHand(
            [],
            [
               { from: '2026-12-01', to: '2026-12-02' },
               { from: '2026-12-10', to: '2026-12-10' }
            ]
         )
      ).toHaveLength(2);
   });
   it('what the server has and what is new fill the same calendar', () => {
      const missing = stillMissing(
         { from: '2026-12-02', to: '2026-12-31' },
         [{ from: '2026-12-02', to: '2026-12-10' }],
         [{ from: '2026-12-20', to: '2026-12-31' }]
      );
      expect(missing).toEqual([{ from: '2026-12-11', to: '2026-12-19' }]);
   });
   it('a list that stops at most 14 days ago ends the month there', () => {
      const w = historyNow(HISTORY, [pic('money_history', 'gcash', '2026-11-20', '2026-12-20')], NOW);
      expect(w.window).toEqual({ from: '2026-11-21', to: '2026-12-20' });
      expect(w.missing).toEqual([]);
   });
   it('older than that: the days to today are asked', () => {
      const w = historyNow(HISTORY, [pic('money_history', 'gcash', '2026-10-20', '2026-11-20')], NOW);
      expect(w.window.to).toBe('2026-12-31');
      expect(w.missing).toEqual([{ from: '2026-12-02', to: '2026-12-31' }]);
   });
   it('days of another account do not fill the holes', () => {
      const two = historyNow(
         TWO,
         [pic('money_history', 'maribank', '2026-12-01', '2026-12-31'), pic('money_history', 'bpi', '2026-11-01', '2026-11-20')],
         NOW
      );
      expect(two.app).toBe('maribank');
      expect(two.window.from).toBe('2026-10-31');
      expect(two.missing).toEqual([{ from: '2026-11-01', to: '2026-11-30' }]);
   });
   it('the days we hold of another account are not counted either', () => {
      const held = paper('papers_history', {
         window: { from: '2026-12-02', to: '2026-12-31', app: 'gcash', seen: [{ from: '2026-12-02', to: '2026-12-15' }] }
      });
      const w = historyNow(held, [pic('money_history', 'maribank', '2026-12-16', '2026-12-31')], NOW);
      expect(w.missing).toEqual([{ from: '2026-12-02', to: '2026-12-15' }]);
   });
   it('mainApp: the most days, not the most pictures', () => {
      expect(
         mainApp([
            pic('money_history', 'bpi', '2026-12-01'),
            pic('money_history', 'bpi', '2026-12-01'),
            pic('money_history', 'gcash', '2026-12-01', '2026-12-20')
         ])
      ).toBe('gcash');
   });
});

describe('the calendar', () => {
   it('months, weeks from Sunday, one band per run', () => {
      const w = { from: '2026-11-29', to: '2026-12-05' };
      const months = calendarOf(w, [{ from: '2026-11-29', to: '2026-12-02' }], [{ from: '2026-12-03', to: '2026-12-05' }]);
      expect(months.map((m) => m.month)).toEqual(['2026-11', '2026-12']);
      expect(runsOf(months[0].weeks[0])).toEqual([{ state: 'in', at: 0, n: 2 }]);
      expect(runsOf(months[1].weeks[0])).toEqual([
         { state: 'in', at: 2, n: 2 },
         { state: 'open', at: 4, n: 3 }
      ]);
   });
});

describe('parseLook', () => {
   it('takes only what it knows', () => {
      expect(parseLook({ path: 'a', hash: 'h', kind: 'nonsense', from: 'soon', to: '2026-12-01' })).toMatchObject({
         kind: 'unknown',
         from: null,
         to: '2026-12-01',
         have: false
      });
      expect(parseLook({ kind: 'payslip' })).toBeNull();
   });
});

it('every word of the sorter is there in Indonesian, Thai and Vietnamese', async () => {
   const w = SORTER_COPY.en;
   const texts = [
      ...[
         w.start,
         w.startLine,
         w.choose,
         w.sorting(3, 64),
         w.sortingLine,
         w.missing(1),
         w.missing(8),
         w.sorted(1),
         w.sorted(57),
         w.full,
         w.fullLine
      ],
      ...[
         w.pictures(1),
         w.pictures(54),
         w.need,
         w.have,
         w.reading,
         w.still,
         w.leftOut(7),
         w.twice(5),
         w.noNeed(2),
         w.see,
         w.hide,
         w.useThem
      ],
      ...[w.failed(1), w.failed(3), w.again, w.refused.full(100), w.refused.big, w.startOver, w.sending, w.more, w.send, w.sendNow]
   ];
   for (const locale of ['id', 'th', 'vi'] as const) {
      const map = buildPhraseMap(locale, await loadScreenCoverage(locale));
      for (const text of texts) expect(getTranslation(map, text), `${locale}: ${text}`).toBeTruthy();
   }
});
