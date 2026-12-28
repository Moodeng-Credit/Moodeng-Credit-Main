// "Who is this?": the borrower card's facts, words and taps, and the rows the team's scorecard stores for it.
// Everyone and every number here is made up.
import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { askRows } from '@/app/admin/scorecard/moneyAsks';
import { buildMoneyGoes } from '@/app/admin/scorecard/moneyGoes';
import { MoneyGoesBlock } from '@/app/admin/scorecard/MoneyGoesBlock';
import { nextAsk, parseWhoFacts, WHO_ANSWERS, WHO_OFF, type WhoAsk, whoOptions, whoQuestion } from '@/lib/moneyGoes/whoIsThis';
import { WhoIsThisView } from '@/views/dashboard-v2/components/WhoIsThisCard';

const person: WhoAsk = { key: 'person:9183334444', kind: 'person', label: '0918 ••• 4444', php: 6500, times: 4 };
const account: WhoAsk = { key: 'account:maribank', kind: 'account', label: 'Maribank account', php: 4000, times: 1 };

describe('parseWhoFacts', () => {
   it('anything but on:true is off', () => {
      expect(parseWhoFacts(null)).toBe(WHO_OFF);
      expect(parseWhoFacts({ on: false, asks: [person] })).toBe(WHO_OFF);
      expect(parseWhoFacts('x')).toBe(WHO_OFF);
   });

   it('keeps well-formed asks (numbers may arrive as text), drops the rest, three at most', () => {
      const f = parseWhoFacts({
         on: true,
         asks: [
            { ...person, php: '6500.00' },
            { key: '', kind: 'person', label: 'X', php: 1 },
            { ...account, kind: 'lender' },
            account,
            person,
            person,
            person
         ]
      });
      expect(f.on).toBe(true);
      expect(f.asks.map((a) => a.key)).toEqual([person.key, account.key, person.key]);
      expect(f.asks[0].php).toBe(6500);
   });
});

describe('the words', () => {
   it('fills in the real amount, name and count', () => {
      expect(whoQuestion(person, 'en')).toBe('You sent **₱6,500** to **0918 ••• 4444** in 4 payments. Who is this?');
      expect(whoQuestion(account, 'en')).toBe('You sent **₱4,000** to a **Maribank account**. Whose account is it?');
      expect(whoQuestion(person, 'fil')).toContain('₱6,500');
      expect(whoQuestion(account, 'fil')).toContain('Maribank account');
   });

   it('the taps are exactly the answers the server accepts, in both languages', () => {
      for (const lang of ['en', 'fil'] as const)
         for (const kind of ['person', 'account'] as const) {
            const options = whoOptions(kind, lang);
            expect(options.map((o) => o.id)).toEqual([...WHO_ANSWERS]);
            expect(options.every((o) => o.label.trim().length > 0)).toBe(true);
         }
   });

   it('the next question skips what was answered or put off this visit', () => {
      const facts = { on: true, asks: [person, account] };
      expect(nextAsk(facts, [])).toBe(person);
      expect(nextAsk(facts, [person.key])).toBe(account);
      expect(nextAsk(facts, [person.key, account.key])).toBeNull();
      expect(nextAsk(WHO_OFF, [])).toBeNull();
   });
});

describe('the card', () => {
   let container: HTMLDivElement;
   let root: Root;
   beforeEach(() => {
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
   });
   afterEach(() => {
      act(() => root.unmount());
      container.remove();
   });
   const show = (ask: WhoAsk | null, thanks: boolean, onAnswer = vi.fn(), onNotNow = vi.fn()) =>
      act(() => root.render(createElement(WhoIsThisView, { ask, thanks, language: 'en', onAnswer, onNotNow })));
   const button = (text: string) => [...container.querySelectorAll('button')].find((b) => b.textContent === text);

   it('shows one question with its taps; a tap answers it; Not now puts it off', () => {
      const onAnswer = vi.fn();
      const onNotNow = vi.fn();
      show(person, false, onAnswer, onNotNow);
      expect(container.querySelector('[data-testid="who-question"]')?.textContent).toBe(
         'You sent ₱6,500 to 0918 ••• 4444 in 4 payments. Who is this?'
      );
      expect(container.querySelectorAll('button')).toHaveLength(WHO_ANSWERS.length + 1);
      act(() => button('Family')?.click());
      expect(onAnswer).toHaveBeenCalledWith(person, 'family');
      act(() => button('Not now')?.click());
      expect(onNotNow).toHaveBeenCalledWith(person);
      expect(container.textContent).not.toMatch(/%|score|points/i);
   });

   it('nothing to ask renders nothing; after an answer, a thank-you', () => {
      show(null, false);
      expect(container.firstChild).toBeNull();
      show(null, true);
      expect(container.querySelector('[data-testid="who-thanks"]')?.textContent).toBe('Thank you!');
   });
});

