// The bar with their next step is loaded for signed-in borrowers only, and the next pages are fetched only once this one is on the screen.
import { act, createElement } from 'react';

import { configureStore } from '@reduxjs/toolkit';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { JourneyNudgeHost } from '@/components/onboarding/JourneyNudgeHost';

import { usePreloadNextPages } from '@/hooks/usePreloadNextPages';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const loaded = vi.hoisted(() => ({ times: 0 }));
vi.mock('@/components/onboarding/JourneyNudge', () => {
   loaded.times++;
   return { JourneyNudge: ({ bottomNavVisible }: { bottomNavVisible: boolean }) => `bar ${bottomNavVisible}` };
});

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));

describe('JourneyNudgeHost', () => {
   it('nobody and a lender: not loaded; a borrower: the bar; signed out: a closed bar comes back', async () => {
      type User = { userRole: string } | null;
      const store = configureStore({
         reducer: {
            auth: (state: { user: User } = { user: null }, action: { type: string; user?: User }) =>
               action.type === 'is' ? { user: action.user ?? null } : state
         }
      });
      const box = document.createElement('div');
      const root = createRoot(box);
      const be = (user: User) => act(async () => void store.dispatch({ type: 'is', user }));
      sessionStorage.setItem('moodeng-journey-nudge-hidden', '1');
      await act(async () =>
         root.render(createElement(Provider, { store, children: createElement(JourneyNudgeHost, { bottomNavVisible: true }) }))
      );
      expect(sessionStorage.getItem('moodeng-journey-nudge-hidden')).toBeNull();
      await be({ userRole: 'lender' });
      await settle();
      expect([loaded.times, box.textContent]).toEqual([0, '']);
      await be({ userRole: 'borrower' });
      await settle();
      expect([loaded.times, box.textContent]).toEqual([1, 'bar true']);
      await act(async () => root.unmount());
   });
});

describe('usePreloadNextPages', () => {
   afterEach(() => vi.useRealTimers());

   it('waits while the loading screen is up', async () => {
      vi.useFakeTimers();
      const preload = vi.fn(async () => undefined);
      const next = { '/a': [{ preload }] };
      const Page = () => {
         usePreloadNextPages('/a', next);
         return null;
      };
      const loading = document.createElement('div');
      loading.className = 'loading';
      document.body.append(loading);
      const root = createRoot(document.createElement('div'));
      await act(async () => root.render(createElement(Page)));
      await act(() => vi.advanceTimersByTimeAsync(6000));
      expect(preload).not.toHaveBeenCalled();
      loading.remove();
      await act(() => vi.advanceTimersByTimeAsync(2500));
      expect(preload).toHaveBeenCalledTimes(1);
      await act(async () => root.unmount());
   });
});
