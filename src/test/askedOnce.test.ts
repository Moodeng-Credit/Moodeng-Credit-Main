import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Asked once (George, 2027-01-01): her job and her payday are filled in from what she said before, and one tap says "still right".
const server = vi.hoisted(() => ({
   interview: null as unknown,
   fail: false,
   family: null as unknown,
   change: { data: true, error: null } as { data: unknown; error: { code: string } | null },
   changed: [] as unknown[],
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
         if (fn === 'change_family') {
            server.changed.push(args);
            return server.change;
         }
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
const { changeFamily, myFamily, myInterviewAnswers, payWhenFrom } = await import('@/lib/earlierAnswers');
const { FAMILY_TOLD } = await import('@/components/aboutYou/familyParts');
const { familyBand, familyCardLine, familyChangeLine } = await import('../../supabase/functions/_shared/familyChange');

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
   Object.assign(server, { interview: { job: 'Cashier at a grocery', payday: 'd1530' }, fail: false, family: null, change: { data: true, error: null }, changed: [], days: [], saved: [] });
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
   const job = (earlier: string | null | undefined) =>
      h(JobStep, { earlier, looking: earlier === undefined, onBack: () => undefined, onSave: save });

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

describe('"Who do you support?" in the income questions', () => {
   const commit = vi.fn();
   const onFamily = vi.fn();
   beforeEach(() => (commit.mockClear(), onFamily.mockClear()));
   const card = (family: unknown) =>
      h(IntakeCard, {
         card: 'people',
         answers: {},
         lang: 'en',
         family,
         onFamily,
         onCommit: commit,
         onUpload: () => undefined,
         onSkipUpload: () => undefined,
         uploadState: 'idle',
         uploadError: null
      } as never);
   const pick = (row: string, n: number) =>
      act(async () => (host.querySelectorAll(`[data-testid=family-${row}] [role=radio]`)[n] as HTMLElement).click());

   it('said at sign-up: her numbers, one tap, nothing saved again', async () => {
      await show(card({ kids: 1, others: 2 }));
      expect(text()).toContain('You told us: 1 kid and 2 other people. Still right?');
      expect(commit).not.toHaveBeenCalled();
      await tap('Yes, still right');
      expect(commit).toHaveBeenCalledWith('many', true);
      expect(server.changed).toEqual([]);
   });
   it('changed: her account first, then the card', async () => {
      await show(card({ kids: 1, others: 2 }));
      await tap('Change it');
      await pick('others', 0);
      await tap('Continue');
      expect(server.changed).toEqual([{ p_kids: 1, p_others: 0 }]);
      expect(onFamily).toHaveBeenCalledWith({ kids: 1, others: 0 });
      expect(commit).toHaveBeenCalledWith('few', true);
   });
   it('only the kids were asked at sign-up: both rows, the kids picked', async () => {
      await show(card({ kids: 0, others: null }));
      await tap('Continue');
      expect(text()).toContain('Tap a number in both rows.');
      await pick('others', 0);
      await tap('Continue');
      expect(commit).toHaveBeenCalledWith('me', true);
   });
   it('it did not save: said once, and the second time she goes on', async () => {
      server.change = { data: null, error: { code: '08006' } };
      await show(card(null));
      await pick('kids', 0);
      await pick('others', 1);
      await tap('Continue');
      expect(text()).toContain('Couldn’t save. Try again.');
      expect(commit).not.toHaveBeenCalled();
      await tap('Continue');
      expect(commit).toHaveBeenCalledWith('few', true);
   });
});

describe('who lives on her money: reading, saving, and the line for the team', () => {
   it('from her own row; odd data is not known', async () => {
      server.family = { about_kids: 2, about_others: null };
      expect(await myFamily()).toEqual({ kids: 2, others: null });
      server.family = null;
      expect(await myFamily()).toBeNull();
   });
   it('a server without the function is no reason to stop her; no signal is', async () => {
      server.change = { data: null, error: { code: 'PGRST202' } };
      expect(await changeFamily({ kids: 1, others: 1 })).toBe(true);
      server.change = { data: null, error: { code: '' } };
      expect(await changeFamily({ kids: 1, others: 1 })).toBe(false);
   });
   it('the interview’s own answer from the two numbers', () => {
      const band = (kids: number | null, others: number | null) => familyBand({ kids, others });
      expect([band(0, 0), band(2, 0), band(1, 1), band(2, 1), band(5, 5), band(2, null), familyBand(null)]).toEqual(['me', 'few', 'few', 'many', 'many', null, null]);
   });
   it('both in one line, first and last; changed back = no line', () => {
      const row = (a: number | null, b: number | null, kids: number, others: number) => ({ kids_was: a, others_was: b, kids, others });
      expect(familyChangeLine([row(2, 1, 0, 0)])).toBe('Sign-up: 2 kids, 1 other. Interview: nobody.');
      expect(familyChangeLine([row(1, null, 0, 5)])).toBe('Sign-up: 1 kid. Interview: 5+ others.');
      expect(familyChangeLine([row(2, 1, 0, 0), row(0, 0, 1, 2)])).toBe('Sign-up: 2 kids, 1 other. Interview: 1 kid, 2 others.');
      expect(familyChangeLine([row(2, 1, 0, 0), row(0, 0, 2, 1)])).toBeNull();
      for (const odd of [null, undefined, [], 'x', [{ kids: 'two' }]]) expect(familyChangeLine(odd)).toBeNull();
   });
   it('the team card also says when an answer on Messenger or in a video does not fit', () => {
      expect(familyCardLine({ kids: 2, others: 1 }, null, 'me')).toBe('Sign-up: 2 kids, 1 other. Interview: nobody.');
      expect(familyCardLine({ kids: 0, others: 0 }, [], 'few')).toBe('Sign-up: nobody. Interview: 1 or 2 people.');
      expect(familyCardLine({ kids: 2, others: 1 }, null, 'many')).toBeNull();
      expect(familyCardLine({ kids: 2, others: null }, null, 'me')).toBeNull();
      expect(familyCardLine({ kids: 2, others: 1 }, null, null)).toBeNull();
   });
   it('every language says both numbers', () => {
      for (const say of Object.values(FAMILY_TOLD)) {
         expect(say.told(3, 4)).toMatch(/3.*4/);
         expect(say.told(0, 0)).not.toMatch(/\d/);
         expect(say.told(5, 0)).toContain('5');
      }
   });
});

it('a server without the function, or an answer too short to be a job, fills in nothing', async () => {
   server.fail = true;
   expect(await myInterviewAnswers()).toEqual({ job: null, payday: null });
   Object.assign(server, { fail: false, interview: { job: 'ok', payday: 'd1530' } });
   expect(await myInterviewAnswers()).toEqual({ job: null, payday: 'd1530' });
});
