// "See the paper" opens the paper a row quotes: where each fact came from, which file and page that is, and what the big
// view does when the amount is on another page or on none. Everyone and everything here is made up.
import { describe, expect, it } from 'vitest';

import { billPhotosOf } from '@/app/admin/scorecard/billPhoto';
import { buildIncomePicture, type PictureDoc } from '@/app/admin/scorecard/incomePicture';
import { docRef, hasAmount, pageOfAmount } from '@/app/admin/scorecard/paperRef';
import type { SentFile, SentItem } from '@/app/admin/user/files/filesModel';
import { papersForRow, quotedAmount, quotedItem, quotedSpot } from '@/app/admin/user/files/theatreModel';
import { landedPays } from '@/app/admin/user/proofOfIncome/proofOfIncomeModel';
import type { ScanRow } from '@/lib/evidence/teamView';

import type { PaperMark } from '../../supabase/functions/_shared/paperMarkKinds';

const file = (path: string, kind: SentFile['kind'] = 'photo'): SentFile => ({ path, name: null, kind, origin: 'income_doc', url: null });
const item = (key: string, group: SentItem['group'], over: Partial<SentItem> = {}) =>
   ({ key, group, files: [file(key)], at: '', again: [], docId: null, read: 'read', help: null, ...over }) as SentItem;
const slip = (id: string, at: string, net: number, over: Partial<PictureDoc> = {}, extra: Record<string, unknown> = {}): PictureDoc => ({
   id,
   created_at: at,
   doc_type: 'payslip',
   files: [{ path: `${id}-1.jpg` }, { path: `${id}-2.jpg` }],
   extracted: { payslip: { employer: 'Sample Trading', gross_pay: net + 1000, net_pay: net, total_deductions: 1000 }, ...extra },
   ...over
});
const mark = (kind: PaperMark['kind'], text: string, page = 1): PaperMark => ({ kind, text, page, x: 1, y: 1, w: 1, h: 1 });

describe('where a fact came from', () => {
   it('the payslip the row quotes is not always the last one sent, and its page is the one with the amount', () => {
      const lines = {
         payslip: { gross_pay: 9000, net_pay: 8000, total_deductions: 1000, deduction_lines: [{ label: 'SSS', amount: 1000 }] }
      };
      const pic = buildIncomePicture({
         docs: [
            slip('new', '2026-12-10T00:00:00Z', 5000),
            slip('old', '2026-12-01T00:00:00Z', 8000, {}, { ...lines, fields: [{ page: 2, key: 'net', value: 'PHP 8,000.00' }] })
         ],
         scans: []
      });
      expect(pic?.payslip).toMatchObject({ net: 8000, from: { docId: 'old', page: 2 } });
   });

   it('a payslip known only from a proof link is found by its files', () => {
      const scan = {
         id: 's',
         origin: 'proof_request',
         slot: null,
         paths: ['p/a.jpg', 'p/b.jpg'],
         doc_type: 'payslip',
         readable: true,
         facts: { payslip: { gross_pay: 9000, net_pay: 8000, total_deductions: 1000, deductions: [] } },
         model: null,
         created_at: '2026-12-10T00:00:00Z'
      } satisfies ScanRow;
      expect(buildIncomePicture({ docs: [], scans: [scan] })?.payslip?.from).toEqual({ paths: ['p/a.jpg', 'p/b.jpg'] });
   });

   it('the pay line and the longest history each name their own paper; a statement goes by its files', () => {
      const history = (id: string, days: string, tx: unknown[]): PictureDoc => ({
         id,
         created_at: '2026-12-10T00:00:00Z',
         doc_type: 'gcash_history',
         files: [{ path: `${id}.pdf` }],
         extracted: { period_start: days, period_end: '2026-11-30', transactions: tx }
      });
      const docs = [
         history('pay', '2026-11-20', [{ date: '2026-11-30', amount: 8000, description: 'TEST PAYROLL', page: 3 }]),
         history('long', '2026-11-05', [])
      ];
      const pic = buildIncomePicture({ docs, scans: [] });
      expect(pic?.landing?.from).toMatchObject({ docId: 'pay', page: 3 });
      expect(pic?.history?.from).toMatchObject({ docId: 'long' });
      const sent = buildIncomePicture({ docs, scans: [], statements: [{ days_covered: 40, files: [{ path: 's/1.pdf' }] }] });
      expect(sent?.history?.from).toEqual({ paths: ['s/1.pdf'] });
   });

   it('a matched pay opens the history that shows it, not the payslip that carries the flag', () => {
      const flag = { code: 'salary_landed', severity: 'info', detail: 'Payslip net pay 8000 landed on 2026-11-30 in GCash ✅' };
      const docs = [
         { ...slip('slip', '2026-12-10T00:00:00Z', 8000), verdict: 'looks_good', decision: null, flags: [flag] },
         {
            id: 'hist',
            created_at: '2026-12-09T00:00:00Z',
            files: [{ path: 'h.pdf' }],
            doc_type: 'gcash_history',
            verdict: 'looks_good',
            decision: null,
            flags: [],
            extracted: { transactions: [{ date: '2026-11-30', amount: 8010, page: 2 }] }
         }
      ];
      expect(landedPays(docs as unknown as Parameters<typeof landedPays>[0])[0]).toMatchObject({
         net: 8000,
         from: { docId: 'hist', page: 2 }
      });
   });

   it('a bill keeps its photo', () => {
      const rows = [{ key: 'bills:bill', value: { readable: true, amount_due: 1800, path: 'u/evidence/bill-1.jpg' } }];
      expect(billPhotosOf(rows as never, null, 0)[0].path).toBe('u/evidence/bill-1.jpg');
   });

   it('an amount is read as people write it, and part of a longer number is not it', () => {
      expect(['Net Salary : 24,815.27', '₱24,815', '24815.10'].every((t) => hasAmount(t, 24_815.27))).toBe(true);
      expect(['124,815.27', '2,481.52', 'Net Salary'].some((t) => hasAmount(t, 24_815.27))).toBe(false);
      expect(
         pageOfAmount(
            {
               fields: [
                  { page: 1, value: '9,000' },
                  { page: 2, value: '8,000.00' }
               ]
            },
            [null, 8000]
         )
      ).toBe(2);
      expect(pageOfAmount(null, [8000])).toBeUndefined();
   });
});