describe('the team sees what they said', () => {
   const goes = () =>
      buildMoneyGoes({
         docs: [
            {
               created_at: '2026-12-01T00:00:00.000Z',
               doc_type: 'gcash_history',
               extracted: {
                  transactions: [
                     ['Transfer from 09171112222 to 09183334444', -3000],
                     ['Transfer from 09171112222 to 09183334444', -3500],
                     ['Sent GCash to MariBank', -4000],
                     ['Payment to GLoan', -2000],
                     ['Transfer to Tiny Amount', -50],
                     ['Bills Payment to Meralco', -1200]
                  ].map(([description, amount]) => ({ description, amount, date: '2026-11-10' }))
               }
            }
         ]
      });

   it('an answered recipient shows "They said", the others still say ask', () => {
      const g = goes();
      if (!g) throw new Error('no money picture');
      const html = renderToStaticMarkup(
         createElement(MoneyGoesBlock, { goes: g, said: new Map([['person:9183334444', 'family' as const]]) })
      );
      expect(html).toContain('They said: family');
      expect(html.match(/Ask who this is/g)).toHaveLength(1);
      const plain = renderToStaticMarkup(createElement(MoneyGoesBlock, { goes: g }));
      expect(plain).not.toContain('They said');
      expect(plain.match(/Ask who this is/g)).toHaveLength(2);
   });

   it('one box for each place the money goes, one figure in it, and butter on who to ask about', () => {
      const g = goes();
      if (!g) throw new Error('no money picture');
      const host = document.createElement('div');
      host.innerHTML = renderToStaticMarkup(
         createElement(MoneyGoesBlock, { goes: g, said: new Map([['person:9183334444', 'family' as const]]), narrow: true })
      );
      const kinds = [...host.querySelectorAll<HTMLElement>('.ev-tile[data-kind-row]')];
      expect(kinds.map((k) => k.dataset.kindRow)).toEqual(g.kinds.map((k) => k.kind));
      for (const k of kinds) {
         expect(k.textContent?.match(/₱/g)).toHaveLength(1);
         expect(k.textContent).toMatch(/\d+%/);
         expect(k.querySelectorAll('img[alt=""]')).toHaveLength(1);
      }
      const who = [...host.querySelectorAll<HTMLElement>('.ev-tile[data-recipient]')];
      expect(who).toHaveLength(g.recipients.length);
      for (const w of who) expect(w.textContent?.match(/₱/g)).toHaveLength(1);
      // Answered: no longer butter. Not theirs to explain (a lender): never was.
      const butter = who.filter((w) => w.dataset.tone === 'butter');
      expect(butter.map((w) => [w.dataset.recipient, w.querySelector('[data-ask]') !== null])).toEqual([['account', true]]);
      expect(who.filter((w) => w.querySelector('[data-said]')).map((w) => w.dataset.recipient)).toEqual(['person']);
   });
});

describe('askRows (what the scorecard stores)', () => {
   it('only the recipients marked ask, with the columns of the question and nothing about an answer', () => {
      const goes = buildMoneyGoes({
         docs: [
            {
               created_at: '2026-12-01T00:00:00.000Z',
               doc_type: 'gcash_history',
               extracted: {
                  transactions: [
                     ['Transfer from 09171112222 to 09183334444', -3000],
                     ['Transfer from 09171112222 to 09183334444', -3500],
                     ['Sent GCash to MariBank', -4000],
                     ['Payment to GLoan', -2000],
                     ['Transfer to Tiny Amount', -50],
                     ['Bills Payment to Meralco', -1200]
                  ].map(([description, amount]) => ({ description, amount, date: '2026-11-10' }))
               }
            }
         ]
      });
      const rows = askRows('u-1', goes);
      expect(rows.map((r) => [r.key, r.kind, r.label, r.php, r.times])).toEqual([
         ['person:9183334444', 'person', '0918 ••• 4444', 6500, 2],
         ['account:maribank', 'account', 'Maribank account', 4000, 1]
      ]);
      expect(Object.keys(rows[0]).sort()).toEqual(['key', 'kind', 'label', 'paper', 'php', 'times', 'topic', 'user_id']);
      expect(askRows('u-1', null)).toEqual([]);
   });
});
