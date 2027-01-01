import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import LiveChatHost from '@/components/support/LiveChatHost';
import { messengerSupportLinkProps } from '@/components/support/MessengerChatButton';
import { SupportContactsModalHost } from '@/components/support/SupportContactsModal';

import { MESSENGER_DESKTOP_CHAT_LINK } from '@/config/contactVerification';
import { onMessengerTap, openSupportChat } from '@/lib/support/liveChat';
import { isTeamScreen } from '@/lib/teamScreen';
import { SUPPORT_FACEBOOK_URL } from '@/views/support/constants';

// "Take me to a person" goes to Messenger; where Messenger can't be opened, the "Support contacts" card shows.

const phone = vi.hoisted(() => ({ host: null as null | 'facebook', android: false, desktop: false, capture: vi.fn() }));
vi.mock('posthog-js', () => ({ default: { capture: phone.capture } }));
vi.mock('@/lib/inAppBrowser', async (original) => ({ ...(await original<object>()), metaIosHost: () => phone.host }));
vi.mock('@/config/contactVerification', async (original) => ({
   ...(await original<object>()),
   isAndroidBrowser: () => phone.android,
   isDesktopBrowser: () => phone.desktop
}));

const at = (path: string) => window.history.replaceState(null, '', path);

describe('getting to a person', () => {
   let root: Root;
   let box: HTMLDivElement;
   const render = (element: ReturnType<typeof createElement>) => act(() => root.render(element));

   beforeEach(() => {
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
      vi.useFakeTimers();
      vi.spyOn(window, 'open').mockReturnValue(null);
      phone.capture.mockClear();
      Object.assign(phone, { host: null, android: false, desktop: false });
      box = document.createElement('div');
      root = createRoot(box);
   });
   afterEach(() => {
      act(() => root.unmount());
      vi.useRealTimers();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
      at('/');
   });

   it('computer: opens the Page chat in a new tab', () => {
      phone.desktop = true;
      openSupportChat('Repay');
      expect(window.open).toHaveBeenCalledWith(MESSENGER_DESKTOP_CHAT_LINK, '_blank', 'noopener,noreferrer');
      expect(phone.capture.mock.calls).toEqual([['support_messenger_tapped', { route: 'desktop', source: 'app_button' }]]);
   });

   it('team screen: opens the help page and counts nothing', () => {
      phone.desktop = true;
      at('/admin/user/1');
      openSupportChat('Payout');
      expect(window.open).toHaveBeenCalledWith('/support', '_blank', 'noopener');
      expect(phone.capture).not.toHaveBeenCalled();
   });

   it('iPhone inside the Facebook app: shows the contacts card, with our Page first', () => {
      phone.host = 'facebook';
      render(createElement(SupportContactsModalHost));
      act(() => openSupportChat('Repay'));
      expect(window.open).not.toHaveBeenCalled();
      expect(box.textContent).not.toContain('Live chat');
      const [page, email] = [...box.querySelectorAll('a')];
      expect(page.textContent).toBe('Message us on FacebookOpen our Page and tap Message');
      expect(page.href).toBe(SUPPORT_FACEBOOK_URL);
      expect(page.target).toBe('');
      expect(email.href).toBe('mailto:support@moodeng.app');
   });

   it('the help links show the same card there instead of following the link', () => {
      phone.host = 'facebook';
      render(createElement(SupportContactsModalHost));
      const preventDefault = vi.fn();
      act(() => messengerSupportLinkProps('signin_help').onClick({ preventDefault } as never));
      expect(preventDefault).toHaveBeenCalledTimes(1);
      expect(box.querySelector('[role="alertdialog"]')).not.toBeNull();
      expect(phone.capture).toHaveBeenCalledWith('support_messenger_tapped', { route: 'no_messenger', source: 'signin_help' });
   });

   it('Android: the card shows only when Messenger did not open', () => {
      render(createElement(SupportContactsModalHost));
      const visible = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      onMessengerTap('android_app', 'app_button');
      act(() => void vi.advanceTimersByTime(1500));
      expect(box.querySelector('[role="alertdialog"]')).toBeNull();

      visible.mockReturnValue('visible');
      onMessengerTap('android_app', 'app_button');
      act(() => void vi.advanceTimersByTime(1500));
      expect(box.querySelector('[role="alertdialog"]')).not.toBeNull();
      expect(phone.capture).toHaveBeenLastCalledWith('support_messenger_fallback', { route: 'android_app', source: 'app_button' });
   });

   it('the floating button is on the help pages only', () => {
      for (const [path, shown] of [
         ['/support', true],
         ['/help', true],
         ['/dashboard', false],
         ['/admin', false],
         ['/follow-up', false]
      ] as const) {
         render(createElement(MemoryRouter, { key: path, initialEntries: [path] }, createElement(LiveChatHost)));
         expect(box.querySelector('.messenger-chat-button') !== null, path).toBe(shown);
      }
   });

   it('only the real team pages count as team screens', () => {
      expect(['/admin', '/admin/', '/Admin/relay', '/follow-up', '/follow-up/x'].every((p) => isTeamScreen(p))).toBe(true);
      expect(['/administrator', '/follow-up-preview', '/', '/dashboard', '/repay'].some((p) => isTeamScreen(p))).toBe(false);
   });
});
