import { describe, expect, it } from 'vitest';

import { codePage, codeTargetOf, stashCodeTarget } from '@/lib/authPaths';
import { isObfuscatedExistingSignupUser } from '@/store/slices/authSlice';

describe('signup existing auth detection', () => {
   it('detects Supabase obfuscated signup responses for already-confirmed users', () => {
      expect(isObfuscatedExistingSignupUser({ identities: [] })).toBe(true);
   });

   it('keeps normal signup responses eligible for email confirmation', () => {
      expect(
         isObfuscatedExistingSignupUser({
            identities: [{ id: 'identity-id' }]
         } as Parameters<typeof isObfuscatedExistingSignupUser>[0])
      ).toBe(false);
      expect(isObfuscatedExistingSignupUser(null)).toBe(false);
   });

   it('sends new signup users to the code-based confirmation screen', () => {
      expect(codePage({ email: ' new.user@example.com ' })).toEqual({ to: '/auth/verify-code', state: { email: 'new.user@example.com' } });
      expect(codePage({ phone: '+639170000000' })).toEqual({ to: '/auth/verify-code', state: { phone: '+639170000000' } });
      expect(codePage({ email: '' })).toEqual({ to: '/auth/verify-code', state: null });
   });
});

describe('old links to the code screen, with the email or number in the address', () => {
   const open = (address: string, state: unknown = null) => {
      window.history.replaceState(state, '', address);
      stashCodeTarget();
      return `${window.location.pathname}${window.location.search}${window.location.hash}`;
   };
   const held = () => codeTargetOf((window.history.state as { usr?: unknown } | null)?.usr, new URLSearchParams(window.location.search));

   it('are read once, then the address is plain; a reload still knows', () => {
      expect(open('/auth/verify-code?email=ana%40example.com')).toBe('/auth/verify-code');
      expect(held()).toEqual({ email: 'ana@example.com', phone: '' });
      stashCodeTarget();
      expect(held()).toEqual({ email: 'ana@example.com', phone: '' });
      expect(open('/auth/verify-code/?phone=%2B639170000000&utm_source=x#a', { idx: 3 })).toBe('/auth/verify-code?utm_source=x#a');
      expect(held()).toEqual({ email: '', phone: '+639170000000' });
      expect(window.history.state).toMatchObject({ idx: 3 });
   });

   it('nothing is touched on another page or without them', () => {
      expect(open('/sign-up?email=ana%40example.com')).toBe('/sign-up?email=ana%40example.com');
      expect(open('/auth/verify-code?utm_source=x', { usr: { phone: '+639170000000' } })).toBe('/auth/verify-code?utm_source=x');
      expect(held().phone).toBe('+639170000000');
      expect(codeTargetOf('odd', new URLSearchParams('phone=1'))).toEqual({ email: '', phone: '1' });
   });
});
