// "Your family" as a borrower taps through it: what is asked, what is saved, what happens when saving fails.
import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import FamilyPeopleStep from '@/components/aboutYou/FamilyPeopleStep';
import PayStep from '@/components/aboutYou/PayStep';

import { type FamilyPeople, type FamilyPeopleState, validFamilyPeople } from '@/lib/familyPeople';

const server = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc: server.rpc }) }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));
vi.mock('@/i18n/LocalizationProvider', () => ({ useLocalization: () => ({ locale: 'en' }) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const onDone = vi.fn();
beforeEach(() => {
   host = document.body.appendChild(document.createElement('div'));
   root = createRoot(host);
   onDone.mockReset();
   server.rpc.mockReset().mockResolvedValue({ data: true, error: null });
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});

type Known = Pick<FamilyPeopleState, 'kids' | 'helper' | 'sends' | 'saved'>;
const open = (state: Partial<Known> = {}) =>
   act(() => root.render(h(FamilyPeopleStep, { onDone, state: { kids: null, helper: null, sends: false, saved: null, ...state } })));
const at = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const button = (text: string, box: ParentNode | null = host) =>
   [...(box?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === text || b.getAttribute('aria-label') === text);
const tap = async (el: Element | null | undefined) => {
   if (!el) throw new Error('nothing to tap');
   await act(async () => el.dispatchEvent(new MouseEvent('click', { bubbles: true })));
};
const add = (where: string) => tap(at(where)?.querySelector('button'));
const next = () => button('Continue');
const type = (id: string, text: string) =>
   act(() => {
      const box = at(id)?.querySelector('input') as HTMLInputElement;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(box, text);
      box.dispatchEvent(new Event('input', { bubbles: true }));
   });
const saved = () =>
   server.rpc.mock.calls.filter(([f]) => f === 'save_family_people').map(([, a]) => (a as { p_family: FamilyPeople }).p_family);

describe('"Your family"', () => {
   it('a family: partner, 2 kids, the partner pays half, school, money to parents', async () => {
      open();
      expect(next()?.disabled).toBe(true);
      expect(at('family-helper')).toBeNull();
      await add('home-kids');
      await add('home-kids');
      await add('home-partner');
      expect(at('family-read-back')?.textContent).toBe('You + 2 kids + partner = 4 at home');
      expect(next()?.disabled).toBe(true);
      await tap(button('Partner', at('family-helper')));
      expect(next()?.disabled).toBe(true);
      await tap(button('About half'));
      await tap(next());
      expect(next()?.disabled).toBe(true);
      await tap(button('₱1,000', at('family-school')));
      await tap(button('Yes', at('family-sends')));
      expect(at('away-partner')).toBeNull(); // lives with them
      await add('away-parents');
      expect(next()?.disabled).toBe(true);
      await tap(button('₱2,000', at('family-amount-parents')));
      expect(at('family-read-back')?.textContent).toBe('₱3,000 for family each month');
      await tap(next());
      expect(saved()).toEqual([
         {
            v: 1,
            home: { kids: 2, partner: 1, parents: 0, others: 0 },
            helper: { who: 'partner', share: 'half' },
            away: [{ who: 'parents', n: 1, php: 2000 }],
            school: { php: 1000 }
         }
      ]);
      expect(validFamilyPeople(saved()[0])).toBe(true);
      expect(onDone).toHaveBeenCalledWith(saved()[0]);
   });

   it('the band on top shows who they tapped: a partner beside a woman, the kids in front, nobody on the second screen', async () => {
      const inBand = () =>
         [...host.querySelectorAll('[data-testid="family-stage"] [data-person]')].map((el) => el.getAttribute('data-person'));
      act(() =>
         root.render(h(FamilyPeopleStep, { onDone, state: { kids: null, helper: null, sends: false, saved: null, gender: 'female' } }))
      );
      expect(host.innerHTML).not.toContain('about-you/family.webp');
      expect(inBand()).toEqual(['you-woman']);
      await add('home-partner');
      await add('home-kids');
      await add('home-parents');
      expect(inBand().sort()).toEqual(['kid1', 'lola', 'you-man', 'you-woman']);
      await tap(button('Just me'));
      await tap(next());
      expect(at('family-stage')).toBeNull();
   });

   it('somebody who never said Woman or Man: the soft shape stands for them, and no partner is drawn', async () => {
      open();
      await add('home-partner');
      await add('home-kids');
      const drawn = [...host.querySelectorAll('[data-testid="family-stage"] [data-person]')].map((el) => el.getAttribute('data-person'));
      expect(drawn).toEqual(['kid1']);
   });

   it('asked once: nobody on "About you" opens on "Just me", one tap to go on; her kids are filled in the same way', async () => {
      const opened = (state: object) =>
         act(() => root.render(h(FamilyPeopleStep, { onDone, state: { kids: null, helper: null, sends: false, saved: null, ...state } })));
      opened({ kids: 0, others: 0 });
      expect(button('Just me')?.getAttribute('aria-pressed')).toBe('true');
      expect(next()?.disabled).toBe(false);
      // One of the two not known, or somebody there: nothing is picked for her.
      for (const state of [{ kids: 0, others: null }, { kids: 0 }, { kids: 0, others: 1 }]) {
         act(() => root.render(h('div')));
         opened(state);
         expect(button('Just me')?.getAttribute('aria-pressed')).not.toBe('true');
         expect(next()?.disabled).toBe(true);
      }
      act(() => root.render(h('div')));
      opened({ kids: 2, others: 1 });
      expect(at('family-read-back')?.textContent).toBe('You + 2 kids = 3 at home');
   });

   it('school is asked once: her "in school" number from "About you" is said back, and none opens on "None"', async () => {
      const toSchool = async (state: object) => {
         act(() => root.render(h('div')));
         act(() => root.render(h(FamilyPeopleStep, { onDone, state: { kids: 2, helper: null, sends: false, saved: null, ...state } })));
         await tap(button('Only me', at('family-helper')));
         await tap(next());
         return at('family-school');
      };
      const none = await toSchool({ inSchool: 0 });
      expect(none?.textContent).toContain('You told us none are in school.');
      expect(button('None', none)?.getAttribute('aria-checked')).toBe('true');
      const one = await toSchool({ inSchool: 1 });
      expect(one?.textContent).toContain('You told us 1 in school. Tuition and school things.');
      expect(one?.querySelector('[aria-checked="true"]')).toBeNull();
      // Not asked there, or more in school than the kids she counts here: the plain hint, nothing picked.
      for (const state of [{}, { inSchool: null }, { inSchool: 3 }]) {
         const plain = await toSchool(state);
         expect(plain?.textContent).toContain('Tuition and school things.');
         expect(plain?.textContent).not.toContain('You told us');
         expect(plain?.querySelector('[aria-checked="true"]')).toBeNull();
      }
   });

   it('alone and sends nothing: four taps, all zeros', async () => {
      open();
      for (const b of ['Just me', 'Continue', 'No', 'Continue']) await tap(button(b));
      expect(saved()).toEqual([{ v: 1, home: { kids: 0, partner: 0, parents: 0, others: 0 }, helper: null, away: [], school: null }]);
   });

   it('the minus takes one away and does not add one; a second tap takes the partner off', async () => {
      open({ kids: 2 });
      expect(at('home-kids-count')?.textContent).toBe('2');
      await tap(button('Kids: one less'));
      expect(at('home-kids-count')?.textContent).toBe('1');
      await tap(button('Kids: one less'));
      expect(at('home-kids-count')).toBeNull();
      await add('home-partner');
      await add('home-partner');
      expect(at('home-partner-count')).toBeNull();
      for (let i = 0; i < 6; i++) await add('home-parents');
      expect(at('home-parents-count')?.textContent).toBe('4');
   });

   it('changing their mind leaves nothing behind: the helper and school go with the people', async () => {
      open({ kids: 1, helper: 'parents' });
      await tap(button('Most'));
      await tap(button('Just me'));
      expect(at('family-helper')).toBeNull();
      await tap(next());
      expect(at('family-school')).toBeNull();
      await tap(button('No'));
      await tap(next());
      expect(saved()[0]).toMatchObject({ helper: null, school: null });
   });

   it('an amount of their own, a very big one, and "not sure"', async () => {
      open();
      await tap(button('Just me'));
      await tap(next());
      await tap(button('Yes'));
      await add('away-kids');
      const amounts = () => at('family-amount-kids');
      await tap(button('Other', amounts()));
      expect(next()?.disabled).toBe(true);
      type('family-amount-kids-other', '35000');
      expect(at('family-amount-kids-big')?.textContent).toBe('₱35,000 every month? Change it if not.');
      expect(next()?.disabled).toBe(false);
      await tap(button('Not sure', amounts()));
      expect(at('family-read-back')?.textContent).toBe('Not sure how much each month');
      await tap(next());
      expect(saved()[0].away).toEqual([{ who: 'kids', n: 1, php: null }]);
   });

   it('saving fails: one more try, then they can go on', async () => {
      server.rpc.mockResolvedValue({ data: null, error: { message: 'down' } });
      open();
      for (const b of ['Just me', 'Continue', 'No', 'Continue']) await tap(button(b));
      expect(host.textContent).toContain('Couldn’t save. Try again.');
      expect(onDone).not.toHaveBeenCalled();
      await tap(next());
      expect(onDone).toHaveBeenCalledWith(null);
   });

   it('opens with the answer they gave, and saves it the same', async () => {
      const before: FamilyPeople = {
         v: 1,
         home: { kids: 1, partner: 0, parents: 2, others: 0 },
         helper: { who: 'parents', share: 'little' },
         away: [{ who: 'others', n: 1, php: 700 }],
         school: { php: null }
      };
      open({ saved: before, kids: 5 });
      await tap(next());
      await tap(next());
      expect(saved()).toEqual([before]);
   });
});

describe('"Your pay" after it', () => {
   const pay = (familyPhp: number | null, offered: string | null = null) =>
      act(() => root.render(h(PayStep, { onDone, familyPhp, offered })));
   const toLast = async () => {
      type('pay-gross', '20000');
      type('pay-net', '18000');
      await tap(next());
      await tap(button('No loan'));
      await tap(next());
   };
   it('does not ask again what they send to family, and still saves it', async () => {
      pay(2000);
      await toLast();
      expect(at('pay-remit')).toBeNull();
      await tap(button('No', at('pay-advance')));
      await tap(button('No', at('pay-paluwagan')));
      await tap(next());
      expect(server.rpc).toHaveBeenCalledWith('save_pay_answers', { p_answers: expect.objectContaining({ remit: 2000 }) });
   });
   it('asks as before without the family card, and for somebody paid in another currency', async () => {
      pay(null);
      await toLast();
      expect(at('pay-remit')).not.toBeNull();
      act(() => root.render(h('div')));
      pay(2000, 'JPY');
      await toLast();
      expect(at('pay-remit')).not.toBeNull();
   });
});
