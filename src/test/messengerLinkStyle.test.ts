import { beforeEach, describe, expect, it, vi } from 'vitest';

import { loadMessengerLinkStyle, resetMessengerLinkStyle } from '@/lib/messengerLinkStyle';

const rpc = vi.hoisted(() => vi.fn<(fn: string) => Promise<{ data: unknown; error: { message: string } | null }>>());
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc }) }));

// Which Confirm-Facebook link the site builds is asked of the database at run time (messenger_link_style,
// switch messenger_no_sendpulse). Anything but a clear 'own' is the link we have always used.
describe('loadMessengerLinkStyle', () => {
   beforeEach(() => {
      rpc.mockReset();
      resetMessengerLinkStyle();
   });

   it("'own' from the database is the new link, asked once and then remembered", async () => {
      rpc.mockResolvedValue({ data: 'own', error: null });
      expect(await loadMessengerLinkStyle()).toBe('own');
      expect(await loadMessengerLinkStyle()).toBe('own');
      expect(rpc).toHaveBeenCalledTimes(1);
      expect(rpc).toHaveBeenCalledWith('messenger_link_style');
   });

   it('two screens asking at once share one request', async () => {
      rpc.mockResolvedValue({ data: 'own', error: null });
      expect(await Promise.all([loadMessengerLinkStyle(), loadMessengerLinkStyle()])).toEqual(['own', 'own']);
      expect(rpc).toHaveBeenCalledTimes(1);
   });

   it("the switch off ('sendpulse'), or any other answer, is the old link", async () => {
      rpc.mockResolvedValue({ data: 'sendpulse', error: null });
      expect(await loadMessengerLinkStyle()).toBe('sendpulse');
      resetMessengerLinkStyle();
      rpc.mockResolvedValue({ data: 'MDNG-ABC123', error: null });
      expect(await loadMessengerLinkStyle()).toBe('sendpulse');
      resetMessengerLinkStyle();
      rpc.mockResolvedValue({ data: null, error: null });
      expect(await loadMessengerLinkStyle()).toBe('sendpulse');
   });

   it('the function is not there yet (migration not applied), or the network fails: the old link, and it asks again next time', async () => {
      rpc.mockResolvedValueOnce({ data: null, error: { message: 'function public.messenger_link_style() does not exist' } });
      expect(await loadMessengerLinkStyle()).toBe('sendpulse');
      rpc.mockRejectedValueOnce(new Error('Failed to fetch'));
      expect(await loadMessengerLinkStyle()).toBe('sendpulse');
      rpc.mockResolvedValue({ data: 'own', error: null });
      expect(await loadMessengerLinkStyle()).toBe('own');
      expect(rpc).toHaveBeenCalledTimes(3);
   });
});