describe('which file opens', () => {
   const two = item('new-1.jpg', 'pay', { docId: 'new', files: [file('new-1.jpg'), file('new-2.jpg')] });
   const old = item('old-1.jpg', 'pay', { docId: 'old', at: '2026-12-05', again: ['2026-12-01'], files: [file('old-1.jpg')] });

   it('the quoted paper first, the rest as before; nothing quoted or a file that is gone changes nothing', () => {
      const keys = (ref?: Parameters<typeof papersForRow>[2]) => papersForRow([two, old], 'payslip', ref).map((i) => i.key);
      expect(keys({ docId: 'old', paths: [] })).toEqual(['old-1.jpg', 'new-1.jpg']);
      expect(keys({ paths: ['new-2.jpg'] })).toEqual(['new-1.jpg', 'old-1.jpg']);
      expect(keys()).toEqual(['new-1.jpg', 'old-1.jpg']);
      expect(keys({ docId: 'gone', paths: ['gone.jpg'] })).toEqual(['new-1.jpg', 'old-1.jpg']);
   });

   it('a send joined with a later one of the same paper is still found, and a quoted paper of another kind too', () => {
      expect(quotedItem([two, old], { docId: 'x', at: '2026-12-01', paths: [] })?.key).toBe('old-1.jpg');
      const odd = item('odd.jpg', 'other');
      expect(papersForRow([two, odd], 'payslip', { paths: ['odd.jpg'] })[0].key).toBe('odd.jpg');
   });

   it('the photo or the PDF page the reader named; a page it cannot place starts at the front', () => {
      const ref = docRef(slip('new', '2026-12-10', 1), 2);
      expect(quotedSpot(two, ref)).toEqual({ file: 1 });
      expect(quotedSpot(two, { ...ref, page: 9 })).toEqual({ file: 0 });
      const pdf = item('a.pdf', 'history', { files: [file('a.pdf', 'pdf')] });
      expect(quotedSpot(pdf, { paths: ['a.pdf'], page: 3 })).toEqual({ file: 0, page: 3 });
      const mixed = item('a.pdf', 'history', { files: [file('a.pdf', 'pdf'), file('b.jpg')] });
      expect(quotedSpot(mixed, { paths: ['a.pdf', 'b.jpg'], page: 2 })).toEqual({ file: 0 });
      expect(quotedSpot(undefined, ref)).toEqual({ file: 0 });
   });
});

describe('the amount the row quotes, in the marks', () => {
   const quote = { paper: { paths: [] }, amount: 27_340.65, say: '₱27,340' };
   const at = (key: string, n: number, marks: PaperMark[] | null) => ({ key, file: n, marks });
   const net = (text: string) => [mark('net_pay', text)];

   it('is found on the quoted paper before another one with the same amount', () => {
      const pages = [at('other', 0, net('27,340.65')), at('own', 0, net('30,912.48')), at('own', 1, net('Net pay 27,340.65'))];
      expect(quotedAmount(pages, quote, 'own', ['net_pay'])).toEqual({ on: { key: 'own', file: 1, page: 1 }, gone: false });
   });

   it('is only called gone when every page of that payslip shows another take-home pay', () => {
      const one = at('own', 0, net('30,912.48'));
      expect(quotedAmount([one, at('own', 1, net('24,815.27'))], quote, 'own', ['net_pay']).gone).toBe(true);
      expect(quotedAmount([one, at('own', 1, [])], quote, 'own', ['net_pay']).gone).toBe(false);
      expect(quotedAmount([one, at('own', 1, null)], quote, 'own', ['net_pay']).gone).toBe(false);
      expect(quotedAmount([at('own', 0, [mark('pay_in', '500.00')])], quote, 'own', ['pay_in']).gone).toBe(false);
      expect(quotedAmount([one], undefined, 'own', ['net_pay'])).toEqual({ on: null, gone: false });
   });
});
