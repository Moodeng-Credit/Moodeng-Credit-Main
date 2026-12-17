// EVIDENCE read-then-ask after the STATEMENT step (switch evidence_signup), mounted: the real IntakeFlow with the step
// stubbed. A 30-day GCash history read there carries the GCash card's questions (server statementRead.ts): "Here is what
// I see", then the questions one at a time ("Not sure" included), ids only to the server, then the cards go on. With
// the switch off the same result goes on at once, as today. Everyone here is made up.
import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import IntakeFlow from '@/app/screen/intake/IntakeFlow';
import type { IntakeAnswers, IntakeRead } from '@/lib/intake/cards';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const step = vi.hoisted(() => ({ result: null as unknown, mounted: 0 }));
vi.mock('@/components/statement/StatementStep', () => ({
   default: ({ onDone }: { onDone: (r: unknown) => void }) => {
      step.mounted++;
      return h('button', { 'data-testid': 'stub-statement', onClick: () => onDone(step.result) }, 'statement');
   }
}));
vi.mock('@/app/screen/intake/InterviewFlow', () => ({ default: () => h('div', { 'data-testid': 'stub-interview' }, 'interview') }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({}), isSupabaseBrowserConfigured: () => false }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn(), identify: vi.fn() } }));
vi.mock('@/lib/analytics/prescreenSteps', () => ({ trackPrescreenStep: vi.fn() }));
vi.mock('@/lib/intake/interviewApi', () => ({}));

const SWITCHES = { signup: true as boolean, business: false, appsRecording: false, dashboard: false };
vi.mock('@/hooks/useEvidenceSwitches', () => ({ useEvidenceSwitches: () => SWITCHES }));
vi.mock('@/lib/evidenceSwitches', async (orig) => ({ ...(await orig<object>()), getEvidenceSwitches: () => SWITCHES }));

const api = vi.hoisted(() => ({
   saveEvidence: vi.fn(async () => true),
   saveFollowup: vi.fn(),
   readEvidenceCache: vi.fn((): Record<string, unknown> => ({})),
   writeEvidenceCache: vi.fn(),
   saveIntakeCard: vi.fn(),
   uploadIntakeFiles: vi.fn(),
   readIntakeCard: vi.fn()
}));
vi.mock('@/lib/intake/api', async (orig) => ({ ...(await orig<object>()), ...api }));
const gate = vi.hoisted(() => ({
   state: { required: true, stale: true, last_at: null, reason: 'never', source_hint: null, min_days: 28, refresh_days: 30, open_id: null, test: false }
}));
vi.mock('@/lib/statement/api', () => ({ fetchStatementState: vi.fn(async () => gate.state), fetchProofStatus: vi.fn(async () => null) }));

let container: HTMLDivElement;
let root: Root;
const mount = async (el: ReactElement) => act(async () => root.render(el));
const settle = async (ms = 60) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const button = (text: string) => [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
// Taps right after a screen appears are held off (createInputLock, 350 ms): wait past it first.
const tap = async (text: string) => {
   await settle(400);
   const el = button(text);
   expect(el, `button "${text}"`).toBeTruthy();
   await act(async () => el!.click());
};

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   window.scrollTo = (() => undefined) as typeof window.scrollTo;
   step.mounted = 0;
   api.readEvidenceCache.mockReturnValue({ jobstart: 'gt12', lands: 'gcash', gcredit: 'no', gscore: { status: 'call' } });
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   vi.clearAllMocks();
});

const T = 'c'.repeat(32);
const G1 = `${T}/intake-gcash-1.png`;
// Made-up Maria Santos: a job, ₱20–25k a month, her GCash history sent at the statement step (at the proof card).
const UP_TO_PROOF = { work: 'job', payday: 'd1530', wait: 'days', worktime: { type: 'full', days: 6 }, band: 'b20', side: { has: 'no' } };
const READ: IntakeRead & { asks: unknown } = {
   path: G1,
   status: 'read',
   readable: true,
   doc_type: 'gcash_history',
   monthly_php: 22_000,
   period_days: 30,
   period_start: '2026-11-01',
   period_end: '2026-11-30',
   currency: 'PHP',
   warnings: [],
   statement: true,
   asks: {
      employer: null,
      list: [
         { id: 'gcash:s0', kind: 'sender', php: 6500, date: '2026-11-28', text: 'Rosa Lim' },
         { id: 'gcash:c0', kind: 'cash_in', php: 3000, date: '2026-11-09', text: null }
      ]
   }
} as IntakeRead & { asks: unknown };
const flow = () =>
   h(IntakeFlow, {
      token: T,
      boot: { answers: UP_TO_PROOF as unknown as IntakeAnswers, reads: {} },
      locale: 'en',
      onFinish: vi.fn(),
      onExitBack: vi.fn()
   });

