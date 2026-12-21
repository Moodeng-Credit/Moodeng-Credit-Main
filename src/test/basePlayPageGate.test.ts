// /base-games with the base_lessons switch off (switches-off review R4, 2026-11-30): the route is reachable by
// typing the URL, so it must show the "not open right now" card, start no game and send no base_lesson_event.
// The RPC is mocked as supabase/migrations/20261130110000_base_lessons.sql answers: {enabled:false} when off.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();

vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: 'en' }) }));
vi.mock('react-redux', () => ({ useSelector: (pick: (state: unknown) => unknown) => pick({ auth: { user: { id: 'user-1' } } }) }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({ rpc }),
   isSupabaseBrowserConfigured: () => true
}));

const { default: BasePlayPage, basePlayGate } = await import('@/views/baseLessons/BasePlayPage');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

const mount = async () => {
   const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
   await act(async () => {
      root.render(h(QueryClientProvider, { client }, h(MemoryRouter, { initialEntries: ['/base-games'] }, h(BasePlayPage))));
   });
   // Let the query settle (fetchMyBaseLessons → withTimeout → react-query state).
   for (let i = 0; i < 5; i += 1) {
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, 0));
      });
   }
};

const rpcNames = () => rpc.mock.calls.map((call) => call[0]);

beforeEach(() => {
   rpc.mockReset();
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
});

afterEach(() => {
   act(() => root.unmount());
   container.remove();
});

describe('/base-games gate', () => {
   it('pure: loading until answered; only enabled === true opens it', () => {
      expect(basePlayGate('pending', undefined)).toBe('loading');
      expect(basePlayGate('error', undefined)).toBe('closed');
      expect(basePlayGate('success', null)).toBe('closed');
      expect(basePlayGate('success', { enabled: false } as never)).toBe('closed');
      expect(basePlayGate('success', { enabled: true } as never)).toBe('open');
   });

   it('switch off ({enabled:false}): the closed card, no game, no base_lesson_event', async () => {
      rpc.mockImplementation(async (fn: string) => (fn === 'my_base_lessons' ? { data: { enabled: false }, error: null } : { data: null, error: null }));
      await mount();
      expect(container.querySelector('[data-testid="base-games-closed"]')).not.toBeNull();
      expect(container.textContent).toContain('This one is not open right now.');
      expect(container.textContent).toContain('Back to home');
      expect(container.querySelector('.bl-plist')).toBeNull();
      expect(container.querySelector('[data-go]')).toBeNull();
      expect(container.textContent).not.toContain('Wrong network');
      expect(rpcNames()).toEqual(['my_base_lessons']);
      expect(rpcNames()).not.toContain('base_lesson_event');
   });

   it('RPC error (old database: 404 PGRST202): the closed card, no game, no base_lesson_event', async () => {
      rpc.mockImplementation(async () => ({ data: null, error: { code: 'PGRST202', message: 'not found' } }));
      await mount();
      // useBaseLessons retries once (about 1 s): meanwhile a neutral loading screen, nothing playable.
      expect(container.querySelector('.bl-plist')).toBeNull();
      for (let i = 0; i < 40 && !container.querySelector('[data-testid="base-games-closed"]'); i += 1) {
         await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 100));
         });
      }
      expect(container.querySelector('[data-testid="base-games-closed"]')).not.toBeNull();
      expect(container.querySelector('.bl-plist')).toBeNull();
      expect(rpcNames()).not.toContain('base_lesson_event');
   });

   it('switch on: the Play list', async () => {
      rpc.mockImplementation(async (fn: string) =>
         fn === 'my_base_lessons' ? { data: { enabled: true, lesson_passed_at: null }, error: null } : { data: null, error: null }
      );
      await mount();
      expect(container.querySelector('[data-testid="base-games-closed"]')).toBeNull();
      expect(container.querySelectorAll('.bl-plist [data-go]').length).toBe(3);
      // Opening the list starts nothing by itself.
      expect(rpcNames()).not.toContain('base_lesson_event');
   });
});
