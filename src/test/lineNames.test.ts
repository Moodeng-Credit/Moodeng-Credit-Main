import { describe, expect, it } from 'vitest';

import { renamed, shortName, shortNames } from '@/app/admin/scorecard/lineNames';

describe('short names for payslip lines', () => {
   it('government lines get the name the team uses', () => {
      expect(shortName('SSS CONTRIBUTION EMPLOYEE SHARE')).toBe('SSS');
      expect(shortName('Social Security System')).toBe('SSS');
      expect(shortName('SSS EE Contribution')).toBe('SSS');
      expect(shortName('SSS MPF EE Contribution')).toBe('SSS provident fund');
      expect(shortName('SSS WISP - Contribution')).toBe('SSS provident fund');
      expect(shortName('PHIC CONTRIBUTION EMPLOYEE SHARE')).toBe('PhilHealth');
      expect(shortName('MEDICARE (PHILHEALTH)')).toBe('PhilHealth');
      expect(shortName('EE NHIP Contributions')).toBe('PhilHealth');
      expect(shortName('Employee Phil Health')).toBe('PhilHealth');
      expect(shortName('HDMF CONTRIBUTION EMPLOYEE SHARE')).toBe('Pag-IBIG');
      expect(shortName('Pagibig Employee Contribution')).toBe('Pag-IBIG');
      expect(shortName('PAG-IBIG FUND')).toBe('Pag-IBIG');
      expect(shortName('BIR WITHHOLDING TAX')).toBe('Tax');
      expect(shortName('Less: W/H Tax')).toBe('Tax');
      expect(shortName('Income Tax')).toBe('Tax');
   });

   it('loans say whose loan and which', () => {
      expect(shortName('SSS SALARY LOAN')).toBe('SSS salary loan');
      expect(shortName('SSS SLOAN')).toBe('SSS salary loan');
      expect(shortName('SSS Calamity')).toBe('SSS calamity loan');
      expect(shortName('SSS Emergency Loan')).toBe('SSS emergency loan');
      expect(shortName('HDMF MPL (RPY)')).toBe('Pag-IBIG loan');
      expect(shortName('Pag-ibig MP Ln')).toBe('Pag-IBIG loan');
      expect(shortName('HDMF CALAMITY LOAN')).toBe('Pag-IBIG calamity loan');
      expect(shortName('PagIBIG Loan')).toBe('Pag-IBIG loan');
   });

   it('a line it has no name for keeps its words; capitals are calmed', () => {
      expect(shortName('CASH ADVANCE')).toBe('Cash Advance');
      expect(shortName('Cooperative Share')).toBe('Cooperative Share');
      expect(shortName('HDMF MP2 - 1')).toBe('HDMF MP2 - 1');
      expect(shortName('DONATION FOR 3 GUARDS')).toBe('Donation for 3 Guards');
      expect(shortName('SAMPLE SAVINGS BANK, INC.')).toBe('Sample Savings Bank, Inc.');
      expect(shortName('MEDICAL INSURANCE')).toBe('Medical Insurance');
      expect(shortName('SAMPLE XY LOAN')).toBe('Sample XY Loan');
      expect(shortName('Tax Refund')).toBe('Tax Refund');
      // More is printed than the contribution: the print stays, so nothing is hidden.
      expect(shortName('SSS ML Benefits')).toBe('SSS ML Benefits');
      expect(shortName('DEDUCTIONS BEFORE TAX')).toBe('Deductions Before Tax');
      expect(shortName('After Tax Deductions')).toBe('After Tax Deductions');
      expect(shortName('LATE/UNDERTIME (155m)')).toBe('LATE/UNDERTIME (155m)');
      expect(shortName('  ')).toBe('');
   });

   it('a name is never given against what the line counts as', () => {
      // "share" in a savings plan is not the contribution, though it names Pag-IBIG.
      expect(shortName('Pag-IBIG MP2 Employee Share')).toBe('Pag-IBIG MP2 Employee Share');
      // Read as not explained today: it keeps its printed words until the sorting knows it.
      expect(shortName('SSSEE')).toBe('SSSEE');
   });

   it('several lines: each name once, in the order printed', () => {
      expect(
         shortNames(['SSS CONTRIBUTION EMPLOYEE SHARE', 'PHIC CONTRIBUTION EMPLOYEE SHARE', 'HDMF CONTRIBUTION EMPLOYEE SHARE'])
      ).toEqual(['SSS', 'PhilHealth', 'Pag-IBIG']);
      expect(shortNames(['SSS', 'SSS EE', 'Withholding Tax'])).toEqual(['SSS', 'Tax']);
      expect(renamed(['SSS'])).toBe(false);
      expect(renamed(['SSS', 'PHIC'])).toBe(true);
   });
});
