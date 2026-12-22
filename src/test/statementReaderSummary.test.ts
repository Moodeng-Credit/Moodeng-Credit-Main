import { describe, expect, it } from 'vitest';

import {
   CUT_ON_CHOICES,
   dollars,
   readerFilesProblem,
   STATEMENT_READERS,
   STRIP_READERS,
   summaryText,
   whatItRead
} from '@/app/admin/statementReaderSummary';

describe('Test lab statement photo reader', () => {
   it('offers the readers in plain words', () => {
      expect(STATEMENT_READERS.map((r) => r.label)).toEqual([
         'Live reader (DeepSeek)',
         'DeepSeek, one photo at a time',
         'Gemini, whole photo',
         'Gemini, as the forms would use it',
         'Gemini, whole photo, sharpest setting',
         'Gemini, cut in strips',
         'Gemini, cut in strips and enlarged',
         'Gemini 3.1 Flash-Lite (cheaper), whole photo',
         'Gemini 3.5 Flash-Lite (cheaper), whole photo',
         'DeepSeek text reader',
         'DeepSeek text reader, keeping tables'
      ]);
   });

   it('shows the words of a text reader, and no sums for it', () => {
      const run = { label: 'DeepSeek text reader', text: ['Jollibee 100.00', null], rows: [], reconcile: undefined };
      expect(whatItRead(run)).toBe('=== photo 1 ===\nJollibee 100.00\n=== photo 2 ===\n(not read)');
      const text = summaryText(run);
      expect(text).toContain('Letters read: 15');
      expect(text).not.toContain('Money in');
      expect(text).not.toContain('Rows read');
      expect(whatItRead({ rows: [{ amount: -5 }, { amount: 7 }] })).toBe('{"amount":-5}\n{"amount":7}');
      expect(whatItRead({ error: 'no' })).toBe('');
   });

   it('checks the files before sending', () => {
      const jpg = { name: 'a.jpg', type: 'image/jpeg', size: 150_000 };
      expect(readerFilesProblem([])).toBe('Pick 1 to 6 photos.');
      expect(readerFilesProblem([jpg])).toBeNull();
      expect(readerFilesProblem(Array(7).fill(jpg))).toBe('At most 6 photos.');
      expect(readerFilesProblem([{ name: 'b.pdf', type: 'application/pdf', size: 1 }])).toBe('b.pdf: JPEG, PNG or WebP only.');
      expect(readerFilesProblem([{ ...jpg, size: 6 * 1024 * 1024 }])).toBe('a.jpg is over 5 MB.');
   });

   it('says where the picture was cut, only for the strip readers', () => {
      const stats = { wall_seconds: 9, image_ms: 0, ai_calls: 1, cost_usd: 0.01, model: 'g', error: null };
      const text = summaryText({ stats: { ...stats, cut_on: 'Vercel', vercel_ms: 140, vercel_round_trip_ms: 900 } });
      expect(text).toContain('Picture cut on: Vercel');
      expect(text).toContain('Picture time: Vercel 140 ms (round trip 900 ms) · Supabase 0 ms');
      expect(summaryText({ stats: { ...stats, cut_on: null } })).not.toContain('Picture cut on');
      expect(CUT_ON_CHOICES.map((c) => c.label)).toEqual(['Vercel (default)', 'Supabase']);
      expect(STRIP_READERS).toEqual(['gemini_bands', 'gemini_bands_2x']);
   });

   it('writes dollars with four decimals', () => {
      expect(dollars(0.0023)).toBe('$0.0023');
      expect(dollars(undefined)).toBe('$0.0000');
   });

   it('summarises a run in plain words', () => {
      const text = summaryText({
         label: 'Gemini, cut in strips',
         printed: { total_debit: 131502.98, total_credit: 136728.61, ending_balance: 5439.98 },
         balance_signs: { flipped: 2 },
         reconcile: {
            rows: 128,
            money_in: 136000,
            money_out: 131502.98,
            first_date: '2026-11-01',
            last_date: '2026-11-30',
            lowest_balance: 5.47,
            adds_up: 'no',
            below_zero: false,
            totals: {
               debit: { printed: 1, rows: 1, ok: true },
               credit: { printed: 1, rows: 2, ok: false },
               ending: { printed: null, rows: null, ok: null }
            }
         },
         stats: { wall_seconds: 41.2, image_ms: 180, ai_calls: 2, cost_usd: 0.0187, model: 'gemini-3.8-flash', error: null }
      });
      expect(text).toContain('Rows read: 128');
      expect(text).toContain('First and last date: 2026-11-01 → 2026-11-30');
      expect(text).toContain('Adds up to the printed totals: no');
      expect(text).toContain('Balance below zero: no');
      expect(text).toContain('Rows the balance check would flip: 2');
      expect(text).toContain('Cost: $0.0187');
      expect(text).not.toContain('Error');
      expect(
         summaryText({ stats: { wall_seconds: 1, image_ms: 0, ai_calls: 0, cost_usd: 0, model: 'x', error: 'gemini 400: bad' } })
      ).toContain('Error: gemini 400: bad');
      expect(summaryText({ reconcile: { adds_up: 'no_totals' } as never })).toContain('no totals seen');
   });
});
