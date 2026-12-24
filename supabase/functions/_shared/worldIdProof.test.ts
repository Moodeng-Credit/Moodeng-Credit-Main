import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { checkCredential, isTestEnvironment, nullifierForms, proofToVerify } from './worldIdProof.ts';

// CI runs the fuller list in src/test/worldIdProof.test.ts.
const orb = { identifier: 'proof_of_human', issuer_schema_id: 1, nullifier: '0xab' };
const selfie = { identifier: 'selfie', issuer_schema_id: 11, nullifier: '0xcd' };

Deno.test('one credential is forwarded unchanged, several become the accepted one', () => {
   const one = { protocol_version: '4.0', environment: 'production', responses: [orb] };
   assertEquals(proofToVerify(one, orb, 'production'), one);
   const two = { ...one, responses: [selfie, orb] };
   const check = checkCredential(two);
   assertEquals(proofToVerify(two, check.ok ? check.item : undefined, 'production'), one);
});

Deno.test('a weaker credential dressed up as an Orb is not accepted', () => {
   assertEquals(checkCredential({ protocol_version: '3.0', responses: [{ ...selfie, issuer_schema_id: 1 }] }).ok, false);
   assertEquals(checkCredential({ protocol_version: '4.0', responses: [{ ...orb, issuer_schema_id: '11' }] }).ok, false);
});

Deno.test('test environments and nullifier spellings', () => {
   assertEquals(isTestEnvironment('production', 'sandbox'), true);
   assertEquals(isTestEnvironment('production', undefined), false);
   assertEquals(nullifierForms('0xAB').same.includes('0xab'), true);
});
