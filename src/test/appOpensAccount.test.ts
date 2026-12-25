import { act, createElement } from 'react';

import { configureStore } from '@reduxjs/toolkit';
import { createRoot, type Root } from 'react-dom/client';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// What the app asks about the signed-in account while it opens, with the real start-up check (AuthInitializer)
// and the real store. Everyone here is made up.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
   listener: null as null | ((event: string, session: unknown) => void),
   session: { access_token: 'token-1', user: { id: 'u-1', user_metadata: {} } },
   getUser: vi.fn(),
   profileReads: [] as Array<(answer: { data: unknown; error: { message: string } | null }) => void>
}));
vi.mock('@/lib/recordSessionIp', () => ({ recordSessionIp: vi.fn() }));
vi.mock('@/lib/push/webPushClient', () => ({ detachPushSubscriptionForSignOut: vi.fn() }));
vi.mock('@/lib/supabase/client', () => {
   const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: () => new Promise((resolve) => h.profileReads.push(resolve as never))
   };
   const client = {
      auth: {
         getSession: async () => ({ data: { session: h.session }, error: null }),
         getUser: h.getUser,
         refreshSession: async () => ({ error: null }),
         onAuthStateChange: (listener: typeof h.listener) => {
            h.listener = listener;
            return { data: { subscription: { unsubscribe: () => undefined } } };
         }
      },
      from: () => query
   };
   return { isSupabaseBrowserConfigured: () => true, getSupabaseBrowserClient: () => client };
});

const { default: authReducer, readServerAuthUser, resetAuthRequestSharing } = await import('@/store/slices/authSlice');
const { AuthInitializer } = await import('@/components/AuthInitializer');

const newStore = () =>
   configureStore({ reducer: { auth: authReducer }, middleware: (get) => get({ serializableCheck: false, immutableCheck: false }) });
let store: ReturnType<typeof newStore>;
let host: HTMLDivElement;
let root: Root;
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 5))));
const open = async () => {
   await act(async () =>
      root.render(createElement(Provider, { store, children: createElement(MemoryRouter, null, createElement(AuthInitializer)) }))
   );
   await settle();
};
const emailNow = async () => (await readServerAuthUser()).user?.email;

beforeEach(() => {
   resetAuthRequestSharing();
   h.profileReads = [];
   h.getUser.mockReset();
   h.getUser.mockImplementation(async () => ({ data: { user: { id: 'u-1', email: 'first@example.test', user_metadata: {} } }, error: null }));
   store = newStore();
   host = document.createElement('div');
   root = createRoot(host);
});
afterEach(() => act(() => root.unmount()));

describe("the server's answer to who is signed in", () => {
   it('the start-up check answers for the cards that come after it', async () => {
      await open();
      expect(await emailNow()).toBe('first@example.test');
      expect(h.getUser).toHaveBeenCalledTimes(1);
   });

   it.each([
      ['USER_UPDATED', { user: { id: 'u-1' } }],
      ['SIGNED_OUT', null]
   ])('is asked again after %s', async (event, session) => {
      await open();
      h.getUser.mockImplementation(async () => ({ data: { user: { id: 'u-1', email: 'second@example.test', user_metadata: {} } }, error: null }));
      await act(async () => h.listener?.(event, session));
      expect(await emailNow()).toBe('second@example.test');
   });
});
