import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { checkCredential, isTestEnvironment, nullifierForms, portalNamesAnother, proofToVerify } from './worldIdProof.ts';

// CI runs the fuller list in src/test/worldIdProof.test.ts.
const ACTION = 'verify-borrower';
const orb = { identifier: 'proof_of_human', issuer_schema_id: 1, nullifier: '0xab' };
const selfie = { identifier: 'selfie', issuer_schema_id: 11, nullifier: '0xcd' };

Deno.test('one credential is forwarded unchanged, several become the accepted one', () => {
   const one = { protocol_version: '4.0', action: ACTION, environment: 'production', responses: [orb] };
   assertEquals(proofToVerify(one, orb, 'production'), one);
   const two = { ...one, responses: [selfie, orb] };
   const check = checkCredential(two, ACTION);
   assertEquals(check.ok && proofToVerify(two, check.item, 'production'), one);
});

Deno.test('a weaker credential dressed up as an Orb is not accepted', () => {
   const check = (item: unknown) => checkCredential({ protocol_version: '4.0', action: ACTION, responses: [item] }, ACTION).ok;
   assertEquals(check(orb), true);
   assertEquals(check({ ...selfie, identifier: 'proof_of_human' }), false);
   assertEquals(check({ ...orb, issuer_schema_id: '1' }), false);
});

Deno.test('a World ID 3.0 proof is not accepted', () => {
   assertEquals(checkCredential({ protocol_version: '3.0', action: ACTION, responses: [orb] }, ACTION).ok, false);
});

Deno.test('test environments and nullifier spellings', () => {
   assertEquals(isTestEnvironment('production', 'sandbox'), true);
   assertEquals(isTestEnvironment('production', undefined), false);
   assertEquals(nullifierForms('0xAB').same.includes('0xab'), true);
   assertEquals(nullifierForms('0xab').store, nullifierForms('0x00AB').store);
});

Deno.test("the portal's number wins only when it really is another number", () => {
   assertEquals(portalNamesAnother('0xab', { results: [{ nullifier: '0xcd' }] }), true);
   assertEquals(portalNamesAnother('0xab', { nullifier: '0x00AB', results: [{}] }), false);
});
