// EVIDENCE (switch evidence_signup), mounted: a GCash history sent at the statement step (at the proof card) is never
// asked for again, and its "Here is what I see" works as the card's recap does (three rows, "This is wrong", Back, the
// bar moving on). The real IntakeFlow; only the statement step's screen is stubbed. Its result carries the read the
// server's handler really returns (src/test/fixtures/statementIntakeReads.json, written and checked by
// supabase/functions/_shared/statementRead.test.ts). Everyone here is made up.
import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import IntakeFlow from '@/app/screen/intake/IntakeFlow';
import type { StatementResult } from '@/components/statement/StatementStep';
import { type IntakeAnswers, type IntakeRead, statementIncomeRead } from '@/lib/intake/cards';
import { exactKindAfterStatement } from '@/lib/intake/evidence';

import FIXTURE from '@/test/fixtures/statementIntakeReads.json';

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
   await settle(400);
};
const send = async () => {
   await settle(400);
   const el = container.querySelector('[data-testid=stub-statement]') as HTMLElement | null;
   expect(el, 'the statement step').toBeTruthy();
   await act(async () => el!.click());
   await settle(400);
};
const bar = () => Number(container.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow'));
const text = () => container.textContent ?? '';
const ASKED_AGAIN = /Send your GCash history for/;
/** Every question after the recap, answered "Not sure" (the "low" read asks three: Rosa Lim, ₱4,000, ₱3,000). */
const answerAll = async () => {
   for (let n = 0; n < 6 && button('Not sure'); n++) await tap('Not sure');
};

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   window.scrollTo = (() => undefined) as typeof window.scrollTo;
   step.mounted = 0;
   SWITCHES.signup = true;
   api.readEvidenceCache.mockReturnValue({ jobstart: 'gt12', lands: 'gcash', gcredit: 'no', gscore: { status: 'call' } });
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   vi.clearAllMocks();
});

const T = 'a'.repeat(32);
// Made-up Maria Santos: a job paid on the 15th and 30th, ₱20–25k a month, her pay into GCash.
const UP_TO_PROOF = { work: 'job', payday: 'd1530', wait: 'days', worktime: { type: 'full', days: 6 }, band: 'b20', side: { has: 'no' } };
const LOW = FIXTURE.low as unknown as IntakeRead;
const PAY = FIXTURE.pay as unknown as IntakeRead;
const result = (read: IntakeRead): StatementResult => ({ status: 'complete', statementId: 's', paths: [read.path], intakeRead: read }) as StatementResult;
const flow = () =>
   h(IntakeFlow, {
      token: T,
      boot: { answers: UP_TO_PROOF as unknown as IntakeAnswers, reads: {} },
      locale: 'en',
      onFinish: vi.fn(),
      onExitBack: vi.fn()
   });
const start = async (read: IntakeRead) => {
   step.result = result(read);
   await mount(flow());
   await settle();
   await send();
};

describe('the fixtures are the two cases', () => {
   it('"pay": the history is the income proof too; "low": it is not (the proof card is still asked)', () => {
      const a = { ...UP_TO_PROOF, lands: 'gcash' } as unknown as IntakeAnswers;
      const at = (r: IntakeRead) => ({ ...a, gcash: { files: [{ path: r.path, name: 'g', mime: 'image/png', size: 1 }] } }) as IntakeAnswers;
      expect(statementIncomeRead(at(PAY), { gcash: PAY })).toBeTruthy();
      expect(statementIncomeRead(at(LOW), { gcash: LOW })).toBeUndefined();
   });
});

describe('exactKindAfterStatement (pure)', () => {
   const r = (doc_type: string, over: Partial<IntakeRead> = {}) => ({ ...LOW, doc_type, ...over }) as IntakeRead;
   it('the same history, read, from the statement step: not asked again; anything else: unchanged', () => {
      expect(exactKindAfterStatement('gcash', r('gcash_history'))).toBeNull();
      expect(exactKindAfterStatement('maya', r('maya_history'))).toBeNull();
      expect(exactKindAfterStatement('bank', r('bank_statement'))).toBeNull();
      expect(exactKindAfterStatement('gcash', r('maya_history'))).toBe('gcash');
      expect(exactKindAfterStatement('gcash', r('gcash_history', { status: 'unreadable', readable: false }))).toBe('gcash');
      expect(exactKindAfterStatement('gcash', r('gcash_history', { statement: undefined }))).toBe('gcash');
      expect(exactKindAfterStatement('gcash', undefined)).toBe('gcash');
      expect(exactKindAfterStatement('payslip', r('gcash_history'))).toBe('payslip');
      expect(exactKindAfterStatement(null, r('gcash_history'))).toBeNull();
   });
});

