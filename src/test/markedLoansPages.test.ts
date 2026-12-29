import { act, createElement as h } from 'react';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openPageCache } from '@/app/admin/adminPageCache';
import { listBorrowerContacts } from '@/app/admin/adminSupabase';
import BorrowerContactsSection from '@/app/admin/BorrowerContactsSection';
import LoanExplorerSection from '@/app/admin/LoanExplorerSection';
import RepaymentPanel from '@/app/admin/RepaymentPanel';
import WhatsAppInboxSection from '@/app/admin/WhatsAppInboxSection';

import { db, draw, loan, LOANS, NOW, scene } from './lateLoansScene';

// A loan the team marked "not counted" is in no late number, on every page (George 2026-12-25). lateLoansScene.ts has 15
// late loans and three of them marked: every page has to say 12, and name the three apart.

vi.mock('@/lib/supabase/client', async () => (await import('./lateLoansScene')).client);
vi.mock('@/app/admin/useAdminLive', () => ({
   AdminLiveRow: ({ children }: { children?: unknown }) => children ?? null,
   useAdminLiveReload: () => undefined
}));

beforeEach(() => {
   vi.useFakeTimers({ toFake: ['Date'] });
   vi.setSystemTime(NOW);
   openPageCache(null);
   scene();
});
afterEach(() => {
   vi.useRealTimers();
});

/** The first read of the marks takes until `arrive()`; the ones after it answer at once. */
function slowMarks(): () => Promise<void> {
   const labels = db.rpc.admin_loan_labels;
   let done: () => void = () => undefined;
   const wait = new Promise<void>((resolve) => (done = resolve));
   let first = true;
   db.rpc.admin_loan_labels = async () => {
      if (first) {
         first = false;
         await wait;
      }
      return labels();
   };
   return () => act(async () => done());
}
const settle = () => act(async () => new Promise<void>((done) => setTimeout(done, 30)));
const press = (page: Awaited<ReturnType<typeof draw>>, words: string) =>
   act(async () => [...page.box.querySelectorAll('button')].find((b) => b.textContent?.trim() === words)?.click());

describe('All loans', () => {
   it('12 overdue; the three marked ones are named apart, and in their own rows', async () => {
      const page = await draw(h(LoanExplorerSection), '/admin/loans?show=overdue');
      expect(await page.shows('12 overdue')).toBe(true);
      expect(page.text()).toContain('3 late, not counted');
      expect(page.text()).not.toMatch(/15 overdue|Could not read/);
      const rows = [...page.box.querySelectorAll('[data-loan]')].map((row) => row.textContent ?? '');
      expect(rows).toHaveLength(15);
      expect(rows.filter((row) => row.includes('not counted'))).toHaveLength(3);
      expect(rows.find((row) => row.includes('Xander Bayabas'))).toContain('Scam, not counted');
      expect(rows.find((row) => row.includes('Zelda Mangga'))).toContain('Separate, not counted');
      expect(rows.find((row) => row.includes('Wigan Santol'))).toContain('Written down, not counted');
      await page.end();
   });

   it('never shows the higher number first, while the marks are still on their way', async () => {
      const arrive = slowMarks();
      const page = await draw(h(LoanExplorerSection), '/admin/loans');
      await settle();
      expect(page.text()).not.toContain('overdue');
      await arrive();
      expect(await page.shows('12 overdue')).toBe(true);
      await page.end();
   });

   it('a slow first read does not fill the table of the filter picked after it', async () => {
      const arrive = slowMarks();
      const page = await draw(h(LoanExplorerSection), '/admin/loans');
      await press(page, 'Paid back');
      expect(await page.shows('1 paid back')).toBe(true);
      await arrive();
      await settle();
      expect(page.text()).not.toContain('overdue');
      expect(page.box.querySelectorAll('[data-loan]')).toHaveLength(1);
      await page.end();
   });

   it('says so when the marks cannot be read: the loans still show, with the higher number', async () => {
      scene({ fail: ['admin_loan_labels'] });
      const page = await draw(h(LoanExplorerSection), '/admin/loans');
      expect(await page.shows('15 overdue')).toBe(true);
      expect(page.text()).toContain('Could not read the “not counted” marks, so those loans are in the overdue number for now.');
      await page.end();
   });
});

