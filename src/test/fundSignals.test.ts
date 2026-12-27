import { describe, expect, it } from 'vitest';

import { fundSignals, payBandLine } from '@/components/funding/fundSignals';

import type { BorrowerAiReview } from '@/lib/borrowerTier/api';
import type { FundingLink, RiskCheck, RiskVerdict } from '@/lib/loanNotes/api';

// One line per issue in the Fund window. Made-up people and amounts only.
const check = (key: string, status: RiskCheck['status'], ...lines: string[]): RiskCheck => ({ key, title: key, status, lines });
const risk = (checks: RiskCheck[], worries: string[] = [], verdict: RiskVerdict['verdict'] = 'careful'): RiskVerdict => ({
   stage: 'pre_fund',
   verdict,
   rule_verdict: verdict,
   checks,
   ai: { verdict, summary: 'A summary.', worries },
   at: '2026-12-01T00:00:00Z'
});
const review = (flags: string[], verdict: BorrowerAiReview['verdict'] = 'careful') =>
   ({ tier_suggested: null, repay_chance: 70, verdict, summary: 'S', reasons: [], flags, at: '2026-12-01T00:00:00Z' }) as BorrowerAiReview;
const link: FundingLink = {
   user_id: 'u2',
   username: 'other.one',
   name: null,
   status: 'rejected',
   via: ['same WhatsApp number'],
   loans: 1,
   owed: 5
};

