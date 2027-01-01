import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Asked once (George, 2027-01-01): her job, her payday and her family are filled in from what she said before, and one tap says "still right".
const server = vi.hoisted(() => ({
   interview: null as unknown,
   fail: false,
   family: null as unknown,
   days: [] as number[],
   saved: [] as unknown[]
}));
vi.mock('posthog-js', () => ({ default: { capture: () => undefined } }));
vi.mock('@/i18n/LocalizationProvider', () => ({ useLocalization: () => ({ locale: 'en' }), useOptionalLocalization: () => null }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc: async (fn: string, args?: { p_route?: unknown }) => {
         if (fn === 'my_interview_answers')
            return server.fail ? { data: null, error: { message: 'no such function' } } : { data: server.interview, error: null };
         if (fn === 'pay_route_state') return { data: { show: true, net: null, days: server.days }, error: null };
         if (fn === 'save_pay_route') {
            server.saved.push(args?.p_route);
            return { data: true, error: null };
         }
         return { data: null, error: null };
      },
      auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: server.family, error: null }) }) }) }),
      functions: { invoke: async () => ({ data: null, error: null }) }
   })
}));

const { default: JobStep } = await import('@/views/dashboard/components/JobStep');
const { default: PayRouteStep } = await import('@/components/aboutYou/PayRouteStep');
const { default: IntakeCard } = await import('@/app/screen/intake/IntakeCard');
const { myFamily, myInterviewAnswers, payWhenFrom, peopleFrom } = await import('@/lib/earlierAnswers');

let host: HTMLDivElement;
let root: Root;
const text = () => host.textContent ?? '';
const show = (el: ReturnType<typeof h>) => act(async () => root.render(el));
const button = (words: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === words);
const tap = async (words: string) => {
   const b = button(words);
   if (!b) throw new Error(`no "${words}" in: ${text()}`);
   await act(async () => b.click());
};
beforeEach(() => {
   window.sessionStorage.clear();
   Object.assign(server, { interview: { job: 'Cashier at a grocery', payday: 'd1530' }, fail: false, family: null, days: [], saved: [] });
   host = document.body.appendChild(document.createElement('div'));
   root = createRoot(host);
});
afterEach(async () => {
   await act(async () => root.unmount());
   host.remove();
});

describe('her job on the loan form', () => {
   const save = vi.fn(async (_: string) => undefined);
   beforeEach(() => void save.mockClear());
   const job = (earlier: string | null | undefined) => h(JobStep, { earlier, looking: earlier === undefined, onBack: () => undefined, onSave: save });

   it('shows what she typed in the interview, and one tap saves it', async () => {
      await show(job('Cashier at a grocery'));
      expect(text()).toContain('You told us this before. Still right?');
      expect(text()).toContain('Cashier at a grocery');
      expect(host.querySelector('input')).toBeNull();
      await tap('Yes, still right');
      expect(save.mock.calls).toEqual([['Cashier at a grocery']]);
   });
   it('"Change it" opens the box with her words in it', async () => {
      await show(job('Cashier'));
      await tap('Change it');
      expect(host.querySelector('input')?.value).toBe('Cashier');
      await tap('Continue');
      expect(save).toHaveBeenCalledWith('Cashier');
   });
   it('nothing known: the question as it was; still looking: no empty box that changes under her finger', async () => {
      await show(job(undefined));
      expect(host.querySelector('input')).toBeNull();
      await show(job(null));
      expect(host.querySelector('input')?.value).toBe('');
      expect(text()).not.toContain('Still right?');
   });
   it('words she typed before a reload win', async () => {
      window.sessionStorage.clear();
      await show(h(JobStep, { earlier: 'Cashier', initialValue: 'Baker', onBack: () => undefined, onSave: save }));
      expect(host.querySelector('input')?.value).toBe('Baker');
   });
});

describe('her payday on "How do you get paid?"', () => {
   const toDays = async () => {
      await show(h(PayRouteStep, { onDone: () => undefined }));
      for (const t of ['GCash', 'Continue']) await tap(t);
   };
   const on = () => [...host.querySelectorAll('[aria-pressed="true"],[aria-checked="true"]')].map((b) => b.textContent);

   it('how often and the days are filled in, with the question whether it is still right', async () => {
      await toDays();
      expect(text()).toContain('You told us this before. Still right?');
      expect(on()).toEqual(['Twice a month', '15', '30']);
   });
   it('the days on her profile are better than "15th and 30th"', async () => {
      server.days = [10, 25];
      await toDays();
      expect(on()).toEqual(['Twice a month', '10', '25']);
   });
   it('another answer is hers: the words go away', async () => {
      await toDays();
      await tap('Once a month');
      expect(text()).not.toContain('Still right?');
      expect(on()).toEqual(['Once a month']);
   });
   it('"every day", an older server or nothing said: empty, as it was', async () => {
      server.interview = { job: null, payday: 'day' };
      await toDays();
      expect(on()).toEqual([]);
      expect(text()).not.toContain('Still right?');
   });
   it('the answers that fit', () => {
      expect(payWhenFrom('end')).toEqual({ when: 'once', days: [31] });
      expect(payWhenFrom('week')).toEqual({ when: 'weekly', days: [] });
      expect(payWhenFrom('changes')).toEqual({ when: 'changes', days: [] });
      for (const none of ['day', 'project', '', null]) expect(payWhenFrom(none)).toBeNull();
   });
});

describe('her family in the interview', () => {
   const card = (family: 'me' | 'few' | 'many' | null, onCommit = vi.fn()) =>
      h(IntakeCard, {
         card: 'people',
         answers: {},
         lang: 'en',
         family,
         onCommit,
         onUpload: () => undefined,
         onSkipUpload: () => undefined,
         uploadState: 'idle',
         uploadError: null
      } as never);

   it('"Who do you support?" has it marked, is not answered by itself, and one tap says it is right', async () => {
      const commit = vi.fn();
      await show(card('few', commit));
      expect(text()).toContain('You told us this before. Still right?');
      expect(host.querySelector('[aria-checked="true"]')?.textContent).toBe('1–2 people');
      expect(commit).not.toHaveBeenCalled();
      await tap('1–2 people');
      expect(commit).toHaveBeenCalledWith('few', true);
   });
   it('never said: as it was', async () => {
      await show(card(null));
      expect(host.querySelector('[aria-checked="true"]')).toBeNull();
      expect(text()).not.toContain('Still right?');
   });
   it('kids and others together', async () => {
      expect([peopleFrom(0, 0), peopleFrom(2, 0), peopleFrom(2, 1), peopleFrom(5, 5), peopleFrom(2, null)]).toEqual([
         'me',
         'few',
         'many',
         'many',
         null
      ]);
      server.family = { about_kids: 1, about_others: 1 };
      expect(await myFamily()).toBe('few');
      server.family = null;
      expect(await myFamily()).toBeNull();
   });
});

it('a server without the function, or an answer too short to be a job, fills in nothing', async () => {
   server.fail = true;
   expect(await myInterviewAnswers()).toEqual({ job: null, payday: null });
   Object.assign(server, { fail: false, interview: { job: 'ok', payday: 'd1530' } });
   expect(await myInterviewAnswers()).toEqual({ job: null, payday: 'd1530' });
});
