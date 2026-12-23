// A signed-out visitor is an empty user (id ''), not a missing one. The gate asked the server about them on every page
// (103 refusals a day, 2026-12-23), and the visitor waited for the answer.
import { act, createElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { usePreKycGate } from '@/hooks/usePreKycGate';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({ user: {} as Record<string, unknown>, asked: [] as string[] }));
vi.mock('react-redux', () => ({ useSelector: (pick: (state: unknown) => unknown) => pick({ auth: { user: h.user } }) }));
vi.mock('@/lib/supabase/client', () => ({
   isSupabaseBrowserConfigured: () => true,
   getSupabaseBrowserClient: () => ({
      rpc: async (name: string) => {
         h.asked.push(name);
         return { data: name === 'my_pre_kyc_gate' ? true : {}, error: null };
      }
   })
}));

let root: Root;
let seen: ReturnType<typeof usePreKycGate>;
const Probe = () => {
   seen = usePreKycGate();
   return null;
};
const show = async () => {
   const client = new QueryClient();
   await act(async () => root.render(createElement(QueryClientProvider, { client }, createElement(Probe))));
   await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
};

beforeEach(() => {
   h.asked = [];
   root = createRoot(document.createElement('div'));
});
afterEach(() => act(() => root.unmount()));

describe('the pre-KYC gate', () => {
   it('signed out: nothing is asked and nobody waits', async () => {
      h.user = { id: '', username: '', email: '' };
      await show();
      expect(h.asked).toEqual([]);
      expect(seen).toMatchObject({ isGated: false, isLoading: false });
   });

   it('a new borrower: asked as before', async () => {
      h.user = { id: 'u1', username: 'new', email: 'new@moodeng.local', userRole: 'borrower' };
      await show();
      expect(h.asked[0]).toBe('my_pre_kyc_gate');
      expect(seen.isGated).toBe(true);
   });
});
