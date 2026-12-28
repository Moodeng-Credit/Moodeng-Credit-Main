// What every admin page starts with: the title row, the chips and the parts that open on a tap (bento/BentoPage.tsx).
import { createElement as h, type ReactNode } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { BentoChips, BentoFold, BentoPageHead } from '@/app/admin/bento/BentoPage';

const draw = (node: ReactNode) => {
   const host = document.createElement('div');
   host.innerHTML = renderToStaticMarkup(node);
   return host;
};

describe('the start of an admin page', () => {
   it('shows the title and its picture, and keeps the explanation shut', () => {
      const host = draw(h(BentoPageHead, { tab: 'bills', title: 'Bills', help: 'What we owe.' }));
      expect(host.querySelector('h1')?.textContent).toBe('Bills');
      expect(host.querySelector('h1 img')).not.toBeNull();
      expect(host.querySelector('.bento-head-help')?.getAttribute('aria-expanded')).toBe('false');
      expect(host.textContent).not.toContain('What we owe.');
   });

   it('says which filter is on, and shows a count of 0', () => {
      const chips = [
         { id: 'mine', label: 'Needs you', count: 0 },
         { id: 'all', label: 'Everything' }
      ] as const;
      const host = draw(h(BentoChips, { label: 'Show', chips, picked: 'mine', onPick: () => undefined }));
      expect([...host.querySelectorAll('button')].map((b) => [b.getAttribute('aria-pressed'), b.textContent])).toEqual([
         ['true', 'Needs you0'],
         ['false', 'Everything']
      ]);
   });

   it('puts what is folded on the page only while it is open', () => {
      const shut = draw(h(BentoFold, { title: 'What our AI wrote', hint: '6 lines', children: 'Long text' }));
      expect(shut.textContent).toBe('What our AI wrote6 lines');
      const open = draw(h(BentoFold, { title: 'What our AI wrote', hint: '6 lines', startOpen: true, children: 'Long text' }));
      expect(open.textContent).toBe('What our AI wroteLong text');
   });
});
