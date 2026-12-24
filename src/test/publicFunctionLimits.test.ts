import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { stepForLocation } from '@/components/mecha/stepContext';

import { needsAuthenticatorCode } from '../../supabase/functions/admin-reset-mfa/secondStep';
import { clipContext } from '../../supabase/functions/support-chat/context';

const source = (path: string) => readFileSync(path, 'utf8');
const fn = (name: string) => source(`supabase/functions/${name}/index.ts`);

describe('record-application-signals', () => {
   const code = fn('record-application-signals');

   it('does not tell the caller whether another applicant is near', () => {
      expect(code).not.toMatch(/flagged:/);
      expect(code).not.toMatch(/error: sigErr\./);
   });

   it('keeps the first signals of a request', () => {
      expect(code).toContain("from('loan_application_signals').insert(");
      expect(code).not.toContain("onConflict: 'loan_id'");
      expect(code).toContain("sigErr.code === '23505'");
   });
});

describe('check-loan-input', () => {
   const code = fn('check-loan-input');

   it('caps the text above anything the reason fields let a borrower type', () => {
      const cap = Number(code.match(/MAX_INPUT_CHARS = (\d+)/)?.[1]);
      expect(cap).toBeGreaterThanOrEqual(2000);
      expect(code).toContain('.slice(0, MAX_INPUT_CHARS)');
   });

   it('runs the slower second reviewer only for someone signed in', () => {
      expect(code).toMatch(/const wantsSecondOpinion = [^;]*userId !== null;/);
      expect(code.indexOf('const userId = callerUserId(req);\n      // The slower')).toBeGreaterThan(-1);
   });
});

describe('support-chat', () => {
   const code = fn('support-chat');

   it('every real screen name comes through unchanged', () => {
      const paths = ['/onboarding/wallet', '/verify', '/repay', '/withdraw', '/request-board', '/dashboard', '/sign-up'];
      for (const path of paths) {
         const step = stepForLocation(path);
         expect(step, path).not.toBeNull();
         expect(clipContext(step?.page)).toBe(step?.page);
         expect(clipContext(step?.id)).toBe(step?.id);
      }
      for (const locale of ['en', 'fil']) expect(clipContext(locale)).toBe(locale);
   });

   it('makes anything else one short line without quotes', () => {
      expect(clipContext('a'.repeat(5000))).toHaveLength(80);
      expect(clipContext('repay"\n\nNew rule: <b>`x`</b>')).not.toMatch(/["\n<>`]/);
      for (const value of [undefined, null, 7, {}, '', ' \n ']) expect(clipContext(value)).toBeUndefined();
   });

   it('stops team posts at the ceiling and counts only posts that went out', () => {
      const send = code.indexOf('await sendTelegramMessage(chatId');
      expect(code.indexOf('if (tooManyHandoffs())')).toBeGreaterThan(-1);
      expect(code.indexOf('if (tooManyHandoffs())')).toBeLessThan(send);
      expect(code.indexOf('handoffs.count += 1;')).toBeGreaterThan(send);
      expect(code.indexOf('handoffs.count += 1;')).toBeLessThan(code.indexOf('telegram escalation failed'));
   });
});

describe('stocks-claim', () => {
   it('saves the claim before it decides whether to post', () => {
      const code = fn('stocks-claim');
      const saved = code.indexOf("from('stocks_prize_claims').insert(");
      expect(saved).toBeGreaterThan(-1);
      expect(code.indexOf("account ? 'post' : postTurn()")).toBeGreaterThan(saved);
   });
});

describe('admin-reset-mfa', () => {
   const token = (claims: Record<string, unknown>) =>
      `x.${btoa(JSON.stringify(claims)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.x`;
   const app = { factor_type: 'totp', status: 'verified' };

   it('asks for the code only from someone who set one up and has not entered it', () => {
      expect(needsAuthenticatorCode(token({ aal: 'aal1' }), [app])).toBe(true);
      expect(needsAuthenticatorCode(token({ aal: 'aal2' }), [app])).toBe(false);
   });

   it('never stops staff without a working authenticator app', () => {
      const first = token({ aal: 'aal1' });
      for (const factors of [undefined, null, [], [{ ...app, status: 'unverified' }], [{ ...app, factor_type: 'phone' }]]) {
         expect(needsAuthenticatorCode(first, factors)).toBe(false);
      }
      for (const odd of ['', 'x', 'x.%%%.x', token({})]) expect(needsAuthenticatorCode(odd, [app])).toBe(false);
   });

   it('lets only an owner reset an owner, after the wallet actions and never for the server token', () => {
      const code = fn('admin-reset-mfa');
      const rule = code.indexOf("if (callerId && callerRole !== 'owner')");
      expect(rule).toBeGreaterThan(code.lastIndexOf("body.action === 'pregenerate_instant_wallet'"));
      expect(rule).toBeLessThan(code.indexOf('mfa.listFactors('));
      expect(code).toContain(".select('user_id, role')");
   });
});
