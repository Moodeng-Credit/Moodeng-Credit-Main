import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { checkCredential, isTestEnvironment, nullifierForms, proofToVerify } from '../../supabase/functions/_shared/worldIdProof';

const orb = { identifier: 'proof_of_human', issuer_schema_id: 1, nullifier: `0x${'ab'.repeat(32)}`, proof: ['0x1'] };
const selfie = { identifier: 'selfie', issuer_schema_id: 11, nullifier: `0x${'cd'.repeat(32)}`, proof: ['0x2'] };
const result = (responses: unknown[], extra: Record<string, unknown> = {}): Record<string, unknown> => ({
   protocol_version: '4.0',
   nonce: '0x5',
   action: 'verify-borrower',
   environment: 'production',
   responses,
   ...extra
});
const accepted = (proof: Record<string, unknown>) => {
   const check = checkCredential(proof);
   return check.ok ? check.credential : null;
};

describe('World ID: what the server believes', () => {
   it('forwards a real one-credential result unchanged', () => {
      const proof = result([orb]);
      const check = checkCredential(proof);
      expect(check).toMatchObject({ ok: true, credential: 'orb', nullifier: orb.nullifier });
      expect(proofToVerify(proof, check.ok ? check.item : undefined, 'production')).toEqual(proof);
   });

   it('asks the portal only about the credential it accepts', () => {
      for (const proof of [result([orb, selfie]), result([selfie, orb])]) {
         const check = checkCredential(proof);
         expect(proofToVerify(proof, check.ok ? check.item : undefined, 'production').responses).toEqual([orb]);
      }
   });

   it('always asks about production when that is where we run', () => {
      const { environment: _left, ...without } = result([orb]);
      expect(proofToVerify(without, orb, 'production').environment).toBe('production');
      expect(proofToVerify(without, orb, 'staging')).toEqual(without);
   });

   it('reads the credential from the field the portal checks', () => {
      expect(accepted(result([{ ...orb, identifier: 'passport', issuer_schema_id: 9303 }]))).toBe('passport');
      expect(accepted(result([selfie]))).toBeNull();
      // The name says Orb, the number says selfie.
      expect(accepted(result([{ ...selfie, identifier: 'proof_of_human' }]))).toBeNull();
      // World ID 3.0 has no number: one found there was added by the sender.
      expect(accepted(result([{ ...selfie, issuer_schema_id: 1 }], { protocol_version: '3.0' }))).toBeNull();
      expect(accepted(result([{ identifier: 'orb', nullifier: '0x1' }], { protocol_version: '3.0' }))).toBe('orb');
      expect(accepted(result([{ identifier: 'constructor', nullifier: '0x1' }]))).toBeNull();
   });

   it.each(['11', '1', '0x1', true, [1]])('a credential number sent as %j is not read, and the name is no way round it', (issuer_schema_id) => {
      expect(accepted(result([{ ...orb, issuer_schema_id }]))).toBeNull();
   });

   it('leaves a result without credentials to the portal, as before', () => {
      expect(accepted(result([]))).toBe('unknown');
      expect(accepted({ nullifier_hash: '0x1' })).toBe('unknown');
   });

   it('refuses a test environment only when it says so', () => {
      for (const value of ['staging', 'sandbox', ' Sandbox ']) expect(isTestEnvironment('production', value)).toBe(true);
      for (const value of [undefined, null, 'production', 'x', 1]) expect(isTestEnvironment('production', value)).toBe(false);
      for (const value of ['staging', 'sandbox', 'production']) expect(isTestEnvironment('staging', value)).toBe(false);
   });

   it('one number is one person, however it is written', () => {
      const full = `0x${'0'.repeat(60)}00ab`;
      expect(nullifierForms(orb.nullifier)).toEqual({ store: orb.nullifier, same: [orb.nullifier] });
      expect(nullifierForms(full).store).toBe(full);
      expect(nullifierForms('0xab').store).toBe('0xab');
      for (const odd of ['0xAB', '0x00ab', '171', ` ${full}`]) {
         expect(nullifierForms(odd).store).toBe(full);
         expect(nullifierForms(odd).same).toEqual([odd, '0xab', full]);
      }
      for (const text of ['nil_1', '-5']) expect(nullifierForms(text)).toEqual({ store: text, same: [text] });
   });
});

describe('verify-worldid', () => {
   const code = readFileSync('supabase/functions/verify-worldid/index.ts', 'utf8');

   it('uses those rules', () => {
      expect(code).toContain('JSON.stringify(proofToVerify(proof, credentialCheck.item, expectedEnvironment))');
      expect(code).toContain('isTestEnvironment(expectedEnvironment, proof.environment)');
      expect(code).toContain('isTestEnvironment(expectedEnvironment, verifyRes.environment)');
      expect(code).toContain(".in('nullifier_hash', nullifier.same)");
      expect(code).toContain('nullifier_hash: nullifier.store');
   });

   it('keeps database errors out of the answer', () => {
      const answers = code.match(/errorResponse\([^\n]*/g) ?? [];
      expect(answers.length).toBeGreaterThan(10);
      expect(answers.filter((line) => /existingUserError|updateError/.test(line))).toEqual([]);
   });
});
