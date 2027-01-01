import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// George, 2027-01-01: "About you" and "Just you" come after the account exists, right after "I want to borrow". Before that 39 of 207 people left on
// the first screen of sign-up, and we had no way to reach them.
const w = vi.hoisted(() => ({
   user: null as Record<string, unknown> | null,
   about: false as boolean | 'error',
   pledge: false as boolean | 'error',
   market: 'PH',
   saves: [] as Array<[string, unknown]>,
   failSaves: 0,
   events: [] as Array<[string, Record<string, unknown>]>
}));
vi.mock('posthog-js', () => ({
   default: {
      capture: (name: string, props: Record<string, unknown>) => void w.events.push([name, props]),
      getFeatureFlag: () => undefined
   }
}));
vi.mock('react-redux', () => ({
   useDispatch: () => () => undefined,
   useSelector: (pick: (s: unknown) => unknown) => pick({ auth: { user: w.user, username: 'ana', isAuthChecked: true, isLoading: false } })
}));
vi.mock('@/hooks/useIdOnboarding', () => ({
   ID_ONBOARDING_QUERY_KEY: 'id-onboarding',
   fetchIdOnboarding: async () => ({ market: w.market, next: 'about' })
}));
vi.mock('@/lib/privacyConsent', async (real) => ({
   ...(await real<object>()),
   usePrivacyConsent: () => ({ needed: false, version: '', done: () => undefined })
}));
vi.mock('@/hooks/useSignedInRedirect', () => ({ useSignedInRedirect: () => false }));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({ useToast: () => ({ showToastByConfig: () => undefined }) }));
vi.mock('@/views/onboarding/ConnectBeforeKyc', () => ({ default: () => h('p', null, 'the connect page') }));
vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: () => true,
   getSupabaseBrowserClient: () => ({
      rpc: async (fn: string, args?: unknown) => {
         const answer = (done: boolean | 'error') =>
            done === 'error' ? { data: null, error: { message: 'down' } } : { data: done, error: null };
         if (fn === 'about_you_done') return answer(w.about);
         if (fn === 'household_pledge_done') return answer(w.pledge);
         if (fn === 'save_about_you' || fn === 'save_household_pledge') {
            if (w.failSaves > 0) {
               w.failSaves -= 1;
               return { data: null, error: { message: 'down' } };
            }
            w.saves.push([fn, args]);
            if (fn === 'save_about_you') w.about = true;
            else w.pledge = true;
            return { data: true, error: null };
         }
         return { data: null, error: null };
      }
   })
}));

const { LocalizationProvider } = await import('@/i18n/LocalizationProvider');
const { default: ConnectPage } = await import('@/app/onboarding/connect/page');
const { default: SignUpPage } = await import('@/views/signup/SignUpPage');
const { isAskedFirst } = await import('@/hooks/useFirstQuestions');

let host: HTMLDivElement;
let root: Root;
const text = () => host.textContent ?? '';
const settle = () => act(async () => new Promise((done) => setTimeout(done, 20)));
const open = async (page: Parameters<typeof h>[0], path = '/onboarding/connect') => {
   root = createRoot(host);
   await act(async () =>
      root.render(
         h(
            QueryClientProvider,
            { client: new QueryClient() },
            h(MemoryRouter, { initialEntries: [path] }, h(LocalizationProvider, null, h(page)))
         )
      )
   );
   await settle();
};
const again = async (page: Parameters<typeof h>[0]) => {
   await act(async () => root.unmount());
   await open(page);
};
const tap = async (find: (el: HTMLElement) => boolean) => {
   const el = [...host.querySelectorAll<HTMLElement>('button, input[type=checkbox]')].find(find);
   if (!el) throw new Error(`nothing to tap in: ${text()}`);
   await act(async () => el.click());
   await settle();
};
const answerAbout = async () => {
   await tap((b) => b.textContent === 'Woman');
   const age = host.querySelector<HTMLInputElement>('input[inputmode=numeric]')!;
   await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(age, '31');
      age.dispatchEvent(new Event('input', { bubbles: true }));
   });
   for (const id of ['about-kids', 'about-others']) await tap((b) => Boolean(b.closest(`[data-testid="${id}"]`)) && b.textContent === '2');
   await tap((b) => b.textContent === 'Continue');
};
const answerPledge = async () => {
   await tap((b) => b.textContent === 'No, only me. I agree');
};

