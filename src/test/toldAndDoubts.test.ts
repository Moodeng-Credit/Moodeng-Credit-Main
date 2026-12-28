// The two blocks round the evidence card say only what needs a look: "What they told us" folds the answers that are fine,
// "What doesn't add up" is one line when nothing was found. Everything here is made up.
import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChecklistItem, EmmaChecklist } from '@/app/admin/scorecard/emmaChecklist';
import { EmmaChecklistBlock } from '@/app/admin/scorecard/EmmaChecklistBlock';
import { NotAddingUpBlock } from '@/app/admin/scorecard/NotAddingUpBlock';

import type { Doubts } from '../../supabase/functions/_shared/notAddingUp';

vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({}) }));
vi.mock('@/app/admin/user/evidenceApi', () => ({ evidenceFileUrl: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const q = (sel: string) => host.querySelector<HTMLElement>(sel);
const draw = (el: ReactElement) => act(() => root.render(el));
const tap = (sel: string) => act(() => q(sel)?.click());
beforeEach(() => {
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});

const KEYS = ['pay', 'payday', 'worktype', 'hours', 'jobstart', 'side', 'home', 'reason', 'apps', 'appwhy', 'gscore', 'backup', 'payback'];
const list = (over: Record<string, Partial<ChecklistItem>> = {}, shot: Partial<ChecklistItem> = {}): EmmaChecklist => {
   const item = (key: string): ChecklistItem => {
      const i: ChecklistItem = { key, label: key, status: 'ok', text: 'Yes', ...over[key] };
      return i.status === 'missing' ? { ...i, text: 'Missing', ask: `Ask ${key}?` } : i;
   };
   const answers = KEYS.map(item);
   return {
      answers,
      papers: [{ key: 'gscore_shot', label: 'GScore screenshot', status: 'ok', text: 'On file', ...shot }],
      answered: answers.filter((a) => a.status === 'ok' || a.status === 'not_needed').length,
      papersHave: 1,
      papersNeeded: 1,
      unknown: 0,
      header: ''
   };
};
const shown = () => [...host.querySelectorAll<HTMLElement>('[data-item]')].map((i) => i.dataset.item);
const more = () => q('[data-testid="emma-more"]');
const told = (c: EmmaChecklist) => draw(h(EmmaChecklistBlock, { checklist: c, narrow: true }));

describe('what they told us', () => {
   it('shows only what is missing or has a warning; the rest unfolds and folds again', () => {
      told(
         list({
            backup: { status: 'missing' },
            home: { check: { mark: 'not_seen', text: 'Not seen in 55 days' } },
            jobstart: { check: { mark: 'said', text: 'Only what they said' } }
         })
      );
      expect(q('[data-testid="emma-header"]')?.outerHTML).toMatch(/^<h3.*What they told us: 12 of 13 answered/);
      expect(shown()).toEqual(['home', 'backup']);
      // Counted in answers: the GScore screenshot unfolds with them and is not one of the 11.
      expect(more()?.textContent).toBe('Show the other 11 answered');
      expect(more()?.getAttribute('aria-expanded')).toBe('false');
      expect(q('[data-testid="emma-copy"]')?.textContent).toBe('Copy missing questions');
      tap('[data-testid="emma-more"]');
      expect(more()?.textContent).toBe('Hide the answered');
      expect(more()?.getAttribute('aria-expanded')).toBe('true');
      expect(document.getElementById(more()?.getAttribute('aria-controls') ?? '')?.children).toHaveLength(12);
      expect(new Set(shown()).size).toBe(14);
      tap('[data-testid="emma-more"]');
      expect(shown()).toEqual(['home', 'backup']);
   });

   it('a warning note, and an answer that was not checked, stay on screen', () => {
      told(
         list({
            apps: { note: { text: 'Said never, but one is in their history', warn: true } },
            pay: { status: 'unknown', text: 'Not checked' }
         })
      );
      expect(shown()).toEqual(['pay', 'apps']);
      expect(more()?.textContent).toBe('Show the other 11 answered');
   });

   it('one missing and no warning: the count is the one in the title', () => {
      told(list({ backup: { status: 'missing' }, side: { status: 'not_needed' } }));
      expect(shown()).toEqual(['backup']);
      expect(more()?.textContent).toBe('Show the 12 answered');
   });

   it('all answered: the title and the control only', () => {
      told(list());
      expect(shown()).toEqual([]);
      expect(host.textContent).toBe('What they told us: 13 of 13 answeredShow the 13 answered');
   });

   it('nothing answered: every row, nothing to unfold', () => {
      told(list(Object.fromEntries(KEYS.map((k) => [k, { status: 'missing' as const }]))));
      expect(shown()).toHaveLength(14);
      expect(more()).toBeNull();
      expect(q('[data-testid="emma-copy"]')).not.toBeNull();
   });
});

describe('what doesn’t add up', () => {
   const doubts = (over: Partial<Doubts>): Doubts => ({ lines: [], clear: [], unread: [], ...over });
   const block = (over: Partial<Doubts>) => draw(h(NotAddingUpBlock, { doubts: doubts(over), narrow: true }));
   const details = () => q('[data-testid="doubt-details"]');

   it('nothing found is one line; Details has what was compared and what could not be', () => {
      block({ clear: ['pay', 'rent'], unread: ['video'] });
      expect(q('[data-testid="not-adding-up"]')?.textContent).toBe('Nothing found that doesn’t add up. 1 not readDetails');
      expect(details()?.getAttribute('aria-expanded')).toBe('false');
      tap('[data-testid="doubt-details"]');
      expect(details()?.getAttribute('aria-expanded')).toBe('true');
      expect(host.textContent).toContain('Compared: pay, rent.');
      expect(host.textContent).toContain('Could not be read, so not compared: video answers.');
   });

   it('never says "nothing found" when nothing was compared', () => {
      block({ unread: ['video'] });
      expect(host.textContent).toBe('Nothing compared yet.Details');
      block({});
      expect(host.textContent).toBe('');
   });

   it('doubts are all on screen, in a box with the strip of a thing to ask', () => {
      block({
         lines: [
            { key: 'debts', topic: 'debts', label: 'Debts', text: 'Says none, the payslip takes one.', ask: 'Ask about it.', file: null }
         ],
         clear: ['pay'],
         unread: ['video']
      });
      expect(q('h2')?.textContent).toBe('What doesn’t add up');
      expect(q('[data-doubt="debts"]')?.textContent).toBe('DebtsSays none, the payslip takes one.Ask about it. ');
      expect(host.textContent).toContain('Could not be read, so not compared: video answers.');
      expect(details()).toBeNull();
      expect(q('[data-testid="not-adding-up"] > .bg-amber-400')).not.toBeNull();
   });
});
