// EVIDENCE sign-up cards (switch evidence_signup), mounted: the real IntakeFlow with the switch forced on for a
// made-up borrower. The new cards save to the evidence record (never the saved answers), the GScore card moves on
// by itself after 3 failed reads, and what the page gets at the end carries no evidence answer.
import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Anything the flow asks Supabase: an empty answer; my_statement_state says "not required".
const supa = vi.hoisted(() => {
   const chain: unknown = new Proxy(function () {} as unknown as object, {
      get(_t, p) {
         if (p === 'then') return (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(res);
         return chain;
      },
      apply() {
         return chain;
      }
   });
   const rpc = (fn: string) =>
      Promise.resolve(
         fn === 'my_statement_state'
            ? { data: { required: false, stale: false, last_at: null, reason: null, source_hint: null, min_days: 28 }, error: null }
            : { data: null, error: null }
      );
   const client = new Proxy({} as Record<string, unknown>, { get: (_t, p) => (p === 'rpc' ? rpc : chain) });
   return { client };
});
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => supa.client, isSupabaseBrowserConfigured: () => false }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn(), identify: vi.fn() } }));
vi.mock('@/lib/analytics/prescreenSteps', () => ({ trackPrescreenStep: vi.fn() }));
vi.mock('@/lib/intake/interviewApi', () => ({}));

const SWITCHES = { signup: true, business: false, appsRecording: false, dashboard: false };
vi.mock('@/hooks/useEvidenceSwitches', () => ({ useEvidenceSwitches: () => SWITCHES }));
vi.mock('@/lib/evidenceSwitches', async (orig) => ({ ...(await orig<object>()), getEvidenceSwitches: () => SWITCHES }));

const api = vi.hoisted(() => ({
   cache: {} as Record<string, unknown>,
   saveEvidence: vi.fn(async () => true),
   readEvidenceCache: vi.fn((): Record<string, unknown> => ({})),
   writeEvidenceCache: vi.fn(),
   saveIntakeCard: vi.fn(),
   uploadIntakeFiles: vi.fn(async (token: string) => [{ path: `${token}/intake-gscore-1.jpg`, name: 'g.jpg', mime: 'image/jpeg', size: 1 }]),
   readIntakeCard: vi.fn(async (_t: string, _c: string, files: { path: string }[]) => ({
      path: files[0].path,
      status: 'failed',
      readable: false,
      doc_type: null,
      monthly_php: null,
      period_days: null,
      currency: null,
      warnings: []
   }))
}));
vi.mock('@/lib/intake/api', async (orig) => ({
   ...(await orig<object>()),
   saveEvidence: api.saveEvidence,
   readEvidenceCache: api.readEvidenceCache,
   writeEvidenceCache: api.writeEvidenceCache,
   saveIntakeCard: api.saveIntakeCard,
   uploadIntakeFiles: api.uploadIntakeFiles,
   readIntakeCard: api.readIntakeCard
}));

import IntakeFlow from '@/app/screen/intake/IntakeFlow';

let container: HTMLDivElement;
let root: Root;
const mount = async (el: ReactElement) => {
   await act(async () => root.render(el));
};
const settle = async (ms = 60) => {
   await act(async () => {
      await new Promise((r) => setTimeout(r, ms));
   });
};
// Taps right after a card appears are held off (createInputLock, 350 ms): wait past it first.
const tap = async (text: string) => {
   await settle(400);
   const el = [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
   expect(el, `button "${text}"`).toBeTruthy();
   await act(async () => el!.click());
};
const sendFile = async () => {
   const input = container.querySelector('[data-testid^="evidence-gscore"] input[type="file"]') as HTMLInputElement;
   expect(input).toBeTruthy();
   const file = new File(['x'], 'gscore.jpg', { type: 'image/jpeg' });
   Object.defineProperty(input, 'files', { value: [file], configurable: true });
   await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
   await settle();
};

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   window.scrollTo = (() => undefined) as typeof window.scrollTo;
   window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as unknown as typeof window.matchMedia;
   api.readEvidenceCache.mockReturnValue({});
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   vi.clearAllMocks();
});

const TOKEN = 'b'.repeat(32);
// A made-up borrower: a job, paid on the 15th and 30th, full time.
const UP_TO_BAND = { work: 'job', payday: 'd1530', wait: 'days', worktime: { type: 'full', days: 6 } };