describe('Home, "Are people paying us back?"', () => {
   const money = async (dueWords: string) => {
      const page = await draw(h(RepaymentPanel));
      expect(await page.shows(dueWords)).toBe(true);
      await act(async () => page.box.querySelector<HTMLButtonElement>('[data-testid="repay-tile-money"]')?.click());
      return page;
   };
   const names = (page: Awaited<ReturnType<typeof draw>>) =>
      [...page.box.querySelectorAll('[data-testid="repay-left-out"] li')].map((li) => li.textContent);

   // Given since 1 November: one paid, and eleven of the fifteen late loans, two of them marked.
   it('leaves the marked loans out of the numbers and the late list, and names them with why', async () => {
      const page = await money('1 of 10 that came due');
      expect(await page.shows('Late now, biggest first 9')).toBe(true);
      expect(page.text()).toContain('Left out of these numbers: 3 loans we marked as not counted');
      expect(names(page)).toEqual([
         'marikit_duhatSeparate1 loannone due yet',
         'zelda_manggaSeparate1 loan0 of 1 due paid',
         'wigan_santolWritten down1 loan0 of 1 due paid'
      ]);
      expect(page.text()).toMatch(/Everyone ?15%/);
      await page.end();

      scene({ marks: {} });
      const before = await money('1 of 12 that came due');
      expect(await before.shows('Late now, biggest first 11')).toBe(true);
      expect(before.text()).not.toMatch(/Left out|not counted/);
      expect(before.text()).toMatch(/Everyone ?21%/);
      await before.end();
   });

   it('leaves people who got scammed out with everything they borrowed, the paid loan too', async () => {
      scene({ marks: {} });
      db.tables.borrower_categories = [
         { user_id: 'u-paid', category: 'scammed' },
         { user_id: 'u1', category: 'mahjid_program' },
         { user_id: 'u1', category: 'scammed' }
      ];
      const page = await money('0 of 10 that came due');
      expect(page.text()).toContain('Left out of these numbers: 2 people who got scammed');
      expect(names(page)).toEqual(['late_number1Got scammed1 loan0 of 1 due paid', 'pilar_kalamansiGot scammed1 loan1 of 1 due paid']);
      await page.end();
   });

   it.each(['loan_not_counted', 'borrower_categories'])('when %s cannot be read everyone is counted, and it says so', async (table) => {
      db.fail.add(table);
      const page = await money('1 of 12 that came due');
      expect(await page.shows('Late now, biggest first 11')).toBe(true);
      expect(page.text()).toMatch(/Loans paid back.*New borrowers late.*Money back.*On auto-pay/s);
      expect(page.text()).toContain('everyone is in these numbers for now');
      expect(page.text()).not.toMatch(/Couldn't load|Left out of these/);
      await page.end();
   });
});

describe('Borrower contacts', () => {
   it('"Late / overdue" holds the 12 who count, without the three marked', async () => {
      const page = await draw(h(BorrowerContactsSection), '/admin/borrower-contacts');
      expect(await page.shows('Late / overdue (12)')).toBe(true);
      expect(page.text().match(/Overdue now \(1\)/g)).toHaveLength(12);
      expect(
         page
            .text()
            .match(/(Scam|Separate|Written down), not counted/g)
            ?.sort()
      ).toEqual(['Scam, not counted', 'Separate, not counted', 'Written down, not counted']);
      await page.end();
   });

   it('someone with a marked loan stays in it for a loan that counts, or for paying back late before', async () => {
      scene({
         loans: [
            ...LOANS,
            loan('l-second', 'u-scam', 30, -3),
            loan('l-before', 'u-written', 20, -60, { repayment_status: 'Paid', repaid_amount: 20, repaid_at: '2026-11-05T03:00:00Z' })
         ]
      });
      const rows = await listBorrowerContacts();
      const of = (id: string) => rows.find((row) => row.id === id);
      expect(of('u-scam')).toMatchObject({ overdueNowCount: 1, lateNotCounted: ['scam'] });
      expect(of('u-written')).toMatchObject({ overdueNowCount: 0, repaidLateCount: 1, lateNotCounted: ['written_down'] });
      expect(of('u-separate')).toMatchObject({ overdueNowCount: 0, repaidLateCount: 0, lateNotCounted: ['separate'] });
      // Marked, but not late yet: nothing to say.
      expect(of('u-soon')).toMatchObject({ overdueNowCount: 0, lateNotCounted: [] });
   });

   it('the list still opens when the marks cannot be read, with every late loan in it', async () => {
      scene({ fail: ['admin_loan_labels'] });
      const rows = await listBorrowerContacts();
      expect(rows.filter((row) => row.overdueNowCount > 0)).toHaveLength(15);
   });

   it('stays at 12 when the marks cannot be read again later', async () => {
      openPageCache('admin-1');
      const page = await draw(h(BorrowerContactsSection), '/admin/borrower-contacts');
      expect(await page.shows('Late / overdue (12)')).toBe(true);
      db.fail.add('admin_loan_labels');
      await press(page, 'Refresh');
      await settle();
      expect(page.text()).toContain('Late / overdue (12)');
      await page.end();
   });
});

describe('WhatsApp', () => {
   const names = (page: Awaited<ReturnType<typeof draw>>) => ['Xander', 'Zelda', 'Wigan'].filter((name) => page.text().includes(name));
   const openLate = async (page: Awaited<ReturnType<typeof draw>>) => {
      const button = [...page.box.querySelectorAll('button')].find((b) => /^Late \d+$/.test(b.textContent ?? ''));
      await act(async () => button?.click());
   };

   it('"Late" lists the 12 who count; the three marked are still under All', async () => {
      const page = await draw(h(WhatsAppInboxSection), '/admin/whatsapp');
      expect(await page.shows('Late 12')).toBe(true);
      expect(names(page)).toHaveLength(3);
      await openLate(page);
      expect(page.text()).toContain('12 of 17 chats');
      expect(page.text()).not.toContain('could not read');
      expect(names(page)).toEqual([]);
      await page.end();
   });

   it('someone with a marked loan stays under "Late" for another late loan that counts', async () => {
      scene({ loans: [...LOANS, loan('l-second', 'u-scam', 30, -3)] });
      const page = await draw(h(WhatsAppInboxSection), '/admin/whatsapp');
      await page.shows(/Late 1[0-9]/);
      await openLate(page);
      expect(await page.shows('Xander')).toBe(true);
      expect(names(page)).toEqual(['Xander']);
      await page.end();
   });

   it('leaves nobody out when the marks cannot be read, and says so', async () => {
      scene({ fail: ['admin_loan_labels'] });
      const page = await draw(h(WhatsAppInboxSection), '/admin/whatsapp');
      expect(await page.shows('Late 15')).toBe(true);
      await openLate(page);
      expect(page.text()).toContain('could not read the “not counted” marks');
      // Readable again: "Refresh" is enough.
      db.fail.clear();
      await press(page, 'Refresh');
      expect(await page.shows('Late 12')).toBe(true);
      expect(page.text()).not.toContain('could not read');
      await page.end();
   });

   it('never shows the higher number first, while the marks are still on their way', async () => {
      const arrive = slowMarks();
      const page = await draw(h(WhatsAppInboxSection), '/admin/whatsapp');
      await settle();
      expect(page.text()).not.toContain('Late 15');
      expect(names(page)).toEqual([]);
      await arrive();
      expect(await page.shows('Late 12')).toBe(true);
      await page.end();
   });

   it('the next day the late list is worked out again, for the loans that count too', async () => {
      // Marked and late, with a second loan that counts and is due today.
      scene({ loans: [...LOANS, loan('l-second', 'u-scam', 30, 0)] });
      const page = await draw(h(WhatsAppInboxSection), '/admin/whatsapp');
      expect(await page.shows('Late 12')).toBe(true);
      await openLate(page);
      expect(names(page)).toEqual([]);
      vi.setSystemTime(NOW + 86_400_000);
      await press(page, 'Refresh');
      expect(await page.shows('Xander')).toBe(true);
      await page.end();
   });
});
