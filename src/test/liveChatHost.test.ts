import { act, createElement } from 'react';

import { type NavigateFunction, MemoryRouter, useNavigate } from 'react-router-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import LiveChatHost from '@/components/support/LiveChatHost';
import { identifySupport, loadSupportChat, onSupportMessageReceived, resetSupportSession } from '@/lib/support/liveChat';

// A team member moves between /admin and the normal app in one tab: the chat is set up when they leave the team
// screen, once, and a sign-out on the team screen still clears the thread for the next person.

const app = vi.hoisted(() => ({ auth: { isAuthChecked: true, user: null as null | { id: string; username: string } } }));
vi.mock('react-redux', () => ({ useSelector: (pick: (state: unknown) => unknown) => pick({ auth: app.auth }) }));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock('@/components/support/MessengerChatButton', () => ({ default: () => null }));
vi.mock('@/lib/support/liveChat', () => ({
   isSupportChatEnabled: true,
   hideSupportLauncher: vi.fn(),
   identifySupport: vi.fn(),
   loadSupportChat: vi.fn(),
   onSupportMessageReceived: vi.fn(),
   resetSupportSession: vi.fn()
}));

let navigate: NavigateFunction;
const Nav = () => {
   navigate = useNavigate();
   return null;
};

describe('LiveChatHost', () => {
   let root: Root;
   const show = (path: string) =>
      act(async () =>
         root.render(createElement(MemoryRouter, { initialEntries: [path] }, createElement(Nav), createElement(LiveChatHost)))
      );
   const go = (path: string) =>
      act(async () => {
         await navigate(path);
      });

   beforeEach(() => {
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
      vi.useFakeTimers();
      vi.clearAllMocks();
      app.auth = { isAuthChecked: true, user: { id: 'user-1', username: 'sample' } };
      root = createRoot(document.createElement('div'));
   });
   afterEach(() => {
      act(() => root.unmount());
      vi.useRealTimers();
      vi.unstubAllGlobals();
   });

   it('listens for replies once, however often they go to /admin and back', async () => {
      await show('/dashboard');
      await go('/admin');
      await go('/dashboard');
      expect(onSupportMessageReceived).toHaveBeenCalledTimes(1);
   });

   it('a tab opened on /admin gets the chat only after leaving it', async () => {
      await show('/admin');
      await act(async () => vi.advanceTimersByTime(5000));
      expect(loadSupportChat).not.toHaveBeenCalled();
      expect(onSupportMessageReceived).not.toHaveBeenCalled();
      vi.mocked(identifySupport).mockClear();

      await go('/dashboard');
      await act(async () => vi.advanceTimersByTime(5000));
      expect(loadSupportChat).toHaveBeenCalledTimes(1);
      expect(onSupportMessageReceived).toHaveBeenCalledTimes(1);
      expect(identifySupport).toHaveBeenCalledTimes(1);
   });

   it('signing out on /admin clears the thread on the next normal screen, once', async () => {
      await show('/admin');
      app.auth = { isAuthChecked: true, user: null };
      await go('/admin/loans');
      expect(resetSupportSession).not.toHaveBeenCalled();
      await go('/sign-in');
      await go('/dashboard');
      expect(resetSupportSession).toHaveBeenCalledTimes(1);
   });
});
