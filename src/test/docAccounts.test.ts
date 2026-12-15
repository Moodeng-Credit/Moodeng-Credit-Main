import { describe, expect, it } from 'vitest';

import { buildIncomePicture } from '@/app/admin/scorecard/incomePicture';
import { buildMoneyGoes } from '@/app/admin/scorecard/moneyGoes';
import { withReads } from '@/app/admin/user/evidenceInput';
import { accountsOf, allRowsOf } from '@/lib/docAccounts';

// Two accounts in one send: the team's pages count both. Made-up names and amounts only.
const row = (description: string, amount: number, date = '2026-11-10') => ({ description, amount, date });
const gcash = [
   row('Payment to BingoPlus', -4200),
   row('Payment to GLoan', -1500),
   row('Bills Payment to Meralco', -800),
   row('Transfer to Testa Sample', -500),
   row('Transfer to Testa Sample', -500),
   row('TEST PAYROLL', 9000)
];
const bank = [1, 2, 3, 4, 5].map((n) => row('Off-us ATM withdrawal', -1000 * n));
const send = (second: object) => ({
   created_at: '2026-12-01T00:00:00.000Z',
   doc_type: 'bank_statement',
   decision: null,
   extracted: { currency: 'PHP', transactions: bank, accounts: [{ doc_type: 'gcash_history', currency: 'PHP', transactions: gcash, ...second }] }
});

describe('two accounts in one send', () => {
   it('one account, or a broken list, is the document as it was', () => {
      const one = { doc_type: 'bank_statement', extracted: { transactions: bank } };
      expect(accountsOf(one)).toEqual([one]);
      expect(accountsOf({ doc_type: 'bank_statement', extracted: { accounts: 'x' } })).toHaveLength(1);
      expect(allRowsOf(null)).toEqual([]);
      expect(allRowsOf(send({}).extracted)).toHaveLength(11);
   });
   it('where the money goes: the second account’s betting, lender and bills are in it', () => {
      const g = buildMoneyGoes({ docs: [send({})] });
      expect(g?.outPhp).toBe(22500);
      expect(g?.kinds.map((k) => k.kind)).toEqual(expect.arrayContaining(['betting', 'lender', 'bills', 'cash']));
   });
   it('two currencies are never added together: pesos first', () => {
      const g = buildMoneyGoes({ docs: [{ ...send({}), extracted: { ...send({}).extracted, currency: 'QAR' } }] });
      expect([g?.currency, g?.outPhp]).toEqual(['PHP', 7500]);
      // Too few peso lines: the main account’s own picture.
      const few = { ...send({ transactions: gcash.slice(0, 2) }) };
      expect(buildMoneyGoes({ docs: [{ ...few, extracted: { ...few.extracted, currency: 'QAR' } }] })).toMatchObject({ currency: 'QAR', outPhp: 15000 });
   });
   it('money moved between their own two accounts is not spent twice', () => {
      const moved = (cashIn: object[], text = 'InstaPay transfer to GCash') => ({
         ...send({}),
         extracted: {
            currency: 'PHP',
            transactions: [row('TEST PAYROLL', 18000, '2026-11-15'), row(text, -12015, '2026-11-16'), ...[1, 2, 3, 4].map((n) => row('QR Ph payment to Store', -10 * n))],
            accounts: [{ doc_type: 'gcash_history', currency: 'PHP', transactions: [...cashIn, ...[1, 2, 3].map(() => row('QR Ph payment to Store', -4000))] }]
         }
      });
      const kinds = (d: ReturnType<typeof moved>) => Object.fromEntries((buildMoneyGoes({ docs: [d] })?.kinds ?? []).map((k) => [k.kind, k.php]));
      expect(kinds(moved([row('Cash in from UnionBank', 12000, '2026-11-16')]))).toEqual({ own: 12015, shops: 12100 });
      // Not seen arriving (another day, another amount): still money that went to an account.
      expect(kinds(moved([row('Cash in from UnionBank', 12000, '2026-11-25')]))).toEqual({ account: 12015, shops: 12100 });
      // A person's name is a person, whatever came in that day.
      expect(kinds(moved([row('Received', 12000, '2026-11-16')], 'Transfer to Testa Sample'))).toEqual({ person: 12015, shops: 12100 });
   });
   it('a payroll line in the second account counts as pay seen landing', () => {
      expect(buildIncomePicture({ docs: [send({})], scans: [], intakeReads: null })?.landing).toMatchObject({ php: 9000, paper: 'GCash history', named: true });
      const d = { user: { is_didit: null, is_world_id: false }, income_docs: [{ created_at: '2026-12-01T00:00:00.000Z', doc_type: 'bank_statement', metrics: null }] };
      expect(withReads(d, [send({})]).income_docs[0]).toMatchObject({ pay_line: true });
   });
});
