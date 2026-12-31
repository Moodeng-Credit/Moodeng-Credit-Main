// The four cards the made-up test papers asked for (server 20261231150000): two accounts in one send, screenshots that start in the
// middle, pages missing, a page without its list. Through parseMyPapers, as the server's rows come in. Made-up numbers only.
import { describe, expect, it } from 'vitest';

import { loadScreenCoverage } from '@/i18n/coverage';
import { buildPhraseMap, getTranslation } from '@/i18n/phraseTranslation';
import { faultPicture, paperFault } from '@/lib/paperFaults';
import { openGuide } from '@/lib/papersHowTo';
import { papersPill } from '@/lib/papersPill';
import { type Paper, paperFixLine, parseMyPapers, sawFind } from '@/lib/papersStep';
import { easierPdf } from '@/lib/pdfFirst';

const NOW = new Date('2026-12-31T04:00:00Z');
const BASE = {
   id: 'papers_history',
   label: 'One month of GCash or bank history',
   hint: 'The last 30 days, or last month’s full statement, with the dates showing',
   state: 'not_enough',
   doc: '00000000-0000-0000-0000-000000000001'
};
const rowOf = (more: Record<string, unknown>): Paper => {
   const got = parseMyPapers({ on: true, park: true, papers: [{ ...BASE, ...more }] });
   if (!got?.on) throw new Error('no list');
   return got.papers[0];
};
const NOV = { from: '2026-11-01', to: '2026-11-30' };
const HALVES = [
   { last4: '4417', from: '2026-11-01', to: '2026-11-15', days: 15 },
   { last4: '6620', from: '2026-11-16', to: '2026-11-30', days: 15 }
];
const TWO = {
   code: 'short_history',
   days: 15,
   saw: { as: 'pdf', from: '2026-11-01', to: '2026-11-30', accounts: 2, account_days: HALVES },
   window: { ...NOV, seen: [{ from: '2026-11-01', to: '2026-11-15' }] }
};
const MIDDLE = {
   code: 'short_history',
   days: 24,
   saw: { as: 'photos', top: 'not_shown', from: '2026-12-02', to: '2026-12-25', adds_up: true, provider: 'gcash' },
   window: { from: '2026-12-02', to: '2026-12-31', app: 'gcash', as: 'photos', seen: [{ from: '2026-12-02', to: '2026-12-25' }] }
};
const PAGES = {
   code: 'short_history',
   days: 14,
   saw: { as: 'pdf', cut: 'pages', from: '2026-11-01', to: '2026-11-14', adds_up: true },
   window: { ...NOV, as: 'pdf', seen: [{ from: '2026-11-01', to: '2026-11-14' }] }
};
const SUMMARY = { code: 'no_money', saw: { why: 'no_rows' } };
const card = (more: Record<string, unknown>, lang: 'en' | 'fil' = 'en') => paperFault(rowOf(more), lang, NOW)!;
const words = (more: Record<string, unknown>, lang: 'en' | 'fil' = 'en') => {
   const f = card(more, lang);
   return [f.variant, f.title, f.send, ...(f.list ?? [])];
};

describe('which of the four', () => {
   it('by what the row says, accounts before pages before the middle', () => {
      expect([TWO, MIDDLE, PAGES, SUMMARY].map((r) => sawFind(rowOf(r)))).toEqual(['accounts', 'middle', 'pages', 'summary']);
      expect(sawFind(rowOf({ ...TWO, saw: { ...TWO.saw, cut: 'pages', top: 'not_shown' } }))).toBe('accounts');
      expect(sawFind(rowOf({ ...PAGES, saw: { ...PAGES.saw, top: 'not_shown' } }))).toBe('pages');
   });
   it('none of them: the cards as they were', () => {
      // The newest day is here, so the hole is somewhere else.
      const whole = { ...MIDDLE, window: { ...MIDDLE.window, seen: [{ from: '2026-12-20', to: '2026-12-31' }] } };
      expect(sawFind(rowOf(whole))).toBeNull();
      expect(sawFind(rowOf({ ...MIDDLE, saw: { ...MIDDLE.saw, top: 'shown' } }))).toBeNull();
      expect(card({ code: 'no_money', saw: { flow: 'out_only' } }).variant).toBe('out_only');
      expect(card({ code: 'no_money' })).toMatchObject({ variant: 'plain', send: 'Send the account you use most.' });
      expect(card({ code: 'cut_off', saw: { cut: 'amounts' } }).variant).toBe('plain');
      expect(sawFind({ ...rowOf(TWO), id: 'papers_pay_lands' })).toBeNull();
   });
});

