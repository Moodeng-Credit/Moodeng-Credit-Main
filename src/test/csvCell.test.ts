import { describe, expect, it } from 'vitest';

import { toCsv } from '@/app/admin/creditLineModel';
import { csvCell } from '@/lib/csvCell';

// The team opens these files in Excel or Google Sheets, where a cell that starts with = + - @ is a formula.

describe('csvCell', () => {
   it('text that would run as a formula becomes plain text', () => {
      for (const text of ['=1+1', '+1+cmd', '-2+3', '@SUM(1)', ' =1', '\t=1', '＝1+1', '- for school', '=cmd|x']) {
         expect(csvCell(text), text).toBe(`'${text}`);
      }
      expect(csvCell('=HYPERLINK("http://x.test","y")')).toBe(`"'=HYPERLINK(""http://x.test"",""y"")"`);
   });

   it('numbers, percents, phone numbers, handles and dates stay exactly as they are', () => {
      expect(csvCell(-5)).toBe('-5');
      for (const text of [
         '-12.50',
         '-3.0%',
         '+639170000000',
         '+63 917 000 0000',
         '@maria_s',
         '-',
         '2026-12-25',
         '0x0000000000000000000000000000000000000001',
         'School supplies',
         ''
      ]) {
         expect(csvCell(text), text).toBe(text);
      }
      expect(csvCell('-1,234.50')).toBe('"-1,234.50"');
   });

   it('quotes a cell with a comma, a quote or any line break, so text can never start a new row', () => {
      expect(csvCell('rent, food')).toBe('"rent, food"');
      expect(csvCell('a\n=1')).toBe('"a\n=1"');
      expect(csvCell('a\r=1')).toBe('"a\r=1"');
   });

   it('nothing is an empty cell', () => {
      expect(csvCell(null)).toBe('');
      expect(csvCell(undefined)).toBe('');
   });

   it('the lender report goes through it', () => {
      expect(toCsv([[-5, '=x']])).toBe("-5,'=x");
   });
});
