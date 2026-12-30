import { act, createElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setupProblem } from '@/app/admin/RecruitingSection';
import RecruitPage from '@/app/recruit/page';
import {
   fillRecruitText,
   lineProblem,
   parseRecruitBoard,
   PROPOSED_TEXTS,
   RECRUIT_SAMPLE,
   recruitLangs,
   recruitTextFor,
   recruitToday,
   saveApplicationSource
} from '@/lib/recruitBoard';

const rpc = vi.fn();
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));
vi.mock('react-redux', () => ({ useSelector: () => 'u1' }));

let container: HTMLDivElement;
let root: Root;
const text = () => container.textContent ?? '';
const button = (label: string, within: ParentNode = container) => {
   const el = Array.from(within.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim() === label);
   if (!el) throw new Error(`no "${label}" button`);
   return el;
};
const click = (el: HTMLElement) => act(async () => el.click());
const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) =>
   act(async () => {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
   });
const show = async (address: string, sample: boolean) => {
   const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
   await act(async () => {
      root.render(
         createElement(
            QueryClientProvider,
            { client },
            createElement(MemoryRouter, { initialEntries: [address] }, createElement(RecruitPage, { sample }))
         )
      );
   });
   await act(async () => new Promise((r) => setTimeout(r, 0)));
};

