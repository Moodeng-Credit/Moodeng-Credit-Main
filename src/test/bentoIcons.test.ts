// The little pictures of the admin and the colours of the boxes they are in. Every figure here is made up.
import { createElement as h } from 'react';

import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { BENTO_ICONS, BentoIcon } from '@/app/admin/scorecard/BentoIcon';
import { EvidenceCardBody } from '@/app/admin/scorecard/EvidenceCard';
import type { GlanceTile } from '@/app/admin/scorecard/glance';
import { GlanceTiles } from '@/app/admin/scorecard/GlanceTiles';
import type { Scorecard } from '@/app/admin/scorecard/scorecardModel';
import { Stat, StatGrid } from '@/app/admin/scorecard/StatTiles';

const draw = (html: string) => {
   const host = document.createElement('div');
   host.innerHTML = html;
   return host;
};
const art = (el: Element | null) => el?.querySelector<HTMLElement>('img')?.dataset.art;

describe('the pictures', () => {
   it('every name has a file, and every file a name', () => {
      // The folder is shared: the ads page keeps its own pictures there (ads-*.webp, see ads/AdsIcon.tsx).
      const files = readdirSync(join(process.cwd(), 'public/icons/bento')).filter((f) => f.endsWith('.webp') && !f.startsWith('ads-'));
      expect(files.map((f) => f.replace('.webp', '')).sort()).toEqual([...BENTO_ICONS].sort());
      expect(BENTO_ICONS.filter((name) => name.startsWith('ads-'))).toEqual([]);
   });
   it('only decorate, and wait until they are near the screen', () => {
      const img = draw(renderToStaticMarkup(h(BentoIcon, { name: 'pay' }))).querySelector('img');
      expect([img?.getAttribute('alt'), img?.getAttribute('aria-hidden'), img?.getAttribute('loading')]).toEqual(['', 'true', 'lazy']);
      expect(img?.getAttribute('src')).toBe('/icons/bento/pay.webp');
   });
   it('a part of the bar keeps its colour next to its picture', () => {
      const host = draw(
         renderToStaticMarkup(h(StatGrid, null, h(Stat, { label: 'Loans', art: 'loan', fill: 'bg-red-500', children: '₱600' })))
      );
      expect(host.querySelector('.ev-key')?.className).toContain('bg-red-500');
      expect(art(host.querySelector('dt'))).toBe('loan');
   });
});

describe('the four figures', () => {
   const tile = (key: GlanceTile['key'], warn = false): GlanceTile => ({ key, label: key, value: '₱1', line: 'x', warn, row: 'left' });
   const tones = (warn: boolean) => {
      const tiles = [tile('pay', warn), tile('left', warn), tile('who'), tile('betting', warn)];
      const host = draw(renderToStaticMarkup(h(GlanceTiles, { tiles, onGo: () => undefined })));
      return [...host.querySelectorAll<HTMLElement>('[data-tile]')].map((b) => [b.dataset.tone, art(b)]);
   };
   it('the pay is the dark one; butter only on what needs a question', () => {
      expect(tones(false)).toEqual([
         ['nori', 'pay'],
         ['rice', 'piggy'],
         ['rice', 'family'],
         ['rice', 'dice']
      ]);
      expect(tones(true).map(([tone]) => tone)).toEqual(['nori', 'butter', 'rice', 'butter']);
   });
});

describe('the rows', () => {
   it('each has its picture, and a gap has no colour', () => {
      const cells = ['gambling', 'job', 'identity', 'accounts', 'fraud', 'repays'].map((key) => ({
         key,
         label: key,
         group: 'person',
         score: null,
         fact: 'Not known yet'
      }));
      const card = { cells, weakMusts: [], billPhotos: [], last5: [], verdict: null, income: null, goes: null, household: null };
      const host = draw(
         renderToStaticMarkup(h(EvidenceCardBody, { card: card as unknown as Scorecard, checklist: null, user: null, narrow: true }))
      );
      const rows = [...host.querySelectorAll<HTMLElement>('[data-cell]')];
      expect(Object.fromEntries(rows.map((c) => [c.dataset.cell, art(c)]))).toEqual({
         payslip: 'payslip',
         history: 'history',
         landing: 'landing',
         route: 'bank',
         payday: 'payday',
         bills: 'home',
         gambling: 'dice',
         left: 'piggy',
         job: 'job',
         identity: 'idcard',
         accounts: 'link',
         fraud: 'flag',
         repays: 'medal'
      });
      for (const c of rows)
         if (['missing', 'not_asked', 'waiting', 'none'].includes(c.dataset.state ?? '')) expect(c.dataset.tone).toBe('white');
   });
});
