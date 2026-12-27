import { describe, expect, it } from 'vitest';

import { adminTabPath, ALL_ADMIN_TABS, isAdminTab, navGroups, RETIRED_TABS, retiredTabTarget } from '@/app/admin/adminNav';
import { TAB_HINTS } from '@/app/admin/adminSearchHints';

describe('admin navigation', () => {
   const items = navGroups.flatMap((group) => group.items);
   const navTabs = items.map((item) => item.id);
   const inSidebar = items.filter((item) => !item.hidden);

   it('puts every admin page in exactly one area, so no tool goes missing', () => {
      expect([...navTabs].sort()).toEqual([...ALL_ADMIN_TABS].sort());
      expect(new Set(navTabs).size).toBe(navTabs.length);
   });

   it('keeps the sidebar short: a few areas and fewer than twenty pages', () => {
      expect(navGroups.length).toBeLessThanOrEqual(7);
      expect(inSidebar.length).toBeLessThanOrEqual(20);
   });

   it('opens on Home, with the daily tools ahead of the rarely used ones', () => {
      expect(navGroups[0].items.map((item) => item.id)).toEqual(['home']);
      expect(navGroups[1].items[0].id).toBe('calls');
      // The rarely used tools are all in the last area, behind one page.
      const last = navGroups[navGroups.length - 1];
      expect(last.items.filter((item) => !item.hidden).map((item) => item.id)).toEqual(['tools']);
      for (const group of navGroups.slice(0, -1)) expect(group.items.some((item) => item.hidden)).toBe(false);
   });

   it('gives every tool on the All tools page a heading to sit under', () => {
      for (const item of items.filter((entry) => entry.hidden)) expect(item.section, item.id).toBeTruthy();
   });

   it('says what every page is for, so the search can find it', () => {
      for (const tab of ALL_ADMIN_TABS) expect(TAB_HINTS[tab], tab).toBeTruthy();
      expect(Object.keys(TAB_HINTS).sort()).toEqual([...ALL_ADMIN_TABS].sort());
   });

   it('keeps every old /admin/:tab link working: still a page, or sent to where its work lives now', () => {
      const old = [
         'users', 'relay', 'points', 'trust-points', 'requests', 'refunds', 'chat', 'calendar', 'coming-due', 'defaults', 'call-today',
         'extensions', 'waiting-to-book', 'credit-line-cost', 'mule-risk', 'signups', 'borrower-profile', 'analytics', 'ux-health',
         'on-chain', 'progress', 'demo-platform', 'demo-b2c-dashboard', 'demo-b2c-assets', 'whatsapp', 'old-loan-plans', 'ai-brain', 'bills'
      ];
      for (const tab of old) expect(isAdminTab(tab) || Boolean(retiredTabTarget(tab)), tab).toBe(true);
      expect(isAdminTab('nope')).toBe(false);
      expect(retiredTabTarget('nope')).toBeNull();
   });

   it('sends an old link to a page that exists', () => {
      for (const [from, to] of Object.entries(RETIRED_TABS)) {
         expect(isAdminTab(from), from).toBe(false);
         const tab = to.split('?')[0].replace(/^\/admin\/?/, '') || 'home';
         expect(isAdminTab(tab), `${from} -> ${to}`).toBe(true);
      }
   });

   it('keeps what came after the "?" on an old link, and never redirects a page that exists', () => {
      expect(retiredTabTarget('refunds', '?q=ana')).toBe('/admin/collect?view=refund&q=ana');
      expect(retiredTabTarget('coming-due', '')).toBe('/admin/collect');
      expect(retiredTabTarget('calendar', '?view=other')).toBe('/admin/calls?view=hours');
      expect(retiredTabTarget('users', '?q=ana')).toBeNull();
      expect(retiredTabTarget(undefined)).toBeNull();
   });

   it('gives every page its own address, Home too', () => {
      expect(adminTabPath('home')).toBe('/admin/home');
      expect(adminTabPath('collect')).toBe('/admin/collect');
   });
});
