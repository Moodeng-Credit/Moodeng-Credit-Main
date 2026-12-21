import { describe, expect, it, vi } from 'vitest';

// A phone that closed the tab while fetchUser hung (2026-12-01 outage) saved isLoading: true. Signed out
// on the next visit, ProtectedRoute showed <Loading /> forever. Restoring must drop the in-flight flags.
describe('persisted auth in-flight flags', () => {
   it('a saved isLoading: true does not survive a restore from storage', async () => {
      localStorage.setItem(
         'persist:root',
         JSON.stringify({
            auth: JSON.stringify({ user: { id: '' }, username: null, isLoading: true, isSigningOut: true, isAuthChecked: true, error: 'x', userProfiles: {} }),
            _persist: JSON.stringify({ version: -1, rehydrated: true })
         })
      );
      vi.resetModules();
      const { persistor, store } = await import('@/store/store');
      await new Promise<void>((resolve) => {
         if (persistor.getState().bootstrapped) return resolve();
         const unsub = persistor.subscribe(() => {
            if (persistor.getState().bootstrapped) {
               unsub();
               resolve();
            }
         });
      });
      const auth = store.getState().auth;
      expect(auth.isLoading).toBe(false);
      expect(auth.isSigningOut).toBe(false);
      expect(auth.error).toBeNull();
      expect(auth.isAuthChecked).toBe(true);
   });

   it('clearAuth resets isLoading', async () => {
      const { store } = await import('@/store/store');
      const { clearAuth } = await import('@/store/slices/authSlice');
      store.dispatch({ type: 'auth/fetchUser/pending' });
      expect(store.getState().auth.isLoading).toBe(true);
      store.dispatch(clearAuth());
      expect(store.getState().auth.isLoading).toBe(false);
   });
});