describe('evidence sign-up cards, switch on (mounted)', () => {
   it('Q-START: a tap goes to the evidence record, not the saved answers, and the pay band comes next', async () => {
      await mount(h(IntakeFlow, { token: TOKEN, boot: { answers: UP_TO_BAND, reads: {} }, locale: 'en', onFinish: vi.fn(), onExitBack: vi.fn() } as never));
      await settle();
      expect(container.textContent).toContain('When did you start this job?');
      await tap('4 to 12 months');
      await settle(800);
      expect(api.saveEvidence).toHaveBeenCalledWith('job_start:band', { band: '4to12' });
      expect(api.saveIntakeCard.mock.calls.some((c) => (c as unknown[])[1] === 'jobstart')).toBe(false);
      expect(api.writeEvidenceCache).toHaveBeenCalledWith(TOKEN, { jobstart: '4to12' });
      expect(container.textContent).not.toContain('When did you start this job?');
   });

   it('S-GSCORE: three reads that fail record "cant" and move on (never stuck)', async () => {
      const boot = { ...UP_TO_BAND, jobstart: 'gt12', band: 'u10', lands: 'gcash', gcredit: 'yes' };
      await mount(h(IntakeFlow, { token: TOKEN, boot: { answers: boot, reads: {} }, locale: 'en', onFinish: vi.fn(), onExitBack: vi.fn() } as never));
      await settle();
      expect(container.querySelector('[data-testid="evidence-gscore-ask"]')).toBeTruthy();
      await sendFile();
      await sendFile();
      expect(container.querySelector('[data-testid^="evidence-gscore"]')).toBeTruthy();
      expect(api.saveEvidence).not.toHaveBeenCalledWith('debts:gscore', expect.anything());
      await sendFile();
      expect(api.uploadIntakeFiles).toHaveBeenCalledTimes(3);
      expect(api.uploadIntakeFiles.mock.calls.every((c) => (c as unknown[])[1] === 'gscore')).toBe(true);
      expect(api.saveEvidence).toHaveBeenCalledWith('debts:gscore', { status: 'cant' });
      expect(container.querySelector('[data-testid^="evidence-gscore"]')).toBeNull();
      expect(api.saveIntakeCard.mock.calls.some((c) => (c as unknown[])[1] === 'gscore')).toBe(false);
   });

   it('S-GSCORE: "I can\'t" twice → "Okay, in the call" records "call" and moves on', async () => {
      const boot = { ...UP_TO_BAND, jobstart: 'gt12', band: 'u10', lands: 'gcash', gcredit: 'no' };
      await mount(h(IntakeFlow, { token: TOKEN, boot: { answers: boot, reads: {} }, locale: 'en', onFinish: vi.fn(), onExitBack: vi.fn() } as never));
      await settle();
      await tap('I can’t');
      expect(container.querySelector('[data-testid="evidence-gscore-photo"]')).toBeTruthy();
      await tap('I can’t');
      await tap('Okay, in the call');
      await settle();
      expect(api.saveEvidence).toHaveBeenCalledWith('debts:gscore', { status: 'call' });
      expect(container.querySelector('[data-testid^="evidence-gscore"]')).toBeNull();
   });

   it('the end: what the page gets carries no evidence answer, even with them kept on this phone', async () => {
      api.readEvidenceCache.mockReturnValue({ jobstart: '4to12', lands: 'maya' });
      const done = {
         ...UP_TO_BAND,
         band: 'u10',
         side: { has: 'no' },
         proof: { files: [], skipped: true },
         rent: { mode: 'pay', amount: 1500 },
         bills: { none: false, amount: 800 },
         late: { v: 'no' },
         debts: { has: 'no', who: [], monthly: null, late: null },
         bill: { files: [], skipped: true },
         gcash: { files: [], skipped: true },
         people: 'me',
         purpose: { v: 'bills' },
         payback: 'payday',
         backup: 'wait'
      };
      const onFinish = vi.fn();
      await mount(h(IntakeFlow, { token: TOKEN, boot: { answers: done, reads: {} }, locale: 'en', onFinish, onExitBack: vi.fn() } as never));
      await settle(300);
      // With every answer in, the flow opens on the last card: one tap ends the questions.
      await tap('Wait for payday');
      await settle(800);
      expect(api.readEvidenceCache).toHaveBeenCalledWith(TOKEN);
      expect(onFinish).toHaveBeenCalled();
      const [, b] = onFinish.mock.calls[0] as [unknown, { answers: Record<string, unknown>; reads: Record<string, unknown> }];
      for (const k of ['jobstart', 'lands', 'gcredit', 'gscore']) expect(b.answers).not.toHaveProperty(k);
      expect(b.reads).not.toHaveProperty('gscore');
      expect((b.reads.rules as Record<string, unknown> | undefined)?.evidence).toBeUndefined();
   });
});