describe('A. a history sent once is never asked for again (switch on)', () => {
   it('statement at the proof card → recap → questions → the proof card asks for a payslip, not the GCash history', async () => {
      await start(LOW);
      expect(container.querySelector('[data-testid=statement-seen]')).toBeTruthy();
      await tap('Continue');
      expect(text()).toContain('Rosa Lim');
      await answerAll();
      expect(api.saveFollowup).toHaveBeenCalledTimes(3);
      expect(container.querySelector('[data-testid=statement-seen]')).toBeNull();
      expect(text()).not.toMatch(ASKED_AGAIN);
      expect(text()).toContain('Show one payslip');
      expect(container.querySelector('[data-testid=stub-statement]')).toBeNull();
      expect(step.mounted).toBe(1);
   });
   it('a history that is also the income proof: neither the proof card nor the GCash card comes after it', async () => {
      await start(PAY);
      await tap('Continue');
      await tap('My employer');
      await tap('Family');
      await tap('Savings at home');
      expect(text()).not.toMatch(ASKED_AGAIN);
      expect(text()).not.toContain('Show one payslip');
      expect(container.querySelector('[data-testid=stub-statement]')).toBeNull();
      expect(container.querySelector('[data-testid=statement-seen]')).toBeNull();
      expect(api.saveFollowup).toHaveBeenCalledTimes(3);
   });
   it('a statement that could not be read: the GCash history is still asked (it did not count)', async () => {
      await start({ ...LOW, asks: undefined, status: 'unreadable', readable: false } as IntakeRead);
      expect(container.querySelector('[data-testid=statement-seen]')).toBeNull();
      expect(text()).toMatch(ASKED_AGAIN);
   });
   it('another kind of history (a bank statement): the GCash history is still asked', async () => {
      await start({ ...LOW, doc_type: 'bank_statement' } as IntakeRead);
      await tap('Continue');
      await answerAll();
      expect(text()).toMatch(ASKED_AGAIN);
   });
   it('switch off: unchanged (no recap, no questions, the proof card as today)', async () => {
      SWITCHES.signup = false;
      api.readEvidenceCache.mockReturnValue({});
      await start(LOW);
      expect(container.querySelector('[data-testid=statement-seen]')).toBeNull();
      expect(text()).not.toContain('Rosa Lim');
      expect(text()).toContain('Show one payslip');
      expect(api.saveFollowup).not.toHaveBeenCalled();
      expect(api.saveEvidence).not.toHaveBeenCalled();
   });
});

describe('B. the statement recap works as the card recap', () => {
   it('three rows (the kind, the dates, the money in), "This is wrong", Back, and a bar on every screen that moves on', async () => {
      await start(LOW);
      const rows = [...container.querySelectorAll('[data-testid=evidence-seen] li')].map((li) => li.textContent);
      expect(rows).toEqual(['GCash history', 'Nov 1 – Nov 30', 'Money in: ₱15,700']);
      expect(button('This is wrong')).toBeTruthy();
      expect(button('Back')).toBeTruthy();
      const bars = [bar()];
      await tap('Continue');
      bars.push(bar());
      for (let n = 0; n < 3; n++) {
         await tap('Not sure');
         bars.push(bar());
      }
      expect(bars.every((x) => x > 0 && x < 100)).toBe(true);
      for (let k = 1; k < bars.length; k++) expect(bars[k], `screen ${k}`).toBeGreaterThan(bars[k - 1]);
   });
   it('Back: the statement step again, nothing saved', async () => {
      await start(LOW);
      await tap('Back');
      expect(container.querySelector('[data-testid=statement-seen]')).toBeNull();
      expect(container.querySelector('[data-testid=stub-statement]')).toBeTruthy();
      expect(step.mounted).toBe(2);
      expect(api.saveEvidence).not.toHaveBeenCalled();
      // Sent again: the recap again.
      await send();
      expect(container.querySelector('[data-testid=statement-seen]')).toBeTruthy();
   });
   it('"This is wrong": the same evidence row as the card (a try), the statement step again; the third goes on, no questions', async () => {
      await start(LOW);
      await tap('This is wrong');
      expect(api.saveEvidence).toHaveBeenLastCalledWith('seen:proof', { answer: 'wrong', tries: 1 });
      expect(container.querySelector('[data-testid=stub-statement]')).toBeTruthy();
      await send();
      await tap('This is wrong');
      expect(api.saveEvidence).toHaveBeenLastCalledWith('seen:proof', { answer: 'wrong', tries: 2 });
      await send();
      await tap('This is wrong');
      expect(api.saveEvidence).toHaveBeenLastCalledWith('seen:proof', { answer: 'wrong', tries: 3 });
      expect(container.querySelector('[data-testid=stub-statement]')).toBeNull();
      expect(container.querySelector('[data-testid=statement-seen]')).toBeNull();
      expect(text()).not.toContain('Rosa Lim');
      expect(api.saveFollowup).not.toHaveBeenCalled();
      expect(text()).toContain('Show one payslip');
   });
});
