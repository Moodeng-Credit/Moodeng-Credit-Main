import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc, upload } = vi.hoisted(() => ({ rpc: vi.fn(), upload: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      rpc,
      auth: { getUser: () => Promise.resolve({ data: { user: { id: 'user-1' } } }) },
      storage: { from: () => ({ upload }) }
   })
}));
vi.mock('@/i18n/LocalizationProvider', () => ({ useLocalization: () => ({ locale: 'en' }), useOptionalLocalization: () => null }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));

import KeptPromisesStep from '@/components/aboutYou/KeptPromisesStep';

import { isPayAnswerUrl } from '@/lib/analytics/replayMasking';
import { type KeptPromises, keptPromisesWords, proofFileOk, saveKeptPromises, validKeptPromises } from '@/lib/keptPromises';

const nothing: KeptPromises = {
   pays: [],
   longest: null,
   kept_for: null,
   last_paid: null,
   pot: null,
   helps: false,
   role: null,
   role_for: null
};
const full: KeptPromises = {
   pays: ['rent', 'paluwagan'],
   longest: 'rent',
   kept_for: 'gt12',
   last_paid: 'month',
   pot: 'paying',
   helps: true,
   role: 'help',
   role_for: '6to12'
};

describe('what makes sense as an answer', () => {
   it('nothing at all is a fine answer, and so is everything', () => {
      expect(validKeptPromises(nothing)).toBe(true);
      expect(validKeptPromises(full)).toBe(true);
   });
   it.each([
      ['a payment we do not ask about', { ...full, pays: ['church'] }],
      ['the same payment twice', { ...full, pays: ['rent', 'rent'], pot: null }],
      ['the longest is not one of them', { ...full, longest: 'bills' }],
      ['no time', { ...full, kept_for: null }],
      ['paluwagan without the turn', { ...full, pot: null }],
      ['a turn without paluwagan', { ...full, pays: ['rent'] }],
      ['helps without what they do', { ...full, role: null }],
      ['does not help, but has a role', { ...full, helps: false }],
      ['nothing, but a last payment', { ...nothing, last_paid: 'week' }]
   ])('refused: %s', (_name, a) => expect(validKeptPromises(a as KeptPromises)).toBe(false));

   it('in words for the team, with no kind of group in it', () => {
      expect(keptPromisesWords(full)).toEqual({
         pays: 'rent, paluwagan. Longest: rent, over a year, last paid within a month',
         pot: 'had their turn, still paying in',
         group: 'Yes, helps at events, 6 to 12 months'
      });
      expect(keptPromisesWords(nothing)).toEqual({ pays: 'Nothing every month', pot: null, group: 'No' });
      expect(keptPromisesWords(null)).toBeNull();
   });
   it('the answer is never in a session recording', () => expect(isPayAnswerUrl('https://x.co/rest/v1/rpc/save_kept_promises')).toBe(true));
});

describe('saving', () => {
   beforeEach(() => {
      rpc.mockReset().mockResolvedValue({ data: true, error: null });
      upload.mockReset().mockResolvedValue({ error: null });
   });
   it('a photo goes to their own folder, without the name of the file', async () => {
      const file = new File(['x'], 'St Name Parish outreach.jpg', { type: 'image/jpeg' });
      expect(await saveKeptPromises(full, [file])).toBe(true);
      const { p_proof } = rpc.mock.calls[0][1] as { p_proof: string[] };
      expect(p_proof).toHaveLength(1);
      expect(p_proof[0]).toMatch(/^user-1\/community\/[0-9a-f-]+\.jpeg$/);
   });
   it('no group = no photo sent', async () => {
      await saveKeptPromises(nothing, [new File(['x'], 'a.jpg', { type: 'image/jpeg' })]);
      expect(upload).not.toHaveBeenCalled();
   });
   it('only photos, not too big', () => {
      expect(proofFileOk({ type: 'image/png', size: 10 })).toBe(true);
      expect(proofFileOk({ type: 'video/mp4', size: 10 })).toBe(false);
      expect(proofFileOk({ type: 'image/png', size: 11 * 1024 * 1024 })).toBe(false);
   });
});

describe('the card', () => {
   let box: HTMLDivElement;
   let root: Root;
   const done = vi.fn();
   const tap = async (text: string, within = '') => {
      const el = [...box.querySelectorAll<HTMLButtonElement>(`${within} button`)].find((b) => b.textContent?.trim() === text);
      if (!el) throw new Error(`no button "${text}"`);
      await act(async () => el.click());
   };
   const next = () => [...box.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Continue');
   beforeEach(async () => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      rpc.mockReset().mockResolvedValue({ data: true, error: null });
      done.mockReset();
      box = document.createElement('div');
      document.body.append(box);
      root = createRoot(box);
      await act(async () => root.render(createElement(KeptPromisesStep, { onDone: done })));
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      box.remove();
   });

   it('someone with nothing regular and no group gets through in four taps', async () => {
      expect(next()?.disabled).toBe(true);
      await tap('Nothing every month');
      await tap('Continue');
      await tap('No', '[data-testid="kept-helps"]');
      await tap('Continue');
      expect(rpc).toHaveBeenCalledWith('save_kept_promises', { p_answers: nothing, p_proof: [] });
      expect(done).toHaveBeenCalledOnce();
   });

   it('one payment is not asked "which one"; helping out goes through without a photo', async () => {
      await tap('Rent');
      expect(box.querySelector('[data-testid="kept-longest"]')).toBeNull();
      await tap('Over a year', '[data-testid="kept-for"]');
      await tap('In the last month');
      await tap('Continue');
      await tap('Yes', '[data-testid="kept-helps"]');
      expect(next()?.disabled).toBe(true);
      await tap('Help at events');
      await tap('Under 6 months', '[data-testid="kept-role-for"]');
      await tap('Continue');
      expect(rpc.mock.calls[0][1]).toEqual({
         p_answers: { ...nothing, pays: ['rent'], longest: 'rent', kept_for: 'gt12', last_paid: 'month', helps: true, role: 'help', role_for: 'lt6' },
         p_proof: []
      });
   });

   it('a save that fails twice never traps them', async () => {
      rpc.mockResolvedValue({ data: null, error: { code: 'X' } });
      await tap('Nothing every month');
      await tap('Continue');
      await tap('No', '[data-testid="kept-helps"]');
      await tap('Continue');
      expect(done).not.toHaveBeenCalled();
      expect(box.textContent).toContain('Couldn’t save');
      await tap('Continue');
      expect(done).toHaveBeenCalledOnce();
   });
});
