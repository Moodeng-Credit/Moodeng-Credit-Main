// The Mahjid call list on /follow-up. Made-up people only.
import { act, createElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import MahjidCalls from '@/app/follow-up/MahjidCalls';
import {
   groupMahjid,
   mahjidProgress,
   mahjidResultLine,
   type MahjidRow,
   mahjidSpeech,
   parseMahjidList,
   withAnswer
} from '@/lib/mahjidCalls';

const db = vi.hoisted(() => ({ rows: [] as unknown[], calls: [] as Array<[string, unknown]>, error: null as unknown }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: (name: string, args?: unknown) => {
         db.calls.push([name, args]);
         return Promise.resolve(
            name === 'followup_mahjid_list'
               ? { data: { allowed: true, rows: db.rows }, error: null }
               : { data: db.error ? null : { ok: true }, error: db.error }
         );
      }
   })
}));

const NOW = new Date('2026-12-22T04:00:00Z'); // noon in Manila
const TODAY = '2026-12-22T02:00:00Z';
const raw = [
   {
      key: 'late',
      first_name: 'Ana',
      full_name: 'Ana Sample',
      phone: '639170000001',
      phone_ok: true,
      owed: 22,
      due_on: '2026-12-17',
      days_late: 5
   },
   { key: 'free', first_name: 'Ben', phone: '639170000002', phone_ok: true },
   { key: 'nophone', first_name: 'Cy', owed: 16.5, due_on: '2026-12-28' },
   { key: 'missed', first_name: 'Dee', phone: '639170000004', result: 'no_answer', called_at: TODAY, by: 'You', tries: 1 },
   { key: 'missed-before', first_name: 'Eve', phone: '639170000005', result: 'no_answer', called_at: '2026-12-21T02:00:00Z', tries: 1 },
   {
      key: 'paid',
      first_name: 'Fay',
      phone: '639170000006',
      result: 'paid_outside',
      amount_php: 1060,
      paid_on: '2026-12-20',
      called_at: TODAY,
      by: 'Kay'
   },
   { key: 'wrong', first_name: 'Gus', phone: '639170000007', result: 'wrong_number', called_at: TODAY },
   { key: 'ok', first_name: 'Hal', phone: '639170000008', result: 'not_paid', called_at: TODAY },
   {
      key: 'talked',
      first_name: 'Ida',
      phone: '639170000009',
      phone_ok: true,
      owed: 22,
      due_on: '2026-12-12',
      days_late: 10,
      result: 'contacted',
      called_at: TODAY,
      by: 'George'
   }
];
const rows = parseMahjidList({ allowed: true, rows: raw })!;
const by = (key: string) => rows.find((r) => r.key === key)!;

describe('Mahjid list: data', () => {
   it('not allowed or odd = null; rows without a key are dropped', () => {
      expect(parseMahjidList(null)).toBeNull();
      expect(parseMahjidList({ allowed: false, rows: [] })).toBeNull();
      expect(parseMahjidList({ allowed: true, rows: [null, {}, { key: 'a', phone: '12' }] })).toMatchObject([
         { key: 'a', phone: null, owed: null }
      ]);
   });
   it('puts everyone in exactly one group', () => {
      const g = groupMahjid(rows, NOW);
      expect(Object.fromEntries(Object.entries(g).map(([k, v]) => [k, (v as MahjidRow[]).map((r) => r.key)]))).toEqual({
         owes: ['late'],
         others: ['free', 'missed-before'],
         tomorrow: ['missed'],
         no_phone: ['nophone', 'wrong'],
         paid: ['paid'],
         done: ['ok'],
         contacted: ['talked']
      });
   });
   it('progress and result lines', () => {
      expect(mahjidProgress(rows)).toBe('2 of 8 answered · 1 paid someone (₱1,060)');
      expect(mahjidResultLine(by('paid'))).toBe('Paid someone ₱1,060 on Dec 20 · Kay, Dec 22');
      expect(mahjidResultLine(by('talked'))).toBe('George already contacted them');
      expect(mahjidResultLine(by('late'))).toBeNull();
   });
   it('an amount is kept only when they paid someone', () => {
      const a = { result: 'not_paid' as const, amount_php: 500, paid_on: '2026-12-20', note: ' ' };
      expect(withAnswer(by('late'), a, NOW)).toMatchObject({ result: 'not_paid', amount_php: null, paid_on: null, note: null, tries: 1 });
   });
   it('the speech names the person and their loan, and never a loan on an unconfirmed number', () => {
      const en = mahjidSpeech(by('late'), 'english').lines.join(' ');
      expect(en).toContain('am I talking to Ana?');
      expect(en).toContain('$22.00 was due on Dec 17');
      expect(mahjidSpeech(by('late'), 'taglish').lines.join(' ')).toContain('$22.00 ay due noong Dec 17');
      expect(mahjidSpeech({ ...by('late'), phone_ok: false }, 'english').lines.join(' ')).not.toContain('$22');
      expect(mahjidSpeech(by('free'), 'english').lines.join(' ')).not.toContain('$');
   });
});

describe('Mahjid list: page', () => {
   let container: HTMLDivElement;
   let root: Root;
   const card = (name: string) => Array.from(container.querySelectorAll('li')).find((li) => li.textContent?.includes(name))!;
   const button = (el: HTMLElement, label: string) => Array.from(el.querySelectorAll('button')).find((b) => b.textContent === label)!;
   const click = (el: HTMLElement) => act(async () => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));

   beforeEach(async () => {
      (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      db.rows = raw;
      db.calls = [];
      db.error = null;
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(MahjidCalls, { userId: 'u' }))));
      for (let i = 0; i < 10 && container.querySelector('[aria-busy]'); i++) await act(() => new Promise((r) => setTimeout(r, 0)));
   });
   afterEach(() => {
      act(() => root.unmount());
      container.remove();
   });

   it('someone George already contacted: shown, no call button, nothing to tap', () => {
      const c = card('Ida');
      expect(c.textContent).toContain('George already contacted them');
      expect(c.querySelectorAll('a, button')).toHaveLength(0);
   });
   it('a call opens the speech, and Save sends the answer', async () => {
      expect(card('Ana Sample').querySelector('a')!.getAttribute('href')).toBe('tel:+639170000001');
      await click(button(card('Ana Sample'), 'What to say'));
      expect(card('Ana Sample').querySelector('[data-testid="mahjid-speech"]')!.textContent).toContain('si Ana po ba ito?');
      await click(button(card('Ana Sample'), 'Save'));
      expect(card('Ana Sample').textContent).toContain('Tap what happened first');
      await click(button(card('Ana Sample'), 'Paid nobody'));
      await click(button(card('Ana Sample'), 'Save'));
      expect(db.calls).toContainEqual([
         'followup_mahjid_save',
         { p_key: 'late', p_result: 'not_paid', p_amount_php: null, p_paid_on: null, p_note: null }
      ]);
   });
   it('a failed save says so and keeps the answer open', async () => {
      db.error = { code: 'x' };
      await click(button(card('Ana Sample'), 'What to say'));
      await click(button(card('Ana Sample'), 'No answer'));
      await click(button(card('Ana Sample'), 'Save'));
      expect(card('Ana Sample').textContent).toContain('Not saved.');
   });
});
