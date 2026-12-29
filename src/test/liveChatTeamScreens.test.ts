import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isTeamScreen } from '@/lib/teamScreen';

// The support chat script comes from another deployment: it must never start on the team's screens, whichever
// call asks for it, and it must still start when the same tab moves on to a normal screen.

vi.mock('posthog-js', () => ({ default: {} }));

const scripts = () => document.querySelectorAll('script[data-moodeng-support]');
const at = (path: string) => window.history.replaceState(null, '', path);
const freshChat = async () => {
   vi.resetModules();
   return import('@/lib/support/liveChat');
};

describe('support chat on team screens', () => {
   beforeEach(() => {
      vi.useFakeTimers();
   });
   afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
      scripts().forEach((s) => s.remove());
      delete window.MoodengSupport;
      at('/');
   });

   it('no call loads it there, and none is left waiting', async () => {
      for (const path of ['/admin', '/admin/user/1', '/follow-up']) {
         at(path);
         const chat = await freshChat();
         const before = vi.getTimerCount();
         chat.loadSupportChat();
         chat.identifySupport({ nickname: 'sample' });
         chat.onSupportMessageReceived(() => {});
         chat.hideSupportLauncher();
         chat.signalSupportProblem();
         chat.resetSupportSession();
         expect(scripts(), path).toHaveLength(0);
         expect(vi.getTimerCount(), path).toBe(before);

         at('/dashboard');
         chat.loadSupportChat();
         chat.loadSupportChat();
         expect(scripts(), path).toHaveLength(1);
         scripts().forEach((s) => s.remove());
      }
   });

   it('a chat button on a team screen opens the help page', async () => {
      const open = vi.spyOn(window, 'open').mockReturnValue(null);
      at('/admin');
      const chat = await freshChat();
      chat.openSupportChat('Payout');
      expect(open).toHaveBeenCalledWith('/support', '_blank', 'noopener');
      expect(scripts()).toHaveLength(0);
   });

   it('a chat already loaded in this tab still opens', async () => {
      const open = vi.spyOn(window, 'open').mockReturnValue(null);
      const openChat = vi.fn();
      window.MoodengSupport = { open: openChat } as unknown as typeof window.MoodengSupport;
      at('/admin');
      const chat = await freshChat();
      chat.openSupportChat('Payout');
      expect(openChat).toHaveBeenCalledWith('Payout');
      expect(open).not.toHaveBeenCalled();
   });

   it('only the real team pages count', () => {
      expect(['/admin', '/admin/', '/Admin/relay', '/follow-up', '/follow-up/x'].every((p) => isTeamScreen(p))).toBe(true);
      expect(['/administrator', '/follow-up-preview', '/', '/dashboard', '/repay'].some((p) => isTeamScreen(p))).toBe(false);
   });
});
