import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { isJapanesePay, moneyText, moneyWithPhp, PER_USD, toPhp } from '../../supabase/functions/_shared/foreignPay.ts';
import { docMonthlyPhp } from '../../supabase/functions/_shared/incomeLadder.ts';
import { landedInstead, payLandedOf } from '../../supabase/functions/_shared/payLanded.ts';

describe('pay in another currency', () => {
   it('uses the same rates in the app and in the database', () => {
      const sql = readFileSync('supabase/migrations/20261223233000_foreign_pay.sql', 'utf8');
      const inSql = Object.fromEntries([...sql.matchAll(/when '([A-Z]{3})' then 57 \/ ([\d.]+)/g)].map((m) => [m[1], Number(m[2])]));
      const { PHP, IDR: _rupiah, ...rest } = PER_USD;
      expect(PHP).toBe(57);
      expect(inSql).toEqual(rest);
   });
   it('turns a payslip in yen into pesos, and leaves pesos alone', () => {
      expect(docMonthlyPhp({ currency: 'JPY', doc_type: 'payslip', net_pay: 200000, gross_pay: 250000, months_covered: 1 })).toBe(86364);
      expect(docMonthlyPhp({ currency: 'PHP', doc_type: 'payslip', net_pay: 200000, gross_pay: 250000, months_covered: 1 })).toBe(250000);
   });
   it('counts nothing for a currency with no rate, nor for rupiah', () => {
      expect(toPhp(1000, 'XYZ')).toBeNull();
      expect(docMonthlyPhp({ currency: 'XYZ', doc_type: 'payslip', net_pay: 1000 })).toBeNull();
      expect(docMonthlyPhp({ currency: 'IDR', doc_type: 'payslip', net_pay: 2_500_000 })).toBeNull();
   });
   it('says the money in its own currency', () => {
      expect(moneyText(18000, null)).toBe('₱18,000');
      expect(moneyText(200000, 'jpy')).toBe('JPY 200,000');
      expect(moneyWithPhp(200000, 'JPY')).toBe('JPY 200,000 (about ₱69,091)');
      expect(moneyWithPhp(18000, 'PHP')).toBe('₱18,000');
   });
   it('knows salary on a Japanese bank line', () => {
      for (const s of ['給与 カブ サンプル', '給料振込', 'キユウヨ サンプル', 'ｷﾕｳﾖ']) expect(isJapanesePay(s)).toBe(true);
      for (const s of ['送金 SAMPLE', 'カード', 'ATM']) expect(isJapanesePay(s)).toBe(false);
   });
   it('holds what they typed in pesos against the pay in pesos, not against the yen', () => {
      const landing = { status: 'landed', payslip_net: 200000, currency: 'JPY', landed_on: '2026-11-25', landed_in: 'JP Bank' };
      const route = { who: 'employer', when: 'once', amount: 69000 };
      const check = { status: 'not_found', payday: '2026-11-25' };
      expect(payLandedOf(landing)).toMatchObject({
         net: 200000,
         currency: 'JPY',
         text: 'JPY 200,000 (about ₱69,091), landed on 25 Nov in JP Bank'
      });
      expect(landedInstead(route, check, landing)?.far).toBe(false);
      expect(landedInstead({ ...route, amount: 20000 }, check, landing)?.far).toBe(true);
      expect(landedInstead(route, check, { ...landing, currency: 'XYZ' })?.far).toBe(false);
      // A row saved before the currency was kept.
      expect(payLandedOf({ ...landing, currency: null })?.text).toBe('₱200,000, landed on 25 Nov in JP Bank');
   });
});
