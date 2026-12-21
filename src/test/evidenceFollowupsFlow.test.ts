// EVIDENCE read-then-ask (switch evidence_signup), mounted: the real IntakeFlow with the switch forced on (and off) for
// a made-up borrower. After the proof is read and "Here is what I see" is accepted, the follow-up questions come one at
// a time; each answer goes to the server as ids only (never an amount, a date or a name), then the next card opens.
import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CARD_COPY } from '@/app/screen/intake/copy';
import IntakeFlow from '@/app/screen/intake/IntakeFlow';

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

const SWITCHES = { signup: true as boolean, business: false, appsRecording: false, dashboard: false };
vi.mock('@/hooks/useEvidenceSwitches', () => ({ useEvidenceSwitches: () => SWITCHES }));
vi.mock('@/lib/evidenceSwitches', async (orig) => ({ ...(await orig<object>()), getEvidenceSwitches: () => SWITCHES }));

const api = vi.hoisted(() => ({
   cache: {} as Record<string, unknown>,
   saveEvidence: vi.fn(async () => true),
   saveFollowup: vi.fn(),
   readEvidenceCache: vi.fn((): Record<string, unknown> => ({})),
   writeEvidenceCache: vi.fn(),
   saveIntakeCard: vi.fn(),
   uploadIntakeFiles: vi.fn(async (token: string) => [
      { path: `${token}/intake-gscore-1.jpg`, name: 'g.jpg', mime: 'image/jpeg', size: 1 }
   ]),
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
   saveFollowup: api.saveFollowup,
   readEvidenceCache: api.readEvidenceCache,
   writeEvidenceCache: api.writeEvidenceCache,
   saveIntakeCard: api.saveIntakeCard,
   uploadIntakeFiles: api.uploadIntakeFiles,
   readIntakeCard: api.readIntakeCard
}));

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

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   window.scrollTo = (() => undefined) as typeof window.scrollTo;
   window.matchMedia = ((q: string) => ({
      matches: /reduce/.test(q),
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {}
   })) as unknown as typeof window.matchMedia;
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

