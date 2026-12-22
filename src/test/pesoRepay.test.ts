import { describe, expect, it } from 'vitest';

import {
   borrowerStatusLine,
   formatPesos,
   hoursSince,
   isTxHash,
   openFor,
   parseMyPesoRepays,
   parsePesoRepayOptions,
   parseRepayTarget,
   pesosFor
} from '@/lib/pesoRepay';

const payee = { method: 'gcash', provider: 'GCash', account_name: 'Sample Helper', account_number: '09170000000' };

describe('peso repay', () => {
   it('rounds pesos up to the whole peso, never below what they owe', () => {
      expect(pesosFor(16.5, 58.5)).toBe(966); // 965.25
      expect(pesosFor(20, 58.5)).toBe(1170);
      expect(pesosFor(0, 58.5)).toBe(0);
      expect(formatPesos(1287)).toBe('₱1,287');
   });
   it('is off unless the server says on with a rate and details', () => {
      expect(parsePesoRepayOptions(null)).toEqual({ enabled: false });
      expect(parsePesoRepayOptions({ enabled: true, rate: 58.5 })).toEqual({ enabled: false });
      expect(parsePesoRepayOptions({ enabled: true, rate: 0, payee })).toEqual({ enabled: false });
      const paused = parsePesoRepayOptions({ enabled: false, open: [{ loan_id: 'L9', amount_php: 966, status: 'sent' }] });
      expect(paused.enabled).toBe(false);
      expect(openFor(paused, 'L9')?.status).toBe('sent');
      const on = parsePesoRepayOptions({
         enabled: true,
         rate: '58.5',
         payee,
         open: [{ loan_id: 'L1', amount_php: '966', status: 'sent', sent_at: 'x' }]
      });
      expect(on.enabled && on.rate).toBe(58.5);
      expect(openFor(on, 'L1')?.amount_php).toBe(966);
      expect(openFor(on, 'L2')).toBeNull();
   });
   it('helper rows and targets', () => {
      const mine = parseMyPesoRepays({ enabled: true, rows: [{ id: 3, key: 'k', name: 'Ana', amount_php: 966, status: 'weird' }] });
      expect(mine.enabled && mine.rows[0].status).toBe('sent');
      expect(parseMyPesoRepays({ enabled: false })).toEqual({ enabled: false });
      expect(parseMyPesoRepays({ enabled: true, paused: true, rows: [] })).toEqual({ enabled: true, paused: true, rows: [] });
      expect(parseMyPesoRepays({ enabled: true, rows: [] })).toMatchObject({ paused: false });
      expect(() => parseRepayTarget({ wallet: 'nope' })).toThrow();
      expect(parseRepayTarget({ wallet: `0x${'a'.repeat(40)}`, owed: '17', total_left: 22, auto_pay: true })).toEqual({
         wallet: `0x${'a'.repeat(40)}`,
         owed: 17,
         total_left: 22,
         auto_pay: true
      });
   });
   it('words and checks', () => {
      expect(borrowerStatusLine('sent')).toBe('Sent. We confirm within 24 hours.');
      expect(isTxHash(`0x${'A1'.repeat(32)}`)).toBe(true);
      expect(isTxHash('0x123')).toBe(false);
      expect(hoursSince('2026-03-01T00:00:00Z', Date.parse('2026-03-02T01:30:00Z'))).toBe(25);
      expect(hoursSince('bad')).toBe(0);
   });
});
