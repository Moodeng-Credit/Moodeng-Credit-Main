// Morning Rush: the flame for serving in a row, the two tiles, and the one how-to card (2027-01-02).
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: 'en' }) }));

import { NewsCard } from '@/views/tansan/rush/Cards';
import { parseState, type RushState, todayOf } from '@/views/tansan/rush/api';
import { HOW_NEWS, newsOf } from '@/views/tansan/rush/model';
import type { Cue } from '@/views/tansan/rush/sim';
import { flameSize, streakAfter } from '@/views/tansan/rush/streak';
import { rushT } from '@/views/tansan/rush/strings';
import { RushTile } from '@/views/tansan/rush/Tile';
import { createRushServer, levelRows } from '@/test/rushServer';

const run = (cues: string) => {
   const K: Record<string, Cue['k']> = { s: 'served', o: 'oops', m: 'missed', g: 'give', b: 'bake', c: 'come' };
   let n = 0;
   return [...cues].map((c) => (n = streakAfter(n, { k: K[c] } as Pick<Cue, 'k'>) ?? n));
};

describe('served in a row', () => {
   it('counts the served, and nothing else moves it', () => {
      expect(run('gsbcgsggs')).toEqual([0, 1, 1, 1, 1, 2, 2, 2, 3]);
   });
   it('a wrong bread or someone who leaves without ends it, and it begins again', () => {
      expect(run('sssos')).toEqual([1, 2, 3, 0, 1]);
      expect(run('ssms')).toEqual([1, 2, 0, 1]);
   });
   it('a flame from 3, a step bigger at 6 and at 10', () => {
      expect([0, 2, 3, 5, 6, 9, 10, 40].map(flameSize)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
   });
});

describe("today's rush on the tile", () => {
   const ask = (over: object) => todayOf(parseState(createRushServer(levelRows(), over).answer('rush_state', {})) as RushState);
   const tile = (today: ReturnType<typeof ask>, lang: 'en' | 'fil' = 'en') =>
      renderToStaticMarkup(h(MemoryRouter, null, h(RushTile, { t: rushT(lang), today })));
   it('not open to her yet: the tile as it was', () => {
      expect(ask({ stars: { 1: 3 } })).toBeNull();
      expect(tile(null)).toContain('href="/play/rush"');
      expect(tile(null)).toContain("Serve Moodeng&#x27;s customers");
   });
   it('ready: the dot, the line, and straight to it', () => {
      const today = ask({ stars: { 5: 1 } });
      expect(today).toBe('ready');
      expect(tile(today)).toContain('href="/play/rush?today=1"');
      expect(tile(today)).toContain('Today&#x27;s rush is ready');
      expect(tile(today, 'fil')).toContain('Handa na ang rush ngayong araw');
   });
   it('done', () => {
      const today = ask({ stars: { 5: 1 }, dayParts: 2 });
      expect(today).toBe('done');
      expect(tile(today)).toContain('Done for today');
      expect(tile(today)).toContain('href="/play/rush"');
   });
});

describe('how to play', () => {
   it('one card: what comes before level 1 is what the button opens', () => {
      expect(newsOf({ level: 1 } as never, undefined)).toBe(HOW_NEWS);
      const card = renderToStaticMarkup(h(NewsCard, { news: HOW_NEWS, title: '', t: rushT('en'), rm: false, busy: false, onGo: () => {}, onClose: () => {} }));
      for (const line of ['How to play', 'Tap the bread your customer wants.', 'Serve everyone before they leave.', 'Free to play. Stars give Pandesal.', 'Got it'])
         expect(card).toContain(line);
   });
});
