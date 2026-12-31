// A request that was sent before we had read its papers (migration 20261231235500): what its card says, and the one thing to do when
// what we read was not enough. Made-up requests only.
import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { InfoNeededRows } from '@/components/InfoNeeded';

import { indonesianByScreen } from '@/i18n/coverage/byScreen/id';
import { thaiByScreen } from '@/i18n/coverage/byScreen/th';
import { vietnameseByScreen } from '@/i18n/coverage/byScreen/vi';
import { incomeDays, INFO_NEEDED_COPY, type InfoNeeded, infoNeededCount, parseInfoNeeded } from '@/lib/infoNeeded';
import { type MyRequestStatus, parseMyRequestStatus, requestCard, requestCardPolls, type SentRequest } from '@/lib/requestStatus';
import { requestItemName, requestWords } from '@/lib/requestStatusCopy';

const HELD = {
   on: true,
   stage: 'sent',
   loan_id: 'made-up',
   amount: 20,
   repay: 22,
   reason: 'Rice',
   at: '2026-12-31T10:00:00Z',
   hold: 'info'
};
const requestOf = (raw: unknown) => (parseMyRequestStatus(raw) as Extract<MyRequestStatus, { on: true }>).request as SentRequest;
const infoOf = (extra: Record<string, unknown>): InfoNeeded =>
   parseInfoNeeded({ amount: 20, token: null, items: [], locked: null, locked_link: null, ...extra })!;
const DAY = Date.parse('2026-12-31T04:00:00Z'); // noon in Manila
const NIGHT = Date.parse('2026-12-31T15:00:00Z'); // 11 PM in Manila

describe('held because we have not read the papers yet', () => {
   const card = requestCard(requestOf({ ...HELD, reading: true }), undefined, null)!;
   it('is our turn, with nothing to do and nothing to ask', () => {
      expect(card).toEqual({ key: 'reading', now: 1, items: [] });
      const words = requestWords(card, 'en', DAY);
      expect(words.turn).toBe('Our turn');
      expect(words.action).toBeUndefined();
      expect(words.title).toContain('Sent');
      expect(words.line).toContain('by itself');
      // Hours, not seconds: the phone does not keep asking.
      expect(requestCardPolls(card)).toBe(false);
   });
   it('never promises tonight what is read in the morning', () => {
      expect(requestWords(card, 'en', DAY).line).toContain('an hour or two');
      expect(requestWords(card, 'en', NIGHT).line).toContain('in the morning');
      expect(requestWords(card, 'en', NIGHT).line).not.toContain('hour or two');
   });
   it('only when the server says so, and only while it is held for papers', () => {
      expect(requestOf(HELD).reading).toBeUndefined();
      expect(requestOf({ ...HELD, hold: null, reading: true }).reading).toBeUndefined();
      expect(requestOf({ ...HELD, hold: 'call', reading: true }).reading).toBeUndefined();
   });
});

describe('read, and not enough', () => {
   const info = infoOf({ income: { state: 'needs', missing: 'weak', months: 0 } });
   it('is one thing for them to do, by name', () => {
      expect(infoNeededCount(info)).toBe(1);
      const card = requestCard(requestOf(HELD), { on: false }, info)!;
      expect(card.key).toBe('needs_you');
      expect(card.items.map((i) => requestItemName(i, 'en'))).toEqual(['A clearer proof of income']);
      expect(requestItemName(card.items[0], 'fil')).not.toBe('A clearer proof of income');
   });
   it('says what was wrong, the exact days, and opens the page that takes it', () => {
      const html = renderToStaticMarkup(createElement(InfoNeededRows, { info }));
      expect(html).toContain(INFO_NEEDED_COPY.en.incomeWhy.weak);
      expect(html).toContain(incomeDays(30));
      expect(html).toContain('/documents?again=1&amp;amount=20');
      expect(html).not.toMatch(/last \d+ (days|months)/);
   });
   it('names the first and the last day, with the year', () => {
      expect(incomeDays(30, DAY)).toBe('Dec 2, 2026 – Dec 31, 2026');
      expect(incomeDays(30, NIGHT)).toBe('Dec 2, 2026 – Dec 31, 2026');
      expect(infoOf({ income: { missing: 'months', months: 2 } }).income).toEqual({ why: 'months', days: 60 });
   });
   it('an unknown reason is still something to send; no reason is nothing', () => {
      expect(infoOf({ income: { missing: 'new one' } }).income).toEqual({ why: 'none', days: 30 });
      expect('income' in infoOf({ income: null })).toBe(false);
   });
});

it('every new line is there in Bahasa, Thai and Vietnamese', () => {
   const card = { key: 'reading', now: 1, items: [] } as const;
   const { income, incomeWhy, incomeSend } = INFO_NEEDED_COPY.en;
   const lines = [requestWords({ ...card, items: [] }, 'en', DAY), requestWords({ ...card, items: [] }, 'en', NIGHT)].flatMap((w) => [
      w.title,
      w.line!
   ]);
   for (const list of [indonesianByScreen, thaiByScreen, vietnameseByScreen] as Array<Record<string, string>>)
      for (const line of [...lines, income, incomeSend, ...Object.values(incomeWhy)]) expect(list[line], line).toBeTruthy();
});