beforeEach(() => {
   window.localStorage.clear();
   Object.assign(w, { about: false, pledge: false, market: 'PH', saves: [], failSaves: 0, events: [] });
   w.user = { id: 'u1', userRole: 'borrower', loanAccessStatus: 'none' };
   host = document.createElement('div');
   document.body.appendChild(host);
});
afterEach(async () => {
   await act(async () => root.unmount());
   host.remove();
});

describe('sign-up', () => {
   it('opens on making the account: none of the two questions before it', async () => {
      w.user = null;
      await open(SignUpPage, '/sign-up');
      expect(text()).not.toContain('About you');
      expect(text()).not.toContain('Just you');
      expect(text()).toContain('Already have an account?');
   });
});

describe('a new borrower', () => {
   it('answers both before the first real step, is saved as before, and is not asked again', async () => {
      await open(ConnectPage);
      expect(text()).toContain('About you');
      expect(text()).not.toContain('the connect page');
      await answerAbout();
      expect(text()).toContain('Just you');
      await answerPledge();
      expect(text()).toContain('the connect page');
      expect(w.saves).toEqual([
         ['save_about_you', { p_gender: 'female', p_age: 31, p_kids: 2, p_others: 2 }],
         ['save_household_pledge', { p_declared: false, p_who: '' }]
      ]);
      await again(ConnectPage);
      expect(text()).toContain('the connect page');
   });

   it('with kids, one more row in place: how many are in school, never more than the kids, saved, and only told that it was answered', async () => {
      await open(ConnectPage);
      const row = (id: string) => host.querySelector(`[data-testid="${id}"]`);
      const pick = (id: string, n: string) => tap((b) => Boolean(b.closest(`[data-testid="${id}"]`)) && b.textContent === n);
      expect(row('about-in-school')).toBeNull();
      await pick('about-kids', '0');
      expect(row('about-in-school')).toBeNull();
      await pick('about-kids', '3');
      expect(row('about-in-school')?.textContent).toBe('How many are in school?0123');
      await pick('about-in-school', '3');
      // Fewer kids: the answer does not fit any more.
      await pick('about-kids', '2');
      expect(row('about-in-school')?.querySelector('[aria-checked="true"]')).toBeNull();
      await pick('about-in-school', '1');
      await answerAbout();
      expect(w.saves[0]).toEqual(['save_about_you', { p_gender: 'female', p_age: 31, p_kids: 2, p_others: 2, p_kids_in_school: 1 }]);
      const sent = w.events.find(([, e]) => e.action === 'answered')![1];
      expect(sent).toMatchObject({ school_answered: true });
      expect(Object.keys(sent).filter((k) => /school/.test(k))).toEqual(['school_answered']);
   });

   it('a server from before this question: everything else is still saved', async () => {
      const { saveAboutYou } = await import('@/lib/aboutYou');
      w.failSaves = 1;
      expect(await saveAboutYou({ gender: 'female', age: 31, kids: 2, others: 1, kidsInSchool: 1 })).toBe(true);
      expect(w.saves).toEqual([['save_about_you', { p_gender: 'female', p_age: 31, p_kids: 2, p_others: 1 }]]);
   });

   it('says yes: asked who, and saved with the name; no name yet says what is missing', async () => {
      w.about = true;
      await open(ConnectPage);
      await tap((b) => b.textContent === 'Yes, someone is');
      expect(w.saves).toEqual([]);
      await tap((b) => b.textContent === 'I agree');
      expect(text()).toContain('Still needed: Their name or Facebook');
      const who = host.querySelector<HTMLInputElement>('[data-testid=pledge-who]')!;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(who, '  Ana   Santos ');
         who.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await tap((b) => b.textContent === 'I agree');
      expect(w.saves).toEqual([['save_household_pledge', { p_declared: true, p_who: 'Ana Santos' }]]);
      expect(w.events.at(-1)).toEqual([
         'household_pledge_step',
         { action: 'answered', source: 'signup', where: 'connect', has_account: true, declared: true }
      ]);
      expect(text()).toContain('the connect page');
   });

   it('the answer did not save: said once, and the second tap lets them go on', async () => {
      w.about = true;
      w.failSaves = 2;
      await open(ConnectPage);
      await answerPledge();
      expect(text()).toContain('Couldn’t save. Try again.');
      await answerPledge();
      expect(text()).toContain('the connect page');
   });

   it('who left after the first one comes back to the second', async () => {
      w.about = true;
      await open(ConnectPage);
      expect(text()).toContain('Just you');
      expect(text()).not.toContain('4 quick taps');
   });

   it('who answered on another phone is not asked', async () => {
      w.about = true;
      w.pledge = true;
      await open(ConnectPage);
      expect(text()).toContain('the connect page');
   });

   it('another person on the same phone is asked', async () => {
      w.about = true;
      w.pledge = true;
      await open(ConnectPage);
      w.about = false;
      w.pledge = false;
      w.user = { id: 'u2', userRole: 'borrower', loanAccessStatus: 'none' };
      await again(ConnectPage);
      expect(text()).toContain('About you');
   });

   it('who answered on the old sign-up just before this went live is saved, not asked', async () => {
      const at = Date.now();
      window.localStorage.setItem('md_about_you', JSON.stringify({ gender: 'male', age: 40, kids: 1, others: 0, at }));
      window.localStorage.setItem('md_household_pledge', JSON.stringify({ declared: false, who: '', at }));
      await open(ConnectPage);
      expect(text()).toContain('the connect page');
      expect(w.saves.map(([fn]) => fn).sort()).toEqual(['save_about_you', 'save_household_pledge']);
   });

   it('a save that fails twice lets them go on, and the next visit asks again', async () => {
      // Each tap tries twice (the second time without the family, for an older server).
      w.failSaves = 4;
      await open(ConnectPage);
      await answerAbout();
      expect(text()).toContain('Couldn’t save. Try again.');
      await tap((b) => b.textContent === 'Continue');
      expect(text()).not.toContain('4 quick taps');
      expect(text()).toContain('Just you');
      await again(ConnectPage);
      expect(text()).toContain('4 quick taps');
   });

   it('is not held when the server does not answer', async () => {
      w.about = 'error';
      w.pledge = 'error';
      await open(ConnectPage);
      expect(text()).toContain('the connect page');
   });

   it('the events keep their names and fields, and say where', async () => {
      await open(ConnectPage);
      await answerAbout();
      await answerPledge();
      const mine = w.events.filter(([name]) => name.endsWith('_step'));
      const place = { source: 'signup', where: 'connect', has_account: true };
      expect(mine).toEqual([
         ['about_you_step', { action: 'shown', ...place }],
         ['about_you_step', { action: 'answered', ...place, gender: 'female', age: 31, kids: 2, others: 2, school_answered: false }],
         ['household_pledge_step', { action: 'shown', ...place }],
         ['household_pledge_step', { action: 'answered', ...place, declared: false }]
      ]);
   });
});

describe('who is never asked', () => {
   it('the Indonesia track, which has an "about" step of its own', async () => {
      w.market = 'ID';
      await open(ConnectPage);
      expect(text()).toContain('the connect page');
   });

   it('lenders, partners, signed-out people, and whoever the team has decided on', () => {
      const user = (over: object) => ({ id: 'u1', userRole: 'borrower', loanAccessStatus: 'none', ...over }) as never;
      expect(isAskedFirst(user({}))).toBe(true);
      expect(isAskedFirst(user({ loanAccessStatus: undefined }))).toBe(true);
      expect(isAskedFirst(user({ userRole: null }))).toBe(true);
      for (const over of [{ userRole: 'lender' }, { userRole: 'affiliate' }, { id: '' }]) expect(isAskedFirst(user(over))).toBe(false);
      for (const loanAccessStatus of ['approved', 'rejected', 'pending']) expect(isAskedFirst(user({ loanAccessStatus }))).toBe(false);
      expect(isAskedFirst(null)).toBe(false);
   });
});