describe('questions after a history sent at the statement step (mounted)', () => {
   it('switch on: "Here is what I see", then the GCash card\'s questions ("Not sure" last), ids only; then the cards go on', async () => {
      SWITCHES.signup = true;
      step.result = { status: 'complete', statementId: 's', paths: [G1], intakeRead: READ };
      await mount(flow());
      await settle();
      expect(container.querySelector('[data-testid=stub-statement]')).not.toBeNull();
      await act(async () => (container.querySelector('[data-testid=stub-statement]') as HTMLElement).click());
      await settle();
      expect(container.querySelector('[data-testid=stub-statement]')).toBeNull();
      expect(container.querySelector('[data-testid=statement-seen]')).toBeTruthy();
      expect(container.textContent).toContain('Here is what I see');
      // The recap after the statement step works as the card's: "This is wrong" too (statementParity.test.ts).
      expect(container.querySelector('[data-testid=evidence-seen]')?.textContent).toContain('This is wrong');
      // Every screen has the one bar.
      expect(container.querySelector('[role=progressbar]')).toBeTruthy();
      await tap('Continue');
      await settle();
      expect(container.textContent).toContain('Rosa Lim');
      // "Not sure" is shown last, after "Something else".
      const labels = [...container.querySelectorAll('button')].map((b) => b.textContent?.trim());
      expect(labels.indexOf('Not sure')).toBeGreaterThan(labels.indexOf('Something else'));
      await tap('Not sure');
      await settle(400);
      expect(api.saveFollowup).toHaveBeenCalledWith('gcash:s0', 'unsure', null, null);
      expect(container.textContent).toContain('₱3,000');
      await tap('Savings at home');
      await settle(400);
      expect(api.saveFollowup).toHaveBeenCalledWith('gcash:c0', 'savings', null, null);
      expect(api.saveFollowup).toHaveBeenCalledTimes(2);
      for (const c of api.saveFollowup.mock.calls as unknown as unknown[][]) expect(c.length).toBe(4);
      // On: no recap, no question, no statement step again.
      expect(container.querySelector('[data-testid=statement-seen]')).toBeNull();
      expect(container.textContent).not.toContain('Rosa Lim');
      expect(container.querySelector('[data-testid=stub-statement]')).toBeNull();
      expect(step.mounted).toBe(1);
      expect(api.saveIntakeCard).toHaveBeenCalledWith(T, 'gcash', { files: [expect.objectContaining({ path: G1 })] });
   });

   it('only signup_paper_questions on: the questions at once, no recap, no Back on the first; then the cards go on', async () => {
      SWITCHES.signup = false;
      api.readEvidenceCache.mockReturnValue({});
      step.result = { status: 'complete', statementId: 's', paths: [G1], intakeRead: READ };
      await mount(flow());
      await settle();
      await act(async () => (container.querySelector('[data-testid=stub-statement]') as HTMLElement).click());
      await settle();
      expect(container.querySelector('[data-testid=statement-seen]')).toBeNull();
      expect(container.textContent).toContain('Rosa Lim');
      const back = () => [...container.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Back');
      expect(back()).toBe(false);
      await tap('Family');
      await settle(400);
      expect(back()).toBe(true);
      await tap('Savings at home');
      await settle(400);
      expect(api.saveFollowup).toHaveBeenCalledTimes(2);
      expect(container.textContent).not.toContain('₱3,000');
      expect(container.querySelector('[data-testid=stub-statement]')).toBeNull();
      expect(step.mounted).toBe(1);
      expect(container.textContent?.length).toBeGreaterThan(10);
   });

   it('switches off: the read carries no questions and it goes on at once', async () => {
      SWITCHES.signup = false;
      api.readEvidenceCache.mockReturnValue({});
      const { asks: _asks, ...read } = READ;
      step.result = { status: 'complete', statementId: 's', paths: [G1], intakeRead: read };
      await mount(flow());
      await settle();
      await act(async () => (container.querySelector('[data-testid=stub-statement]') as HTMLElement).click());
      await settle(400);
      expect(container.querySelector('[data-testid=statement-seen]')).toBeNull();
      expect(container.textContent).not.toContain('Here is what I see');
      expect(container.textContent).not.toContain('Rosa Lim');
      expect(api.saveFollowup).not.toHaveBeenCalled();
      expect(container.querySelector('[data-testid=stub-statement]')).toBeNull();
      expect(container.textContent?.length).toBeGreaterThan(10);
   });
});
