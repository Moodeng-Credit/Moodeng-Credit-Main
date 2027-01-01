// SIGN-UP FULL LIST (rules.full_list), mounted: the real IntakeFlow for a made-up borrower, the evidence switch OFF.
// "How long in this job?" is a saved answer (the intake save, never the evidence record), a saved draft resumes past
// it, and the work-time card waits for the hours.
import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { answerLines } from '@/app/admin/incomeCheck/incomeCheckModel';
import { CARD_COPY, cardSub, cardTitle, UI } from '@/app/screen/intake/copy';
import { indonesianByScreen } from '@/i18n/coverage/byScreen/id';
import { thaiByScreen } from '@/i18n/coverage/byScreen/th';
import { vietnameseByScreen } from '@/i18n/coverage/byScreen/vi';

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

const SWITCHES = { signup: false, business: false, appsRecording: false, dashboard: false };
vi.mock('@/hooks/useEvidenceSwitches', () => ({ useEvidenceSwitches: () => SWITCHES }));
vi.mock('@/lib/evidenceSwitches', async (orig) => ({ ...(await orig<object>()), getEvidenceSwitches: () => SWITCHES }));

const api = vi.hoisted(() => ({
   cache: {} as Record<string, unknown>,
   saveEvidence: vi.fn(async () => true),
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

const TOKEN = 'c'.repeat(32);
const FULL = { rules: { full_list: true } };
const UP_TO_START = { work: 'job', payday: 'd1530', worktime: { type: 'full', days: 6, hours: 8 } };
const boot = (answers: Record<string, unknown>, reads: Record<string, unknown> = FULL) =>
   h(IntakeFlow, { token: TOKEN, boot: { answers, reads }, locale: 'en', onFinish: vi.fn(), onExitBack: vi.fn() } as never);

describe('sign-up full list (mounted, evidence off)', () => {
   it('how long in this job: a tap is saved as an income answer, then the pay band', async () => {
      await mount(boot(UP_TO_START));
      await settle();
      expect(container.textContent).toContain('When did you start this job?');
      await tap('4 to 12 months');
      await settle(800);
      expect(api.saveIntakeCard).toHaveBeenCalledWith(TOKEN, 'jobstart', '4to12');
      expect(api.saveEvidence).not.toHaveBeenCalled();
      expect(container.textContent).toContain('Your pay in a month, before deductions');
   });

   it('a saved draft with it resumes past it', async () => {
      await mount(boot({ ...UP_TO_START, jobstart: 'gt12' }));
      await settle();
      expect(container.textContent).toContain('Your pay in a month, before deductions');
      expect(container.textContent).not.toContain('When did you start this job?');
   });

   it('an old draft without the hours reopens the work-time card; without the rule it does not', async () => {
      await mount(boot({ work: 'job', payday: 'd1530', worktime: { type: 'full', days: 6 } }));
      await settle();
      expect(container.textContent).toContain('Hours a day');
      await act(async () => root.unmount());
      root = createRoot(container);
      await mount(boot({ work: 'job', payday: 'd1530', worktime: { type: 'full', days: 6 } }, {}));
      await settle();
      expect(container.textContent).not.toContain('Hours a day');
      expect(container.textContent).not.toContain('When did you start this job?');
      expect(container.textContent).toContain('Your pay in a month, before deductions');
   });
});

// 2027-01-02: two questions whose words made honest people answer differently. Only the words changed.
describe('the pay question and the debts question', () => {
   it('a job is asked for pay before deductions; everyone else as before', () => {
      expect(cardTitle('band', { work: 'job' }, 'en')).toBe('Your pay in a month, before deductions');
      expect(cardSub('band', 'en', { work: 'job' })).toContain('The bigger number on your payslip.');
      expect(cardTitle('band', { work: 'sell' }, 'en')).toBe('After costs, about how much is left for you?');
      for (const work of ['family', 'student', 'none'] as const) expect(cardTitle('band', { work }, 'en')).toBe('How much comes in each month?');
   });
   it('debts name a lending app and pay-later, and what the list after "Yes" still has', () => {
      expect(cardTitle('debts', { work: 'job' }, 'en')).toBe('Do you still pay any loan, lending app or pay-later?');
      expect(cardSub('debts', 'en')).toBe('Money you owe family, a friend or a store counts too.');
   });
   it('the new lines are there in Indonesian, Thai and Vietnamese', () => {
      for (const list of [indonesianByScreen, thaiByScreen, vietnameseByScreen] as Record<string, string>[])
         for (const text of [UI.payTitle.en, UI.paySub.en, UI.keptMonth.en, CARD_COPY.debts.title.en, CARD_COPY.debts.sub!.en])
            expect(list[text], text).toBeTruthy();
   });
   it('the team sees one name for older and newer answers, and how it was asked', () => {
      const lines = answerLines({ work: 'job', band: 'b14', debts: { has: 'no', who: [], monthly: null, late: null } }, {}, null);
      const band = lines.find((l) => l.card === 'band');
      expect(band?.title).toBe('Pay in a month');
      expect(lines.find((l) => l.card === 'debts')?.title).toBe('Loans and debts');
   });
});
