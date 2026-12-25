import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { needsAuthenticatorCode } from './secondStep.ts';

const token = (aal: string) => `x.${btoa(JSON.stringify({ aal })).replace(/=+$/, '')}.x`;
const app = { factor_type: 'totp', status: 'verified' };

Deno.test('only a session that skipped its own authenticator app is stopped', () => {
   assertEquals(needsAuthenticatorCode(token('aal1'), [app]), true);
   assertEquals(needsAuthenticatorCode(token('aal2'), [app]), false);
   assertEquals(needsAuthenticatorCode(token('aal1'), []), false);
   assertEquals(needsAuthenticatorCode(token('aal1'), [{ ...app, status: 'unverified' }]), false);
   assertEquals(needsAuthenticatorCode('garbage', [app]), true);
   assertEquals(needsAuthenticatorCode('garbage', []), false);
});
