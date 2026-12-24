import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { isFreshCodeSignIn } from './freshSignIn.ts';

const NOW = 1_800_000_000;
const MINUTE = 60;

const base64url = (value: unknown) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const tokenWith = (claims: Record<string, unknown>) => `${base64url({ alg: 'none' })}.${base64url(claims)}.made-up`;
const fresh = (amr: unknown) => isFreshCodeSignIn(tokenWith({ sub: 'made-up', amr }), NOW);

Deno.test('a code or link used just now may set a password', () => {
   for (const method of ['otp', 'recovery', 'magiclink']) {
      assertEquals(fresh([{ method, timestamp: NOW - MINUTE }]), true, method);
   }
   assertEquals(fresh([{ method: 'password', timestamp: NOW - 900 * MINUTE }, { method: 'otp', timestamp: NOW - 59 * MINUTE }]), true);
});

Deno.test('an old code may not', () => {
   assertEquals(fresh([{ method: 'otp', timestamp: NOW - 61 * MINUTE }]), false);
   assertEquals(fresh([{ method: 'otp', timestamp: NOW - 61 * MINUTE }, { method: 'password', timestamp: NOW }]), false);
});

Deno.test('any other sign-in may not, however new', () => {
   for (const method of ['password', 'oauth', 'anonymous', 'totp', 'email/signup']) {
      assertEquals(fresh([{ method, timestamp: NOW }]), false, method);
   }
});

Deno.test('missing or broken claims count as not fresh', () => {
   assertEquals(isFreshCodeSignIn(tokenWith({ sub: 'made-up' }), NOW), false);
   assertEquals(fresh('otp'), false);
   assertEquals(fresh(['otp', null]), false);
   assertEquals(fresh([{ method: 'otp' }]), false);
   assertEquals(fresh([{ method: 'otp', timestamp: String(NOW) }]), false);
   for (const token of ['', 'abc', 'a.b.c', 'a.%%%.c']) assertEquals(isFreshCodeSignIn(token, NOW), false, token);
});

Deno.test('claims with characters outside plain base64 are still read', () => {
   assertEquals(isFreshCodeSignIn(tokenWith({ name: '???>>>~~~', amr: [{ method: 'otp', timestamp: NOW }] }), NOW), true);
});
