import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const configured = vi.fn(() => true);
vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: () => configured(),
   getSupabaseBrowserClient: () => ({ rpc })
}));

const load = async () => {
   vi.resetModules();
   return import('@/lib/messengerSignin');
};

describe('is the Messenger sign-in offer shown?', () => {
   beforeEach(() => {
      rpc.mockReset();
      configured.mockReset();
      configured.mockReturnValue(true);
   });

   it('yes only when the database says it is on for everyone, and it is asked once', async () => {
      rpc.mockResolvedValue({ data: true, error: null });
      const { readMessengerSigninOn } = await load();
      expect(await readMessengerSigninOn()).toBe(true);
      expect(await readMessengerSigninOn()).toBe(true);
      expect(rpc).toHaveBeenCalledTimes(1);
      expect(rpc).toHaveBeenCalledWith('get_messenger_signin_on');
   });

   it('no when it is off, in test, or the answer is anything else', async () => {
      for (const data of [false, null, 'on', 1]) {
         rpc.mockResolvedValue({ data, error: null });
         const { readMessengerSigninOn } = await load();
         expect(await readMessengerSigninOn()).toBe(false);
      }
   });

   it('no, and nothing breaks, when it cannot be asked', async () => {
      rpc.mockRejectedValue(new Error('offline'));
      expect(await (await load()).readMessengerSigninOn()).toBe(false);

      rpc.mockImplementation(() => {
         throw new Error('no client');
      });
      expect(await (await load()).readMessengerSigninOn()).toBe(false);

      // A test double that answers nothing at all.
      rpc.mockReset();
      rpc.mockReturnValue(undefined);
      expect(await (await load()).readMessengerSigninOn()).toBe(false);

      configured.mockReturnValue(false);
      rpc.mockReset();
      expect(await (await load()).readMessengerSigninOn()).toBe(false);
      expect(rpc).not.toHaveBeenCalled();
   });
});
