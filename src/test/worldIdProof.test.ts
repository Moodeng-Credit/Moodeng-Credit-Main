import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { checkCredential, isTestEnvironment, nullifierForms, portalNamesAnother, proofToVerify } from '../../supabase/functions/_shared/worldIdProof';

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
const ACTION = 'verify-borrower';
const accepted = (proof: Record<string, unknown>) => {
   const check = checkCredential(proof, ACTION);
   return check.ok ? check.credential : check.reason;
};
const forwarded = (proof: Record<string, unknown>) => {
   const check = checkCredential(proof, ACTION);
   if (!check.ok) throw new Error(check.reason);
   return proofToVerify(proof, check.item, 'production');
};

describe('World ID: what the server believes', () => {
   it('forwards a real one-credential result unchanged', () => {
      const proof = result([orb]);
      expect(checkCredential(proof, ACTION)).toMatchObject({ ok: true, credential: 'orb', nullifier: orb.nullifier });
      expect(forwarded(proof)).toEqual(proof);
   });

   it('asks the portal only about the credential it accepts', () => {
      for (const proof of [result([orb, selfie]), result([selfie, orb])]) {
         expect(forwarded(proof).responses).toEqual([orb]);
      }
   });

   it('always asks about production when that is where we run', () => {
      const { environment: _left, ...without } = result([orb]);
      expect(proofToVerify(without, orb, 'production').environment).toBe('production');
      expect(proofToVerify(without, orb, 'staging')).toEqual(without);
   });

   it('reads the credential from the field the portal checks', () => {
      expect(accepted(result([{ ...orb, identifier: 'passport', issuer_schema_id: 9303 }]))).toBe('passport');
      expect(accepted(result([selfie]))).toBe('credential');
      // The name says Orb, the number says selfie.
      expect(accepted(result([{ ...selfie, identifier: 'proof_of_human' }]))).toBe('credential');
   });

   it.each(['11', '1', '0x1', true, [1], undefined])('a credential number sent as %j is not read, and the name is no way round it', (issuer_schema_id) => {
      expect(accepted(result([{ ...orb, issuer_schema_id }]))).toBe('credential');
   });

   it('takes only a World ID 4.0 proof: the same person has another nullifier in 3.0', () => {
      for (const protocol_version of ['3.0', '3', '4', 4, undefined]) {
         expect(accepted(result([orb], { protocol_version }))).toBe('proof');
         expect(accepted(result([{ identifier: 'orb', nullifier: '0x1' }], { protocol_version }))).toBe('proof');
      }
      expect(accepted(result([]))).toBe('proof');
      expect(accepted({ nullifier_hash: '0x1' })).toBe('proof');
   });

   it('takes only a proof for our action, never a session proof with a nullifier added', () => {
      for (const action of [undefined, null, '', 'other']) expect(accepted(result([orb], { action }))).toBe('proof');
      expect(accepted(result([{ ...orb, session_nullifier: ['0x1', '0x2'] }]))).toBe('proof');
   });

   it.each(['ab', '12', '171', ' 0xab', '0x', '0xzz', `0x${'a'.repeat(65)}`, 'nil_1', '-5', '', undefined, 12])(
      'refuses the nullifier %j before the portal is asked',
      (nullifier) => {
         expect(accepted(result([{ ...orb, nullifier }]))).toBe('proof');
      }
   );

   it("believes the portal when it names another number, and only then", () => {
      const other = `0x${'cd'.repeat(32)}`;
      expect(portalNamesAnother('0xab', { nullifier: other })).toBe(true);
      expect(portalNamesAnother('0xab', { results: [{ nullifier: other }] })).toBe(true);
      const same = [{}, { nullifier: '0x00AB' }, { nullifier: 'nil_1' }, { nullifier: null, results: null }, { results: [null, {}, { nullifier: '0xab' }] }];
      for (const answer of same) expect(portalNamesAnother('0xab', answer)).toBe(false);
   });

   it('refuses a test environment only when it says so', () => {
      for (const value of ['staging', 'sandbox', ' Sandbox ']) expect(isTestEnvironment('production', value)).toBe(true);
      for (const value of [undefined, null, 'production', 'x', 1]) expect(isTestEnvironment('production', value)).toBe(false);
      for (const value of ['staging', 'sandbox', 'production']) expect(isTestEnvironment('staging', value)).toBe(false);
   });

   it('one number is one person, however it is written', () => {
      const full = `0x${'0'.repeat(60)}00ab`;
      expect(nullifierForms(orb.nullifier)).toEqual({ store: orb.nullifier, same: [orb.nullifier] });
      // Always saved the same way, so the UNIQUE column settles two requests at the same moment.
      for (const spelling of ['0xab', '0xAB', '0x00ab', full]) {
         expect(nullifierForms(spelling).store).toBe(full);
         expect(nullifierForms(spelling).same).toEqual(expect.arrayContaining([spelling, '0xab', full]));
      }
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
      expect(code).toContain('checkCredential(proof, action)');
      expect(code.indexOf('checkCredential(proof, action)')).toBeLessThan(code.indexOf('/api/v4/verify/'));
      expect(code).toContain('portalNamesAnother(credentialCheck.nullifier, verifyRes)');
   });

   it('keeps database errors out of the answer', () => {
      const answers = code.match(/errorResponse\([^\n]*/g) ?? [];
      expect(answers.length).toBeGreaterThan(10);
      expect(answers.filter((line) => /existingUserError|updateError/.test(line))).toEqual([]);
   });
});
