// The picture of every page and area of the admin: in the menu, in the bar on top, on All tools, on Home. All made up.
import { createElement as h, type ReactNode } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { ADMIN_ICONS, type AdminTab, ALL_ADMIN_TABS, AREA_ICONS, navGroups } from '@/app/admin/adminNav';
import AdminShell from '@/app/admin/AdminShell';
import { HOME_WORK_KEYS } from '@/app/admin/home/homeData';
import { workArt } from '@/app/admin/home/workArt';
import { BENTO_ICONS } from '@/app/admin/scorecard/BentoIcon';
import ToolsSection from '@/app/admin/ToolsSection';

const draw = (node: ReactNode) => {
   const host = document.createElement('div');
   host.innerHTML = renderToStaticMarkup(h(MemoryRouter, null, node));
   return host;
};
const shell = (activeTab: AdminTab) =>
   draw(
      h(AdminShell, {
         adminName: 'Test',
         adminInitial: 'T',
         groups: navGroups,
         activeTab,
         onSelectTab: () => undefined,
         search: null,
         children: null
      })
   );
const art = (el: Element | null | undefined) => el?.querySelector<HTMLElement>('img')?.dataset.art;
const twice = (names: string[]) => names.filter((name, i) => names.indexOf(name) !== i);

describe('the pictures of the admin pages', () => {
   it('every page and every area has one that exists', () => {
      expect(Object.keys(ADMIN_ICONS).sort()).toEqual([...ALL_ADMIN_TABS].sort());
      expect(Object.keys(AREA_ICONS).sort()).toEqual(navGroups.map((group) => group.id).sort());
      for (const name of [...Object.values(ADMIN_ICONS), ...Object.values(AREA_ICONS)]) expect(BENTO_ICONS).toContain(name);
   });

   it('no two in one list look the same: the menu, and All tools', () => {
      const areas = navGroups.filter((group) => group.items.length > 1);
      const menu = areas.flatMap((group) => [
         AREA_ICONS[group.id],
         ...group.items.filter((item) => !item.hidden && item.id !== 'tools').map((item) => ADMIN_ICONS[item.id])
      ]);
      expect(twice(menu)).toEqual([]);
      expect(twice(navGroups.flatMap((group) => group.items.filter((item) => item.hidden).map((item) => ADMIN_ICONS[item.id])))).toEqual(
         []
      );
   });

   it('the menu: areas at once, pages before their name, and the open page in the bar on top', () => {
      const host = shell('stuck');
      const areas = [...host.querySelectorAll('.bento-side-area')];
      expect(areas.map(art)).toEqual(navGroups.map((group) => AREA_ICONS[group.id]));
      expect(areas.map((el) => el.querySelector('img')?.getAttribute('loading'))).toEqual(areas.map(() => 'eager'));
      const open = host.querySelector('.bento-side-tool[aria-current="page"]');
      expect([art(open), open?.textContent]).toEqual(['hourglass', 'Stuck people']);
      const top = host.querySelector('.bento-top-where');
      expect([art(top), top?.textContent]).toEqual(['hourglass', 'Approvals › Stuck people']);
   });

   it('Home stands alone on top; a page of All tools has its own picture there', () => {
      const where = (tab: AdminTab) => shell(tab).querySelector('.bento-top-where');
      expect([art(where('home')), where('home')?.textContent]).toEqual(['home', 'Home']);
      expect([art(where('relay')), where('relay')?.textContent]).toEqual(['loop', 'All tools › Liquidity Relay']);
   });

   it('All tools: each tool has its picture', () => {
      const host = draw(h(ToolsSection, { groups: navGroups }));
      const seen = [...host.querySelectorAll('a strong')].map((el) => [el.textContent, art(el)]);
      const tools = navGroups.flatMap((group) => group.items).filter((item) => item.hidden);
      expect(seen).toEqual(tools.map((item) => [item.label, ADMIN_ICONS[item.id]]));
   });

   it('Home: every kind of work waiting has one', () => {
      expect(HOME_WORK_KEYS.length).toBeGreaterThan(10);
      for (const key of HOME_WORK_KEYS) expect(workArt(key), key).toBeTruthy();
      expect(workArt('nope')).toBeUndefined();
   });
});