describe('the words', () => {
   it('two accounts: each with its days', () => {
      expect(words(TWO)).toEqual([
         'accounts',
         'These are 2 accounts',
         'We need one month of ONE of them. Send the rest of the one you use most.',
         '•••4417: 1 to 15 Nov',
         '•••6620: 16 to 30 Nov'
      ]);
      expect(words(TWO, 'fil').slice(3)).toEqual(['•••4417: 1 hanggang 15 Nov', '•••6620: 16 hanggang 30 Nov']);
   });
   it('two months owed; no number printed; more than three; days we could not read', () => {
      expect(card({ ...TWO, from: '2026-11-01', label: 'Two months of GCash or bank history' }).send).toContain(
         'two months of ONE of them'
      );
      const bare = [HALVES[0], { from: '2026-11-28', to: '2026-12-03', days: 6 }];
      expect(card({ ...TWO, saw: { ...TWO.saw, account_days: bare } }).list).toEqual([
         '•••4417: 1 to 15 Nov',
         'Account 2: 28 Nov to 3 Dec'
      ]);
      const four = [9, 3, 12, 15].map((days, i) => ({
         last4: `000${i}`,
         from: '2026-11-01',
         to: `2026-11-${String(days).padStart(2, '0')}`,
         days
      }));
      const many = card({ ...TWO, saw: { ...TWO.saw, accounts: 4, account_days: four } });
      expect(many.title).toBe('These are 4 accounts');
      expect(many.list?.map((l) => l.slice(3, 7))).toEqual(['0000', '0002', '0003']);
      expect(card({ ...TWO, saw: { accounts: 2 } }).list).toBeUndefined();
   });
   it('starts in the middle, pages missing, only the summary', () => {
      expect(words(MIDDLE)).toEqual([
         'middle',
         'Your screenshots start in the middle',
         'Scroll to the very top of your history, then screenshot down from there. We need 26 Dec to today.'
      ]);
      expect(words(PAGES)).toEqual(['pages', 'Your statement stops at 14 Nov', 'Some pages are missing. Send the whole PDF, every page.']);
      expect(card({ ...PAGES, saw: { ...PAGES.saw, as: 'photos' } }).send).toBe('Some pages are missing. Send every page.');
      expect(words(SUMMARY)).toEqual(['summary', 'This page has no list of transactions', 'Send the whole statement, with every page.']);
   });
   it('Filipino has its own words for all four, and each its own picture', () => {
      const pictures = [TWO, MIDDLE, PAGES, SUMMARY].map((r) => {
         expect(card(r, 'fil').title).not.toBe(card(r).title);
         expect(card(r, 'fil').send).not.toBe(card(r).send);
         return faultPicture(card(r));
      });
      expect(pictures).toEqual(
         ['short_history-accounts', 'short_history-middle', 'short_history-pages', 'no_money-summary'].map(
            (p) => `/papers-faults/${p}.webp`
         )
      );
   });
   it('the row without its card says the same thing, in every language', async () => {
      const lines = [TWO, MIDDLE, PAGES, SUMMARY].map((r) => paperFixLine(rowOf(r), 'en'));
      expect(lines[3]).not.toMatch(/No money|use most/);
      expect(new Set(lines).size).toBe(4);
      for (const r of [TWO, MIDDLE, PAGES, SUMMARY]) expect(paperFixLine(rowOf(r), 'fil')).not.toBe(paperFixLine(rowOf(r), 'en'));
      for (const locale of ['id', 'th', 'vi'] as const) {
         const map = buildPhraseMap(locale, await loadScreenCoverage(locale));
         for (const line of lines) expect(getTranslation(map, line), `${locale}: ${line}`).toBeTruthy();
      }
   });
});

describe('where the link goes', () => {
   const guide = (more: Record<string, unknown>, picks = {}, way?: 'pdf' | 'shots') => {
      const row = rowOf(more);
      return openGuide(row, paperFault(row, 'en', NOW)!, 'en', picks, NOW, way);
   };
   it('the middle: the screenshots from their first step, the PDF a tap away', () => {
      const open = guide(MIDDLE)!.guide!;
      expect([open.id, open.way, open.other]).toEqual(['gcash', 'shots', 'pdf']);
      expect(open.steps.map((s) => s.fix)).toEqual(open.steps.map((_, i) => i === 0));
      expect(guide(MIDDLE, {}, 'pdf')!.guide!.way).toBe('pdf');
      expect(easierPdf(rowOf(MIDDLE), card(MIDDLE), 'photos', NOW)).toBeNull();
   });
   it('pages missing and only the summary: which app first, then its PDF where it makes one', () => {
      for (const r of [PAGES, SUMMARY]) {
         expect(guide(r)).toEqual({ pick: 'app' });
         expect(guide(r, { app: 'gcash' })!.guide!.way).toBe('pdf');
      }
   });
});

it('the pill follows', () => {
   const line = (more: Record<string, unknown>) => papersPill([rowOf(more)], { lang: 'en', park: true, now: NOW })!.words;
   expect(line(MIDDLE)).toBe('0 of 1 in. Next: 6 more days of GCash');
   expect(line(SUMMARY)).toBe('0 of 1 in. Next: your history');
   expect([line(TWO), line(PAGES)]).toMatchInlineSnapshot(`
     [
       "0 of 1 in. Next: 15 more days of history",
       "0 of 1 in. Next: 16 more days of history",
     ]
   `);
});
