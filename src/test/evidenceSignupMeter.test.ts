// EVIDENCE sign-up cards and the "Your approval chances" meter, mounted: the real IntakeFlow with the evidence switch
// forced on and proof required (the meter shows) for a made-up borrower. A job-start tap moves the bar up; "Okay, in
// the call" moves it down a little; "This is wrong" moves it down a little until they send again; never a zone change.
import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.setConfig({ testTimeout: 30_000 });

// my_statement_state: proof required at registration (the meter), the 30-day history not asked (the cards stay).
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
            ? {
                 data: { required: false, stale: false, last_at: null, reason: null, source_hint: null, min_days: 28, proof_required: true },
                 error: null
              }
            : { data: null, error: null }
      );
   const client = new Proxy({} as Record<string, unknown>, { get: (_t, p) => (p === 'rpc' ? rpc : chain) });
   return { client };
});
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => supa.client, isSupabaseBrowserConfigured: () => false }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn(), identify: vi.fn() } }));
vi.mock('@/lib/analytics/prescreenSteps', () => ({ trackPrescreenStep: vi.fn() }));
vi.mock('@/lib/intake/interviewApi', () => ({}));

const SWITCHES = vi.hoisted(() => ({ signup: true, business: false, appsRecording: false, dashboard: false }));
vi.mock('@/hooks/useEvidenceSwitches', () => ({ useEvidenceSwitches: () => SWITCHES }));
vi.mock('@/lib/evidenceSwitches', async (orig) => ({ ...(await orig<object>()), getEvidenceSwitches: () => SWITCHES }));

// A made-up payslip read for the proof card: readable, with dates and pay (the recap has something to say).
const PAYSLIP = {
   status: 'read',
   readable: true,
   doc_type: 'payslip',
   monthly_php: 18000,
   period_start: '2026-11-01',
   period_end: '2026-11-30',
   period_days: 30,
   currency: 'PHP',
   warnings: []
};
const api = vi.hoisted(() => ({
   saveEvidence: vi.fn(async () => true),
   readEvidenceCache: vi.fn((): Record<string, unknown> => ({})),
   writeEvidenceCache: vi.fn(),
   saveIntakeCard: vi.fn(),
   uploadIntakeFiles: vi.fn(async (token: string, card: string) => [{ path: `${token}/intake-${card}-1.jpg`, name: 'p.jpg', mime: 'image/jpeg', size: 1 }]),
   readIntakeCard: vi.fn()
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

import { meterFill, NO_FACTS } from '@/lib/statement/meter';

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
const button = (text: string) => [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
// Taps right after a card appears are held off (createInputLock, 350 ms): wait past it first.
const tap = async (text: string) => {
   await settle(400);
   const el = button(text);
   expect(el, `button "${text}"`).toBeTruthy();
   await act(async () => el!.click());
};
const meter = () => container.querySelector('[data-testid="chances-meter"]') as HTMLElement | null;
const zone = () => meter()?.getAttribute('data-zone') ?? null;
const fill = () => Number.parseFloat((meter()?.querySelector('.cm-bar u') as HTMLElement | null)?.style.width ?? 'NaN');
const sendFile = async (selector: string) => {
   const input = container.querySelector(selector) as HTMLInputElement;
   expect(input, selector).toBeTruthy();
   const file = new File(['x'], 'p.jpg', { type: 'image/jpeg' });
   Object.defineProperty(input, 'files', { value: [file], configurable: true });
   await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
   await settle();
};
const open = async (answers: Record<string, unknown>) => {
   await mount(h(IntakeFlow, { token: TOKEN, boot: { answers, reads: {} }, locale: 'en', onFinish: vi.fn(), onExitBack: vi.fn() } as never));
   await settle(200);
   expect(meter(), 'the meter is drawn').toBeTruthy();
};

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   window.scrollTo = (() => undefined) as typeof window.scrollTo;
   window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as unknown as typeof window.matchMedia;
   api.readEvidenceCache.mockReturnValue({});
   api.readIntakeCard.mockImplementation(async (_t: string, _c: string, files: { path: string }[]) => ({ ...PAYSLIP, path: files[0].path }));
   SWITCHES.signup = true;
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   vi.clearAllMocks();
});

const TOKEN = 'c'.repeat(32);
// A made-up borrower: a job, paid on the 15th and 30th, full time.
const UP_TO_BAND = { work: 'job', payday: 'd1530', wait: 'days', worktime: { type: 'full', days: 6 } };

describe('the meter on the evidence cards (switch on, proof required, mounted)', () => {
   it('job start: the tap moves the bar up (▲) and the next card starts higher, in the same zone', async () => {
      await open(UP_TO_BAND);
      expect(container.textContent).toContain('When did you start this job?');
      const before = fill();
      expect(zone()).toBe('low');
      await tap('4 to 12 months');
      // Still on the card for a moment: the meter's normal "went up".
      expect(meter()?.className).toContain('cm-up');
      expect(fill()).toBeGreaterThan(before);
      await settle(800);
      expect(container.textContent).not.toContain('When did you start this job?');
      expect(fill()).toBeGreaterThan(before);
      expect(zone()).toBe('low');
   });

   it('GScore "Okay, in the call": a little lower on the next card, same zone', async () => {
      await open({ ...UP_TO_BAND, jobstart: 'gt12', band: 'u10', lands: 'gcash', gcredit: 'yes' });
      expect(container.querySelector('[data-testid="evidence-gscore-ask"]')).toBeTruthy();
      const before = fill();
      await tap('I can’t');
      await tap('I can’t');
      await tap('Okay, in the call');
      await settle(200);
      expect(container.querySelector('[data-testid^="evidence-gscore"]')).toBeNull();
      expect(fill()).toBeLessThan(before);
      expect(zone()).toBe('low');
   });

   it('"This is wrong": down a little (▼, "Not checked yet") until sent again; then OK: higher on the next card', async () => {
      await open({ ...UP_TO_BAND, jobstart: 'gt12', band: 'u10', lands: 'maya', side: { has: 'no' } });
      await settle(400);
      await sendFile('input[type="file"]');
      expect(container.querySelector('[data-testid="evidence-seen"]')).toBeTruthy();
      expect(zone()).toBe('ok');
      const read = fill();
      await tap('This is wrong');
      await settle();
      expect(fill()).toBeLessThan(read);
      expect(meter()?.className).toContain('cm-down');
      expect(meter()?.textContent).toContain('Not checked yet');
      expect(zone()).toBe('ok');
      // Sent again: back where it was.
      await sendFile('input[type="file"]');
      expect(fill()).toBe(read);
      await tap('Continue');
      await settle(200);
      expect(container.querySelector('[data-testid="evidence-seen"]')).toBeNull();
      expect(fill()).toBeGreaterThan(read);
      expect(zone()).toBe('ok');
   });
});

describe('switch off: the meter as today (mounted)', () => {
   it('no job start card, and the bar where the older rule puts it', async () => {
      SWITCHES.signup = false;
      await open(UP_TO_BAND);
      expect(container.textContent).not.toContain('When did you start this job?');
      expect(fill()).toBe(Math.round(meterFill({ ...NO_FACTS, answered: 4 }) * 100));
      expect(zone()).toBe('low');
   });
});
