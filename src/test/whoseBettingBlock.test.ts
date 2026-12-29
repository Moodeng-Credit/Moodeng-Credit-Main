// "Whose betting" on the person page. Everything here is made up.
import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { WhoseBettingBlock } from '@/app/admin/scorecard/WhoseBettingBlock';

import { betFacts, factLines, savedWhose, settleWhose, type Whose, whoseLines } from '../../supabase/functions/_shared/betWhose';

describe('whose betting it looks like', () => {
   it('shows their words, that a partner can’t be proved, and that a person decides', () => {
      const facts = betFacts([]);
      const talk = [{ n: 1, who: 'them' as const, where: 'Messenger', at: '2026-12-02T01:00:00Z', text: 'my cousin plays here' }];
      const raw = { says: 'family', said: [{ line: 1, words: 'my cousin plays here' }], money: 'cant_tell', next: 'none' };
      const saved = savedWhose({ whose: settleWhose(raw, facts, talk), facts, read_at: '2026-12-02T02:00:00Z' });
      const html = renderToStaticMarkup(createElement(WhoseBettingBlock, saved!));
      for (const words of ['We can’t prove that', 'my cousin plays here', 'You decide', 'ph-no-capture', 'Looked at on 2 Dec'])
         expect(html).toContain(words);
   });

   it('in parts, in reading order, with every word of the lines and no emoji', () => {
      const none = betFacts([]);
      const facts = {
         ...none,
         from: '2026-11-01',
         to: '2026-11-30',
         lines: 120,
         timed: 120,
         bets: {
            n: 42,
            timed: 42,
            php: 8400,
            typical: 200,
            sites: [
               { name: 'TestGameZone', n: 30 },
               { name: 'SampleSlots', n: 12 }
            ]
         },
         row: 21,
         night: 9,
         fed: { n: 2, people: 2 }
      };
      const said = (words: string) => ({ words, where: 'Messenger', at: '2026-12-02T01:00:00Z' });
      const whose: Whose = {
         result: 'family',
         says: 'family',
         said: [said('my cousin plays here')],
         money: 'own_play',
         pro: ['size', 'row'],
         con: ['fed'],
         clash: [{ quote: said('I never bet'), fact: 'night', other: null, why: 'They say no.' }],
         next: 'partner_account'
      };
      const host = document.createElement('div');
      host.innerHTML = renderToStaticMarkup(createElement(WhoseBettingBlock, { whose, facts, at: '2026-12-02T02:00:00Z' }));
      const boxes = [...host.querySelectorAll<HTMLElement>('[data-box]')];
      expect(boxes.map((b) => [b.dataset.tone, b.querySelector('h4')?.textContent])).toEqual([
         ['rice', 'What they said'],
         ['white', 'What the money shows'],
         ['blush', 'Does not fit'],
         ['butter', 'To settle it']
      ]);
      expect([...boxes[1].querySelectorAll('.ev-tile')].map((t) => t.textContent)).toEqual([
         'Bets42',
         'In all₱8,400',
         'Most oftenabout ₱200',
         'Betting names2TestGameZone, SampleSlots'
      ]);
      expect(host.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
      // Nothing the team's lines say gets lost: each piece is somewhere. The counts are in the boxes instead.
      const size = factLines(facts).find((f) => f.id === 'size')?.text ?? '';
      const flat = (t: string) => t.replace(/[^\p{L}\p{N}₱]+/gu, ' ').trim();
      const drawn = flat([...host.querySelectorAll('p, li, h4')].map((e) => e.textContent).join(' '));
      for (const line of whoseLines(whose, facts))
         for (const piece of line
            .replace(size, '')
            .split(/[:;] |\. (?=[A-Z])/)
            .map(flat)
            .filter(Boolean))
            if (!['They said', 'Whose betting'].includes(piece)) expect(drawn, piece).toContain(piece);
   });
});
