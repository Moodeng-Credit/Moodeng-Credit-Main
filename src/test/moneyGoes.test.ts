// Where the money goes: outgoing lines sorted by who or what received them. Everyone and every number here is made up.
import { describe, expect, it } from 'vitest';

import { buildMoneyGoes, type GoesDoc, onceAcrossPhotos, sortLine } from '@/app/admin/scorecard/moneyGoes';

const doc = (lines: Array<[string, number, string?]>, over: Partial<GoesDoc> = {}): GoesDoc => ({
   created_at: '2026-12-01T00:00:00.000Z',
   doc_type: 'gcash_history',
   decision: null,
   extracted: {
      currency: 'PHP',
      transactions: lines.map(([description, amount, date]) => ({ description, amount, date: date ?? '2026-11-10' }))
   },
   ...over
});

describe('photos of one history that overlap', () => {
   const row = (page: number | null, description: string, amount = -500, date = '2026-11-25') => ({ page, description, amount, date });
   it('the same line on the next photo is one payment, however the reader wrote it', () => {
      const rows = [
         row(1, 'Testa Sample — Transfer'),
         row(1, 'Corner Store', -75),
         row(2, 'Testa Sample Transfer'),
         row(2, 'Corner Store', -90)
      ];
      expect(onceAcrossPhotos(rows).map((r) => [r.page, r.amount])).toEqual([
         [1, -500],
         [1, -75],
         [2, -90]
      ]);
   });
   it('only in a send of photos: the pages of a PDF do not overlap', () => {
      const transactions = [1, 2, 3, 4].flatMap((p) => [row(p, 'Testa Sample'), row(p, `Store ${p}`, -100)]);
      const send = (files: unknown) => buildMoneyGoes({ docs: [doc([], { files, extracted: { currency: 'PHP', transactions } })] })?.outPhp;
      expect(send([{ path: 'a.png' }, { path: 'b.jpg' }, { path: 'c.png' }, { path: 'd.png' }])).toBe(900);
      expect(send([{ path: 'a.pdf' }])).toBe(2400);
      expect(send(undefined)).toBe(2400);
   });
   it('twice on one photo is two payments, and lines without a page are left alone', () => {
      expect(onceAcrossPhotos([row(1, 'Testa'), row(1, 'Testa'), row(2, 'Testa'), row(2, 'Testa')])).toHaveLength(2);
      expect(onceAcrossPhotos([row(null, 'Testa'), row(null, 'Testa')])).toHaveLength(2);
   });
});

describe('sortLine', () => {
   it('a wallet-to-wallet transfer is a person, known by the receiving number, shown masked', () => {
      expect(sortLine('Transfer from 09171112222 to 09183334444')).toEqual({
         kind: 'person',
         key: 'person:9183334444',
         label: '0918 ••• 4444'
      });
   });

   it('one person spelled three ways is one recipient', () => {
      const keys = ['Transfer to Testa Maria Sample', 'TESTA SAMPLE Transfer', 'To: Testa M. Sample', 'Transfer - testa sample'].map(
         (t) => sortLine(t).key
      );
      expect(new Set(keys)).toEqual(new Set(['person:testa sample']));
   });

   it('a bank named after "sent to" is an account, not a person', () => {
      expect(sortLine('Sent GCash to MariBank')).toMatchObject({ kind: 'account', label: 'Maribank account' });
      expect(sortLine('Sent GCash to GoTyme Bank 12345')).toMatchObject({ kind: 'account' });
      expect(sortLine('Transfer to Maya Uno Sample')).toMatchObject({ kind: 'person', label: 'Maya Uno Sample' });
      expect(sortLine('Sent GCash to Philippine National Bank')).toMatchObject({ kind: 'account' });
   });

   it('their own name, savings, cash, bills, shops and unnamed transfers each have their kind', () => {
      const own = new Set(['testa', 'sample']);
      expect(sortLine('Transfer to Testa Sample', own).kind).toBe('own');
      expect(sortLine('Transfer to GoalSave').kind).toBe('own');
      expect(sortLine('Off-us ATM withdrawal').kind).toBe('cash');
      // BDO: a card used in a shop is "POS W/D", cash from a machine is "W/D FR SAV".
      expect(sortLine('POS W/D SV SAMPLE STORE POS').kind).toBe('shops');
      expect(sortLine('W/D FR SAV SAMPLE CITY ML').kind).toBe('cash');
      expect(sortLine('Bills Payment to Meralco').kind).toBe('bills');
      expect(sortLine('Payment to Corner Store Trading').kind).toBe('shops');
      expect(sortLine('Card payment at Grab, Makati').kind).toBe('shops');
      expect(sortLine('DM Inter-bank fund transfer').kind).toBe('transfer');
      expect(sortLine('Service fee').kind).toBe('other');
   });

   it('lenders and betting are named by the lists, never left as a person', () => {
      expect(sortLine('Payment to GLoan').kind).toBe('lender');
      expect(sortLine('Payment to BingoPlus').kind).toBe('betting');
   });
});