beforeEach(() => {
   (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
   rpc.mockReset();
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
});

describe('find partners: rules', () => {
   it('today: replies, follow-ups that are due, and new people up to what is left of the cap', () => {
      const t = recruitToday(RECRUIT_SAMPLE);
      expect([t.replies.length, t.due.length, t.fresh.length, t.left]).toEqual([1, 1, 2, 8]);
      expect(recruitToday({ ...RECRUIT_SAMPLE, first_today: 9 }).fresh).toHaveLength(1);
      expect(recruitToday({ ...RECRUIT_SAMPLE, first_today: 12 })).toMatchObject({ fresh: [], left: 0 });
      expect(recruitToday({ ...RECRUIT_SAMPLE, today: '2026-12-28' }).due).toEqual([]);
   });

   it('a warning on Facebook takes Facebook people out of today, the reply stays', () => {
      const t = recruitToday({ ...RECRUIT_SAMPLE, stopped_today: ['facebook', 'tiktok'] });
      expect([t.replies.length, t.due.length, t.fresh.length]).toEqual([1, 0, 0]);
   });

   it('the personal line: no money, no promise, never as if they were Moodeng', () => {
      for (const bad of [
         '',
         'Nice page',
         'You get $5 for each one',
         'We pay 300 pesos a friend',
         'I am Moodeng, hello there',
         'It is a guaranteed loan'
      ])
         expect(lineProblem(bad), bad).not.toBeNull();
      expect(lineProblem('I liked your video about the 52 week challenge.')).toBeNull();
   });

   it('fills a text once: braces typed in a name or a line stay as typed', () => {
      const p = { name: '{{me}} Page', ref: 'abc123' };
      expect(fillRecruitText('Hi {{name}}, {{me}} here. {{line}} {{form}}', p, 'Kim', ' a  {{form}} ')).toBe(
         'Hi {{me}} Page, Kim here. a {{form}} https://moodeng.app/creator?r=abc123'
      );
   });

   it('the proposed texts name no amount and offer a way out', () => {
      for (const t of PROPOSED_TEXTS) expect(t.body).not.toMatch(/[$₱]|\d/);
      expect(recruitTextFor(PROPOSED_TEXTS, 'first', 'en')?.body).toContain('I won’t write again');
      expect(recruitTextFor(PROPOSED_TEXTS, 'first', 'fil')?.body).toContain('hindi na ako magme-message ulit');
   });

   it('each text is there in both languages, and one language alone is used for everybody', () => {
      expect(recruitLangs(PROPOSED_TEXTS)).toEqual(['en', 'fil']);
      for (const kind of ['first', 'follow_up', 'details'] as const)
         for (const lang of ['en', 'fil'] as const) expect(recruitTextFor(PROPOSED_TEXTS, kind, lang)).toMatchObject({ kind, lang });
      const english = PROPOSED_TEXTS.filter((t) => t.lang === 'en');
      expect(recruitLangs(english)).toEqual(['en']);
      expect(recruitTextFor(english, 'first', 'fil')?.lang).toBe('en');
      // An answer from before the language was sent.
      expect(parseRecruitBoard({ texts: [{ id: 1, kind: 'first', label: 'a', body: 'b' }] }).texts[0].lang).toBe('en');
   });

   it('anything odd from the server is closed, not open', () => {
      for (const raw of [null, 'x', {}, { allowed: 'yes' }]) expect(parseRecruitBoard(raw).allowed).toBe(false);
      expect(parseRecruitBoard({ allowed: true, people: [{ id: 'a', platform: 'linkedin', stage: 'checked' }, null] }).people).toEqual([]);
   });

   it('says what keeps the page shut', () => {
      const r = { name: 'Kim', username: 'kim', cap: 10, access: 'ok', signed: true };
      const all = { recruiters: [r], has_contract: true, has_texts: true };
      expect(setupProblem(all)).toBeNull();
      expect(setupProblem({ ...all, recruiters: [{ ...r, access: 'two_jobs' }] })).toContain('follow-up list');
      expect(setupProblem({ ...all, has_contract: false })).toContain('contract');
      expect(setupProblem({ ...all, recruiters: [{ ...r, signed: false }] })).toContain('did not sign');
   });

   it('the application link never stands in the way of applying', async () => {
      await saveApplicationSource('a1', null);
      await saveApplicationSource('a1', '<script>');
      expect(rpc).not.toHaveBeenCalled();
      rpc.mockRejectedValueOnce(new Error('down'));
      await expect(saveApplicationSource('a1', 'abc123def456')).resolves.toBeUndefined();
      expect(rpc).toHaveBeenCalledWith('creator_apply_source', { p_id: 'a1', p_ref: 'abc123def456' });
   });
});

describe('find partners: the page', () => {
   it('preview: write a line, tap "I sent it", they leave the list, nothing reaches the server', async () => {
      await show('/recruit-preview', true);
      expect(text()).toContain('1 reply waiting');
      const card = container.querySelector<HTMLElement>('article[aria-label="VA Life by Carlo"]')!;
      expect(button('I sent it', card).disabled).toBe(true);
      await type(card.querySelector('textarea')!, 'You earn $5 with us');
      expect(button('I sent it', card).disabled).toBe(true);
      await type(card.querySelector('textarea')!, 'I liked your answers under the last post.');
      expect(card.textContent).toContain('I’m Hana, and I work with Moodeng');
      await click(button('I sent it', card));
      expect(container.querySelector('article[aria-label="VA Life by Carlo"]')).toBeNull();
      expect(text()).toContain('7 new people today');
      expect(rpc).not.toHaveBeenCalled();
   });

   it('preview: Taglish changes every text and is kept for the next visit', async () => {
      window.localStorage.removeItem('recruit-lang');
      await show('/recruit-preview', true);
      expect(text()).not.toContain('Ako si Hana');
      await click(button('Taglish'));
      expect(text()).toContain('Ako si Hana');
      expect(text()).not.toContain('and I work with Moodeng');
      expect(button('Taglish').getAttribute('aria-pressed')).toBe('true');
      expect(window.localStorage.getItem('recruit-lang')).toBe('fil');
      window.localStorage.removeItem('recruit-lang');
   });

   it('preview: saving needs all four looks', async () => {
      await show('/recruit-preview?tab=find', true);
      const [link, name] = Array.from(container.querySelectorAll<HTMLInputElement>('input:not([type=checkbox])'));
      await type(link, 'facebook.com/some.page');
      await type(name, 'Some Page');
      await type(container.querySelector('textarea')!, 'Budget tips');
      await click(button('Save'));
      expect(text()).toContain('Tick all four boxes first');
      for (const box of Array.from(container.querySelectorAll<HTMLInputElement>('input[type=checkbox]'))) await click(box);
      await click(button('Save'));
      expect(text()).toContain('Some Page is saved');
   });

   it('nobody without a row gets in; somebody with two jobs is told to wait', async () => {
      rpc.mockResolvedValue({ data: { allowed: false }, error: null });
      await show('/recruit', false);
      expect(text()).toContain('This page is for our team');
      expect(container.querySelectorAll('nav')).toHaveLength(0);
   });

   it('the contract comes before everything else', async () => {
      await show('/recruit-preview?contract=sign', true);
      expect(text()).toContain('Type your full name to sign');
      expect(text()).not.toContain('Ipon with Tess');
   });

   it('a refusal from the server is said in words', async () => {
      const contract = {
         enabled: true,
         signed: true,
         version: 1,
         title: 'C',
         body: 'Text of it',
         company_signer: 'X',
         signed_name: 'Hana A',
         signed_at: '2026-12-29T00:00:00Z'
      };
      rpc.mockImplementation((fn: string) =>
         Promise.resolve({ data: fn === 'my_recruit_board' ? { ...RECRUIT_SAMPLE, contract } : { ok: false, why: 'cap' }, error: null })
      );
      await show('/recruit', false);
      const card = container.querySelector<HTMLElement>('article[aria-label="VA Life by Carlo"]')!;
      await type(card.querySelector('textarea')!, 'I liked your answers under the last post.');
      await click(button('I sent it', card));
      expect(text()).toContain('That’s all for today');
   });
});
