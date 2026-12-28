// The page's own picture in front of its title, on the chips in the bar on top, and in the admin search.
import { createElement as h, type ReactNode } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import AdminSearchResults, { type SearchRow } from '@/app/admin/AdminSearchResults';
import AdminShell, { type AdminDecision } from '@/app/admin/AdminShell';
import ToolsSection from '@/app/admin/ToolsSection';

const draw = (node: ReactNode) => {
   const host = document.createElement('div');
   host.innerHTML = renderToStaticMarkup(h(MemoryRouter, null, node));
   return host;
};
const arts = (el: Element | null) => [...(el?.querySelectorAll('img') ?? [])].map((img) => img.dataset.art);

describe('the picture of a page', () => {
   it('stands before the title, and the words stay the same', () => {
      const title = draw(h(ToolsSection, { groups: [] })).querySelector('h2');
      expect([arts(title), title?.textContent]).toEqual([['toolbox'], 'All tools']);
   });

   it('stands on each chip on top', () => {
      const decisions: AdminDecision[] = [
         { id: 'late', tab: 'collect', label: 'late', count: 2, tone: 'bad' },
         { id: 'calls', tab: 'calls', label: 'calls', count: 1, tone: 'warn' }
      ];
      const host = draw(
         h(AdminShell, {
            adminName: 'Test',
            adminInitial: 'T',
            groups: [],
            activeTab: 'home',
            onSelectTab: () => undefined,
            decisions,
            search: null,
            children: null
         })
      );
      expect([...host.querySelectorAll('.bento-decision')].map((el) => [arts(el), el.textContent])).toEqual([
         [['basket'], '2 late'],
         [['phone'], '1 calls']
      ]);
   });

   it('stands before a page in the search, never before a person', () => {
      const rows: SearchRow[] = [
         { key: 'page:bills', heading: 'Pages', result: { kind: 'page', id: 'bills', title: 'Bills', detail: 'Money' } },
         { key: 'user:x', heading: 'People', result: { kind: 'user', id: 'x', title: 'Sample Person', detail: '' } }
      ];
      const nothing = () => undefined;
      const host = draw(
         h(AdminSearchResults, {
            rows,
            activeKey: null,
            follow: false,
            onHover: nothing,
            onChoose: nothing,
            onNewTab: nothing,
            onExtraLink: nothing
         })
      );
      expect([...host.querySelectorAll('[role="option"]')].map(arts)).toEqual([['receipt'], []]);
   });
});
