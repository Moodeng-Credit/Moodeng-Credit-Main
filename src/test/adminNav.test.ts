import { describe, expect, it } from 'vitest';

import { ALL_ADMIN_TABS, isAdminTab, navGroups } from '@/app/admin/adminNav';

describe('admin navigation', () => {
   const navTabs = navGroups.flatMap((group) => group.items.map((item) => item.id));

   it('puts every admin tab in exactly one sidebar area, so no tool goes missing', () => {
      expect([...navTabs].sort()).toEqual([...ALL_ADMIN_TABS].sort());
      expect(new Set(navTabs).size).toBe(navTabs.length);
   });

   it('keeps the sidebar short', () => {
      expect(navGroups.length).toBeLessThanOrEqual(7);
   });

   it('keeps existing /admin/:tab links valid', () => {
      for (const tab of ['users', 'relay', 'points', 'trust-points', 'requests', 'refunds', 'chat', 'calendar']) {
         expect(isAdminTab(tab)).toBe(true);
      }
      expect(isAdminTab('nope')).toBe(false);
   });

   it('opens on Home, with the daily tools ahead of the rarely used ones', () => {
      expect(navGroups[0].items.map((item) => item.id)).toEqual(['home']);
      expect(navGroups[1].items[0].id).toBe('calls');
      // Old demos live in the last area, not among the daily tools.
      const last = navGroups[navGroups.length - 1];
      for (const tab of ALL_ADMIN_TABS.filter((id) => id.startsWith('demo-'))) {
         expect(last.items.some((item) => item.id === tab)).toBe(true);
      }
   });
});
