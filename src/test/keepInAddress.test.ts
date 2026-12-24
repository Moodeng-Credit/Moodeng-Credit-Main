import { act, createElement as h } from 'react';

import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { useKeepInAddress, withValues } from '@/app/admin/trail/useKeepInAddress';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('a filter kept in the address', () => {
   it('writes what is set, takes out what is empty and leaves the rest alone', () => {
      expect(withValues(new URLSearchParams('user=a&show=repaid'), { show: '', find: 'sample' }).toString()).toBe('user=a&find=sample');
   });

   it('follows the page', async () => {
      let address = '';
      const Page = ({ show }: { show: string }) => {
         useKeepInAddress({ show });
         address = useLocation().search;
         return null;
      };
      const root = createRoot(document.createElement('div'));
      const draw = (show: string) =>
         act(async () => root.render(h(MemoryRouter, { initialEntries: ['/admin/loans?user=a'] }, h(Page, { show }))));
      await draw('');
      expect(address).toBe('?user=a');
      await draw('overdue');
      expect(address).toBe('?user=a&show=overdue');
      await draw('');
      expect(address).toBe('?user=a');
      await act(async () => root.unmount());
   });
});