describe('fundSignals', () => {
   it('says one issue once, however many reads found it', () => {
      const { signals } = fundSignals(
         risk(
            [
               check('income', 'watch', '3 sends: latest payslip needs_review score 50', 'doesn’t fit: salary not landed'),
               check('ai_review', 'watch', 'careful', 'Salary not seen landing')
            ],
            ['Salary is not seen landing: the bank history shows only small transfers.', 'Referral network has 9 unpaid loans']
         ),
         review(['Income is not seen landing', 'Referral network has 9 unpaid and 2 late loans'])
      );
      expect(signals.map((s) => s.topic)).toEqual(['pay', 'network']);
      expect(signals[0].title).toBe('Pay not seen coming in');
      // The title is not repeated in the line, and the other wordings are kept.
      expect(signals[0].lines).toEqual(['The bank history shows only small transfers.']);
      expect(signals[0].more).toHaveLength(2);
   });

   it('shows every line of a red check in full, before anything yellow', () => {
      const lines = ['cash-out goes to the same place as another borrower', 'risk score 100 (Critical)'];
      const { signals } = fundSignals(
         risk(
            [check('call', 'watch', 'missed 2 calls'), check('mule', 'stop', ...lines), check('account', 'stop', 'on the KYC blacklist')],
            [],
            'stop'
         ),
         null
      );
      expect(signals.map((s) => s.tone)).toEqual(['bad', 'bad', 'warn']);
      expect(signals.flatMap((s) => s.lines)).toEqual([
         'On the KYC blacklist',
         'Cash-out goes to the same place as another borrower',
         'Risk score 100 (Critical)',
         'Missed 2 calls'
      ]);
   });

   it('never lets a red or yellow check go silent', () => {
      const keys = [
         'account',
         'identity',
         'shared',
         'linked_bad',
         'linked_new',
         'mule',
         'device',
         'income',
         'prescreen',
         'call',
         'loans',
         'ai_review'
      ];
      for (const key of keys)
         for (const status of ['watch', 'stop'] as const)
            for (const lines of [[], ['something new we never saw']]) {
               const { signals } = fundSignals(risk([check(key, status, ...lines)], [], status === 'stop' ? 'stop' : 'careful'), null);
               expect(signals.length, `${key} ${status}`).toBeGreaterThan(0);
               if (status === 'stop' && key !== 'ai_review') expect(signals[0].tone, key).toBe('bad');
            }
   });

   it('keeps a fake paper red and an AI stamp yellow', () => {
      const { signals } = fundSignals(
         risk(
            [
               check(
                  'income',
                  'stop',
                  'fake / someone else’s signs: same file other account',
                  'AI stamp on a photo, not proof of a fake: a photo enhancer'
               )
            ],
            ['Payslip has an AI label'],
            'stop'
         ),
         null
      );
      expect(signals.map((s) => [s.topic, s.tone])).toEqual([
         ['fake', 'bad'],
         ['ai_photo', 'warn']
      ]);
      expect(signals[1].lines[0]).toContain('Not proof of a fake');
   });

   it('names the accounts once when the window already shows them, and keeps the ones it does not', () => {
      const { signals } = fundSignals(
         risk(
            [
               check('identity', 'stop', 'same document as @other.one (rejected)', 'same document as @third.one (approved)'),
               check('shared', 'stop', '@other.one (rejected, 1 loan) — same WhatsApp number')
            ],
            ['Shares a WhatsApp with a rejected account'],
            'stop'
         ),
         null,
         [link]
      );
      expect(signals).toHaveLength(1);
      expect(signals[0].lines).toEqual(['Same document as @third.one (approved)']);
   });

   it('believes our own look at the pay over an older AI line, but not when it came from themselves', () => {
      const landed = 'pay seen landing: the payslip’s ₱9,000, landed on 1 Dec in A Bank. ';
      const read = (sender: string) =>
         fundSignals(
            risk(
               [check('income', 'watch', landed + sender, 'proof link 2026-12-01: serious')],
               ['Salary not seen landing in any statement']
            ),
            null
         );
      const good = read('Who sent it is not checked.');
      expect(good.payLanded).toBe('₱9,000, landed on 1 Dec in A Bank. Who sent it is not checked.');
      expect(good.signals.map((s) => s.topic)).toEqual(['papers']);
      const self = read('It came in under their own name.');
      expect(self.payLanded).toBeNull();
      expect(self.signals[0].topic).toBe('pay');
   });

   it('reads a statement: only what is wrong in it, and no betting where none was found', () => {
      const topics = (line: string) => fundSignals(risk([check('income', 'watch', line)]), null).signals.map((s) => [s.topic, s.title]);
      expect(topics('GCash statement (Dec 6): ₱900 in over 30 days · betting ₱1,390 on 2 days · other lenders ₱0')).toEqual([
         ['betting', 'Betting']
      ]);
      expect(
         topics('GCash statement (Dec 6): ₱900 in over 30 days · 2 of 4 photos couldn’t be checked for gambling · other lenders ₱50')
      ).toEqual([
         ['betting', 'Betting not fully checked'],
         ['lenders', 'Other lenders']
      ]);
      // A name found on a photo is shown, never dropped or called "not fully checked", also when other proof was given.
      for (const [line, words] of [
         [
            'GCash statement (Dec 6): ₱900 in over 30 days · betting ₱0 · 🎰 may be betting, please look: Made Up Site · other lenders ₱0',
            'may be betting, please look: Made Up Site'
         ],
         [
            'GCash statement (Dec 6): no statement, other proof given · 🎰 may be betting, please look: Made Up Site',
            'may be betting, please look: Made Up Site'
         ],
         [
            'GCash statement (Dec 6): ₱900 in over 30 days · betting found: Made Up Site (amount not read) · other lenders ₱0',
            'betting found: Made Up Site (amount not read)'
         ]
      ]) {
         const bet = fundSignals(risk([check('income', 'watch', line)]), null).signals.find((s) => s.topic === 'betting');
         expect(bet?.title).toBe('Betting');
         expect([...(bet?.lines ?? []), ...(bet?.more ?? [])].join(' ')).toContain(words);
      }
      expect(topics('GCash statement (Dec 6): ₱900 in over 12 days · betting ₱0 · other lenders ₱0 · partial')).toEqual([
         ['history', 'History not complete']
      ]);
   });

   it('shows the call notes in the team’s own words and joins no two different worries', () => {
      const { signals } = fundSignals(
         risk(
            [check('call', 'watch', 'call sheet red flags: • Pays late sometimes.\n• Lost her ATM')],
            ['Uses her sister’s phone', 'Electric bill not sent']
         ),
         null
      );
      expect(signals[0]).toMatchObject({ topic: 'call', lines: ['Pays late sometimes.'], more: ['Lost her ATM'] });
      expect(signals.slice(1).map((s) => s.lines[0])).toEqual(['Uses her sister’s phone', 'Electric bill not sent']);
   });

   it('is empty when nothing was found', () => {
      expect(
         fundSignals(risk([check('account', 'ok'), check('income', 'ok', '1 send: latest payslip')], [], 'go'), review([], 'lend')).signals
      ).toEqual([]);
      expect(fundSignals(null, null).signals).toEqual([]);
   });
});

describe('payBandLine', () => {
   it('a band they tapped is their answer, in pesos like the card they saw', () => {
      expect(payBandLine('400_700')).toBe('Sign-up answer: ₱23k–41k a month');
      expect(payBandLine('under_200')).toBe('Sign-up answer: under ₱12k a month');
   });
   it('a band we placed them in is never called their answer, and never dollars', () => {
      expect(payBandLine('10_14k')).toBe('Pay band we placed them in: ₱10k–14k a month');
      for (const code of ['under_10k', '10_14k', '14_20k', '20_25k', '25k_plus']) expect(payBandLine(code)).not.toMatch(/answer|\$/);
   });
   it('nothing saved, or no band: no line', () => {
      for (const none of [undefined, '', 'x']) expect(payBandLine(none)).toBeNull();
   });
});