const PROOF_PATH = `${TOKEN}/intake-proof-1.jpg`;
// A bank statement for Maria Santos (made up): two lines the read cannot explain, kept on the read by the server.
const READ_WITH_ASKS = {
   path: PROOF_PATH,
   status: 'read',
   readable: true,
   doc_type: 'bank_statement',
   monthly_php: 17_000,
   period_days: 30,
   currency: 'PHP',
   warnings: [],
   period_start: '2026-11-01',
   period_end: '2026-11-30',
   asks: {
      employer: null,
      list: [
         { id: 'proof:s0', kind: 'sender', php: 8400, date: '2026-11-15', text: 'Juan Dela Cruz' },
         { id: 'proof:c0', kind: 'cash_in', php: 5000, date: '2026-11-20', text: null }
      ]
   }
};
const AT_PROOF = { ...UP_TO_BAND, band: 'b14', side: { has: 'no', from: [], amount: null } };
const uploadProof = async () => {
   await settle(400);
   const input = container.querySelector('input[type="file"]') as HTMLInputElement;
   expect(input).toBeTruthy();
   const file = new File(['x'], 'statement.jpg', { type: 'image/jpeg' });
   Object.defineProperty(input, 'files', { value: [file], configurable: true });
   await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
   await settle();
};
const typeInto = async (el: HTMLInputElement, text: string) => {
   const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
   await act(async () => {
      set.call(el, text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
   });
};

describe('read-then-ask follow-ups (mounted)', () => {
   beforeEach(() => {
      SWITCHES.signup = true;
      api.readEvidenceCache.mockReturnValue({ jobstart: 'gt12', lands: 'bank' });
      api.uploadIntakeFiles.mockImplementation(async () => [{ path: PROOF_PATH, name: 's.jpg', mime: 'image/jpeg', size: 1 }]);
      api.readIntakeCard.mockImplementation((async () => READ_WITH_ASKS) as never);
   });

   it('switch on: after "Here is what I see", one question at a time; ids only to the server; then the next card', async () => {
      await mount(
         h(IntakeFlow, {
            token: TOKEN,
            boot: { answers: AT_PROOF, reads: {} },
            locale: 'en',
            onFinish: vi.fn(),
            onExitBack: vi.fn()
         } as never)
      );
      await settle();
      await uploadProof();
      expect(container.querySelector('[data-testid="evidence-seen"]')).toBeTruthy();
      await tap('Continue');
      await settle();
      expect(container.textContent).toContain('₱8,400 came in on Nov 15 from Juan Dela Cruz. Who is that?');
      // The card's answer waits for the questions.
      expect(api.saveIntakeCard.mock.calls.filter((c) => (c as unknown[])[1] === 'proof').length).toBe(1);
      await tap('Family');
      await settle(400);
      expect(api.saveFollowup).toHaveBeenCalledWith('proof:s0', 'family', null, null);
      expect(container.textContent).toContain('You put in ₱5,000 cash on Nov 20. Where was it from?');
      await tap('Something else');
      const box = container.querySelector('#evidence-followup-other') as HTMLInputElement;
      expect(box.maxLength).toBe(80);
      await typeInto(box, '  Sold my old phone  ');
      await tap('Next');
      await settle(400);
      expect(api.saveFollowup).toHaveBeenCalledWith('proof:c0', 'other', 'Sold my old phone', null);
      expect(api.saveFollowup).toHaveBeenCalledTimes(2);
      // Nothing but ids, an option, their own words and (lump only) an amount ever leaves the phone.
      for (const c of api.saveFollowup.mock.calls as unknown as unknown[][]) expect(c.length).toBe(4);
      expect(container.textContent).not.toContain('Who is that?');
      expect(container.textContent).not.toContain('Where was it from?');
      expect(container.textContent).toContain(CARD_COPY.debts.title.en);
      // The proof card's answer went on (saved twice: on upload, then on Continue).
      expect(api.saveIntakeCard.mock.calls.filter((c) => (c as unknown[])[1] === 'proof').length).toBe(2);
      // The follow-up answers never go to the saved answers.
      expect(api.saveIntakeCard.mock.calls.some((c) => ['family', 'other'].includes(String((c as unknown[])[2])))).toBe(false);
   });

   it('switch on: the other payslip half — the line is in the speech bubble once, not repeated in the card', async () => {
      api.readIntakeCard.mockImplementation((async () => ({
         path: PROOF_PATH,
         status: 'read',
         readable: true,
         doc_type: 'payslip',
         monthly_php: 9_700,
         period_days: 15,
         currency: 'PHP',
         warnings: [],
         pay_halves: { got: ['Nov 1–15'], full: false, need: 'Nov 16–30' }
      })) as never);
      await mount(
         h(IntakeFlow, {
            token: TOKEN,
            boot: { answers: AT_PROOF, reads: {} },
            locale: 'en',
            onFinish: vi.fn(),
            onExitBack: vi.fn()
         } as never)
      );
      await settle();
      await uploadProof();
      const text = container.textContent ?? '';
      expect(text.split('This payslip is Nov 1–15. Now send Nov 16–30.').length - 1).toBe(1);
      expect(container.querySelector('[data-testid="proof-gap"]')).toBeNull();
      expect([...container.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Send the other half')).toBe(true);
   });

   it('switch on: Back on the first question goes back to the card, with nothing sent', async () => {
      await mount(
         h(IntakeFlow, {
            token: TOKEN,
            boot: { answers: AT_PROOF, reads: {} },
            locale: 'en',
            onFinish: vi.fn(),
            onExitBack: vi.fn()
         } as never)
      );
      await settle();
      await uploadProof();
      await tap('Continue');
      await settle();
      expect(container.textContent).toContain('Who is that?');
      await tap('Back');
      await settle();
      expect(container.textContent).not.toContain('Who is that?');
      expect(container.querySelector('[data-testid="evidence-seen"]')).toBeTruthy();
      expect(api.saveFollowup).not.toHaveBeenCalled();
   });

   it('only signup_paper_questions on: the questions alone, without "Here is what I see"', async () => {
      SWITCHES.signup = false;
      await mount(
         h(IntakeFlow, {
            token: TOKEN,
            boot: { answers: AT_PROOF, reads: {} },
            locale: 'en',
            onFinish: vi.fn(),
            onExitBack: vi.fn()
         } as never)
      );
      await settle();
      await uploadProof();
      expect(container.querySelector('[data-testid="evidence-seen"]')).toBeNull();
      await tap('Next');
      await settle();
      expect(container.textContent).toContain('Juan Dela Cruz');
      await tap('Family');
      await settle(400);
      expect(container.textContent).toContain('₱5,000');
      await tap('Not sure');
      await settle(400);
      expect(api.saveFollowup.mock.calls.map((c) => (c as unknown[]).slice(0, 2))).toEqual([
         ['proof:s0', 'family'],
         ['proof:c0', 'unsure']
      ]);
      expect(container.textContent).not.toContain('Who is that?');
      expect(api.saveIntakeCard.mock.calls.filter((c) => (c as unknown[])[1] === 'proof').length).toBe(2);
      // None of the other evidence cards came with it.
      expect(api.saveEvidence).not.toHaveBeenCalled();
   });

   it('switches off: the read carries no questions (the server decides) and the card goes on as today', async () => {
      SWITCHES.signup = false;
      const { asks: _asks, ...read } = READ_WITH_ASKS;
      api.readIntakeCard.mockImplementation((async () => read) as never);
      await mount(
         h(IntakeFlow, {
            token: TOKEN,
            boot: { answers: AT_PROOF, reads: {} },
            locale: 'en',
            onFinish: vi.fn(),
            onExitBack: vi.fn()
         } as never)
      );
      await settle();
      await uploadProof();
      expect(container.querySelector('[data-testid="evidence-seen"]')).toBeNull();
      await tap('Next');
      await settle(400);
      expect(container.textContent).not.toContain('Who is that?');
      expect(api.saveFollowup).not.toHaveBeenCalled();
      expect(api.saveIntakeCard.mock.calls.filter((c) => (c as unknown[])[1] === 'proof').length).toBe(2);
   });
});
