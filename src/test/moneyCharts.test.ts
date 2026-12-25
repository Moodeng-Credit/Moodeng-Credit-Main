import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addDays, niceTicks, updatedWords, usdCompact, weekStart } from '@/app/admin/charts/chartModel';
import DueCalendarChart from '@/app/admin/charts/DueCalendarChart';
import LateAgingChart from '@/app/admin/charts/LateAgingChart';

type ReactActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
(globalThis as ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const show = (element: ReturnType<typeof createElement>) => act(async () => root.render(element));
beforeEach(() => {
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});
afterEach(async () => {
   await act(async () => root.unmount());
   host.remove();
});

describe('chart words and steps', () => {
   it('rounds axis steps up past the biggest number', () => {
      expect(niceTicks(130)).toEqual([0, 50, 100, 150]);
      expect(niceTicks(0)).toEqual([0, 1]);
      expect(niceTicks(3, 4, true)).toEqual([0, 1, 2, 3]);
   });
   it('says money, weeks and time shortly', () => {
      expect([usdCompact(950), usdCompact(1240), usdCompact(12_400)]).toEqual(['$950', '$1.2K', '$12K']);
      expect([weekStart('2026-12-25'), weekStart('2026-12-21'), addDays('2026-12-31', 1)]).toEqual(['2026-12-21', '2026-12-21', '2027-01-01']);
      expect(updatedWords(0, 4 * 60_000)).toBe('Updated 4 min ago');
   });
});

describe('late aging chart', () => {
   const bands = [
      { key: 'today', label: 'Due today', people: 0, dollars: 0, tone: 'soon' as const },
      { key: '1-3', label: '1–3 days late', people: 1, dollars: 50, tone: 'warn' as const },
      { key: '30+', label: '30+ days late', people: 4, dollars: 200, tone: 'bad' as const }
   ];
   it('draws dollars as the bar, people as the words, and picks a band', async () => {
      const onPick = vi.fn();
      await show(createElement(LateAgingChart, { bands, activeKey: '30+', onPick }));
      const rows = [...host.querySelectorAll('button')];
      expect(rows.map((b) => b.getAttribute('aria-label'))).toEqual([
         'Due today: 0 people, $0',
         '1–3 days late: 1 person, $50',
         '30+ days late: 4 people, $200'
      ]);
      expect(host.textContent).toContain('Nobody');
      expect(rows[2].getAttribute('aria-pressed')).toBe('true');
      expect(rows[1].getAttribute('data-dim')).toBe('true');
      await act(async () => rows[1].click());
      expect(onPick).toHaveBeenCalledWith('1-3');
   });
   it('has no buttons without onPick and survives no bands', async () => {
      await show(createElement(LateAgingChart, { bands, compact: true }));
      expect(host.querySelectorAll('button')).toHaveLength(0);
      await show(createElement(LateAgingChart, { bands: [] }));
      expect(host.querySelectorAll('li')).toHaveLength(0);
   });
});

describe('due calendar chart', () => {
   const days = [
      { date: '2026-12-28', label: 'Mon 28', people: 2, dollars: 40, isToday: true },
      { date: '2026-12-29', label: 'Tue 29', people: 0, dollars: 0 },
      { date: '2026-12-30', label: 'Wed 30', people: 1, dollars: 1200 }
   ];
   it('marks today, says it in words, and picks a day', async () => {
      const onPick = vi.fn();
      await show(createElement(DueCalendarChart, { days, onPick }));
      const said = () => host.querySelector('[data-testid="due-calendar-said"]')?.textContent;
      const cols = [...host.querySelectorAll('button')];
      expect(cols[0].getAttribute('data-today')).toBe('true');
      expect(said()).toBe('Today, Mon 28: 2 people, $40');
      await act(async () => cols[2].click());
      expect(onPick).toHaveBeenCalledWith('2026-12-30');
      await show(createElement(DueCalendarChart, { days, onPick, activeDate: '2026-12-29' }));
      expect(said()).toBe('Tue 29: nothing due');
   });
   it('survives no days', async () => {
      await show(createElement(DueCalendarChart, { days: [], compact: true }));
      expect(host.querySelectorAll('li')).toHaveLength(0);
   });
});
