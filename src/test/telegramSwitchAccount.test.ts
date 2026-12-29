import type { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { completeTelegramSignIn } from '@/views/indonesia/completeTelegramSignIn';

const { auth, clearPreviousAccountData } = vi.hoisted(() => ({
   auth: { getSession: vi.fn(), setSession: vi.fn() },
   clearPreviousAccountData: vi.fn()
}));

vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ auth }) }));
vi.mock('@/store/slices/authSlice', () => ({ clearPreviousAccountData, fetchUser: vi.fn() }));

const signIn = () =>
   completeTelegramSignIn({
      session: { access_token: 'a', refresh_token: 'r' },
      idIntent: false,
      dispatch: vi.fn(() => ({ unwrap: async () => undefined })) as never,
      queryClient: {} as QueryClient,
      next: '/repay'
   });

const openAccount = (id: string | null) => auth.getSession.mockResolvedValue({ data: { session: id ? { user: { id } } : null } });

describe('a Telegram sign-in in a browser that is already in use', () => {
   beforeEach(() => {
      vi.clearAllMocks();
      auth.setSession.mockResolvedValue({ data: { user: { id: 'new' } }, error: null });
   });

   it('another account was open: what it left here is cleared, after the switch worked', async () => {
      openAccount('old');
      expect(await signIn()).toEqual({ path: '/repay' });
      expect(clearPreviousAccountData).toHaveBeenCalledTimes(1);
      expect(clearPreviousAccountData.mock.invocationCallOrder[0]).toBeGreaterThan(auth.setSession.mock.invocationCallOrder[0]);
   });

   it('the same account, or nobody signed in: nothing is cleared', async () => {
      openAccount('new');
      await signIn();
      openAccount(null);
      await signIn();
      expect(clearPreviousAccountData).not.toHaveBeenCalled();
   });

   it('the switch failed: the open account keeps everything', async () => {
      openAccount('old');
      auth.setSession.mockResolvedValue({ data: { user: null }, error: { message: 'no' } });
      expect(await signIn()).toEqual({ error: 'no' });
      expect(clearPreviousAccountData).not.toHaveBeenCalled();
   });
});
