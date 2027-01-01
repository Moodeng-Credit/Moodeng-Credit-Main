// Account → "My papers": everything they sent, in their words (my_sent_papers). Everybody is made up.
import { act, createElement as h } from 'react';

import { configureStore } from '@reduxjs/toolkit';
import { createRoot, type Root } from 'react-dom/client';
import { Provider } from 'react-redux';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { parseSentPapers, sentWords } from '@/lib/sentPapers';
import SentPapers from '@/views/account/SentPapers';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const server = vi.hoisted(() => ({ papers: null as unknown, info: null as unknown, down: false, asked: [] as Array<[string, unknown]> }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      auth: {
         getUser: async () => ({ data: { user: { id: 'u1' } } }),
         getSession: async () => ({ data: { session: { user: { id: 'u1' } } } })
      },
      rpc: async (fn: string, args?: unknown) => {
         server.asked.push([fn, args]);
         if (server.down) return { data: null, error: { message: 'down' } };
         return { data: fn === 'my_sent_papers' ? server.papers : server.info, error: null };
      }
   })
}));

const NOW = Date.parse('2030-01-12T04:00:00Z');
const line = (more: object = {}) => ({
   at: '2030-01-11T04:00:00Z',
   door: 'form',
   what: 'gcash',
   days: [],
   files: 1,
   state: 'received',
   ...more
});
const words = (more: object, lang: 'en' | 'fil' = 'en') => sentWords(parseSentPapers([line(more)])![0], lang, NOW);
const plain = (text: string | null) => (text ?? '').replace(/\u00a0/g, ' ').replace(/\u2060/g, '');

describe('one line in words', () => {
   it('what, which days, when and where from, and what became of it', () => {
      const w = words({
         files: 3,
         door: 'sign_up',
         days: [
            { from: '2029-11-28', to: '2029-12-03' },
            { from: '2029-12-05', to: '2029-12-05' }
         ]
      });
      expect([w.title, plain(w.days), plain(w.sent), w.state, w.reason, w.button]).toEqual([
         'GCash history',
         '28 Nov to 3 Dec, 5 Dec',
         '3 files · Sent 11 Jan · sign-up',
         'We have it',
         null,
         null
      ]);
      const fil = words({ files: 3, door: 'link' }, 'fil');
      expect([plain(fil.sent), fil.state]).toEqual(['3 files · Na-send 11 Jan · link namin', 'Nasa amin na']);
   });

   it('a day long ago has its year; the day is the one in the Philippines', () => {
      expect(plain(words({ at: '2028-12-31T20:00:00Z', door: 'page' }).sent)).toBe('Sent 1 Jan 2029');
   });

   it('to send again: the reason of her card and one button; sent again since: the reason only', () => {
      const again = words({ state: 'again', reason: 'cut_off', to: '/documents?again=1' });
      expect([again.state, again.reason, again.button]).toEqual([
         'Please send it again',
         'The amounts are cut off. Send it again, amounts showing. Screenshots are fine.',
         'Send it again'
      ]);
      const old = words({ state: 'unused', reason: 'cut_off' });
      expect([old.state, old.reason, old.button]).toEqual(['We could not use it', 'The amounts are cut off.', null]);
      expect(words({ what: 'pdf', state: 'not_opened', reason: 'password_protected', to: '/proof/abc' }).button).toBe('Help us open it');
   });

   it('the server’s answer: an unknown line is left out, an unknown word is plain, and a button only leads to our own pages', () => {
      expect(parseSentPapers({})).toBeNull();
      const [one, ...rest] = parseSentPapers([
         line({ what: 'new_kind', door: 'new_door', to: 'https://example.com' }),
         line({ state: 'secret' }),
         line({ at: 'x' }),
         null
      ])!;
      expect([one.what, one.door, one.to, rest.length]).toEqual(['paper', 'page', null, 0]);
   });
});

let box: HTMLElement;
let root: Root;
let path = '';
const Where = () => {
   const at = useLocation();
   path = at.pathname + at.search;
   return null;
};
const open = async (status = 'approved') => {
   const store = configureStore({ reducer: { auth: () => ({ user: { id: 'u1', loanAccessStatus: status } }) } });
   await act(async () => root.render(h(Provider, { store, children: h(MemoryRouter, null, h(SentPapers), h(Where)) })));
   await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
};
const buttons = () => [...box.querySelectorAll('button')];
/** Filled = connectKit's purple button. */
const filled = () =>
   buttons()
      .filter((b) => b.className.includes('bg-[#6b55f7]'))
      .map((b) => b.textContent);
const tap = (text: string) =>
   act(async () =>
      buttons()
         .find((b) => b.textContent === text)!
         .click()
   );

describe('the page', () => {
   beforeEach(() => {
      Object.assign(server, { papers: [], info: null, down: false, asked: [] });
      box = document.createElement('div');
      document.body.append(box);
      root = createRoot(box);
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      box.remove();
   });

   it('asks for nobody by id, and shows the newest on top', async () => {
      server.papers = [line(), line({ at: '2030-01-02T04:00:00Z', what: 'payslip' })];
      await open();
      expect(server.asked.find(([fn]) => fn === 'my_sent_papers')).toEqual(['my_sent_papers', undefined]);
      expect([...box.querySelectorAll('li')].map((li) => li.querySelector('p')?.textContent)).toEqual(['GCash history', 'Payslip']);
      expect(filled()).toEqual([]);
      await tap('Send a paper');
      expect(path).toBe('/documents?again=1');
   });

   it('one filled button at most: the first paper to send again; with a link open, the link', async () => {
      const again = { state: 'again', reason: 'unreadable', to: '/documents?again=1' };
      server.papers = [
         line(),
         line({ ...again, what: 'payslip' }),
         line({ what: 'pdf', state: 'not_opened', reason: 'password_protected', to: '/proof/abc' })
      ];
      await open();
      expect(filled()).toEqual(['Send it again']);
      await act(async () => root.unmount());
      root = createRoot(box);
      server.info = { token: 'tok', items: [] };
      await open();
      expect(filled()).toEqual(['See what to send']);
      await tap('See what to send');
      expect(path).toBe('/proof/tok');
   });

   it('nothing sent yet: says what comes here, and the way to send', async () => {
      await open();
      expect(box.textContent).toContain('You have not sent anything yet');
      expect(filled()).toEqual(['Send a paper']);
   });

   it('did not load: says so, never "nothing sent", and tries again', async () => {
      server.down = true;
      await open();
      expect(box.textContent).toContain('did not load');
      expect(box.textContent).not.toContain('not sent anything');
      server.down = false;
      server.papers = [line()];
      await tap('Try again');
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
      expect(box.textContent).toContain('GCash history');
   });

   it('a long list starts with ten', async () => {
      server.papers = Array.from({ length: 14 }, (_, i) => line({ at: new Date(NOW - i * 86_400_000).toISOString() }));
      await open();
      expect(box.querySelectorAll('li')).toHaveLength(10);
      await tap('Show all 14');
      expect(box.querySelectorAll('li')).toHaveLength(14);
   });

   it('turned down: the list, and nothing asked', async () => {
      server.papers = [line({ state: 'again', reason: 'unreadable', to: '/documents?again=1' })];
      server.info = { token: 'tok', items: [] };
      await open('rejected');
      expect(box.querySelectorAll('li')).toHaveLength(1);
      expect(buttons()).toEqual([]);
   });
});