describe('buildMoneyGoes', () => {
   const lines: Array<[string, number, string?]> = [
      ['Transfer to Testa Maria Sample', -3000, '2026-11-01'],
      ['TESTA SAMPLE Transfer', -3500, '2026-11-15'],
      ['Sent GCash to MariBank', -2000, '2026-11-05'],
      ['Sent GCash to MariBank', -2000, '2026-11-20'],
      ['Transfer from 09171112222 to 09183334444', -300, '2026-11-08'],
      ['Off-us ATM withdrawal', -4000, '2026-11-16'],
      ['Bills Payment to Meralco', -1200, '2026-11-18'],
      ['Payment to Corner Store Trading', -1000, '2026-11-30'],
      ['Payroll credit', 20000, '2026-11-15']
   ];

   it('adds up the money out by kind and lists the biggest named recipients', () => {
      const g = buildMoneyGoes({ docs: [doc(lines)] });
      expect(g).toMatchObject({ paper: 'GCash history', days: 30, lines: 8, outPhp: 17000, currency: 'PHP' });
      expect(g?.kinds.map((k) => [k.kind, k.php])).toEqual([
         ['person', 6800],
         ['account', 4000],
         ['bills', 1200],
         ['shops', 1000],
         ['cash', 4000]
      ]);
      expect(g?.recipients.map((r) => [r.label, r.php, r.times, r.ask])).toEqual([
         ['Testa Maria Sample', 6500, 2, true],
         ['Maribank account', 4000, 2, true],
         ['0918 ••• 4444', 300, 1, false]
      ]);
      expect(g?.asks).toBe(2);
   });

   it('their own account is never asked about', () => {
      const g = buildMoneyGoes({ docs: [doc(lines)], ownName: 'Testa Sample' });
      expect(g?.recipients.map((r) => r.label)).toEqual(['Maribank account', '0918 ••• 4444']);
      expect(g?.kinds.find((k) => k.kind === 'own')?.php).toBe(6500);
   });

   it('uses one paper only: the newest history with enough lines; declined, unreadable and other papers are skipped', () => {
      const old = doc(lines, { created_at: '2026-10-01T00:00:00.000Z' });
      const thin = doc([['Transfer to Other Person', -100]], { created_at: '2026-12-05T00:00:00.000Z' });
      const declined = doc(lines, { created_at: '2026-12-06T00:00:00.000Z', decision: 'declined' });
      const payslip = doc(lines, { created_at: '2026-12-07T00:00:00.000Z', doc_type: 'payslip' });
      const newest = doc([...lines, ['Transfer to Other Person', -1000]], { created_at: '2026-12-02T00:00:00.000Z' });
      expect(buildMoneyGoes({ docs: [old, thin, declined, payslip, newest] })?.outPhp).toBe(18000);
      expect(buildMoneyGoes({ docs: [thin, declined, payslip] })).toBeNull();
      expect(buildMoneyGoes({ docs: null })).toBeNull();
   });

   it('asks about three recipients at most, and not about small change', () => {
      const many: Array<[string, number]> = ['Ana Uno', 'Ben Dos', 'Cara Tres', 'Dan Kwatro', 'Eva Singko'].flatMap((n, i) => [
         [`Transfer to ${n}`, -(5000 - i * 500)],
         [`Transfer to ${n}`, -(5000 - i * 500)]
      ]);
      const g = buildMoneyGoes({ docs: [doc([...many, ['Transfer to Tiny Amount', -50], ['Transfer to Tiny Amount', -50]])] });
      expect(g?.recipients.filter((r) => r.ask).map((r) => r.label)).toEqual(['Ana Uno', 'Ben Dos', 'Cara Tres']);
      expect(g?.recipients.find((r) => r.label === 'Tiny Amount')?.ask).toBe(false);
   });
});
