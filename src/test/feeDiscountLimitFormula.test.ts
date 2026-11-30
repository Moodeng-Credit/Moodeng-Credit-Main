import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

// The fee discount's repayment trigger (public.fee_discount_on_repayment) closes a discounted loan itself, so
// it records loans.credit_limit_at_repayment itself, with a COPY of the formula in public.record_loan_payment.
// The ladder reads that column to decide whether a loan was a full-limit loan, so a copy that drifts (another
// floor or cap) would quietly change who grows. This test reads the migrations and fails when the copies and
// the current record_loan_payment differ.

const DIR = join(process.cwd(), 'supabase', 'migrations');
// The trigger's live body is the newest migration that defines it (20261130200000 recreated it when the discount
// moved to public.loan_fee_discounts; 20261130090000 first wrote it).

const squash = (sql: string) => sql.replace(/\s+/g, ' ').trim();

/** The body of `create or replace function <name>(...) ... $$ ... $$` (the last one in the file). */
export const functionBody = (sql: string, name: string): string | null => {
   const starts = [...sql.matchAll(new RegExp(`create or replace function ${name.replace('.', '\\.')}\\s*\\(`, 'gi'))];
   const start = starts.at(-1)?.index;
   if (start == null) return null;
   const rest = sql.slice(start);
   const open = /\$([a-z_]*)\$/i.exec(rest);
   if (!open) return null;
   const from = open.index + open[0].length;
   const end = rest.indexOf(open[0], from);
   return end < 0 ? null : rest.slice(from, end);
};

/** Every "the limit recorded at repayment" expression in a function body: `case when ... end` before `into v_limit`. */
export const limitFormulas = (body: string): string[] =>
   [...body.matchAll(/select\s+(case\s+when\s+u\.is_world_id[\s\S]*?end)\s+into\s+v_limit/gi)].map((m) => squash(m[1]));

/** The newest migration (by file name) that defines this function. */
const currentDefinition = (name: string) => {
   const files = readdirSync(DIR)
      .filter((f) => f.endsWith('.sql'))
      .sort();
   for (const file of files.reverse()) {
      const body = functionBody(readFileSync(join(DIR, file), 'utf8'), name);
      if (body) return { file, body };
   }
   throw new Error(`${name} not found in any migration`);
};

describe('fee discount: the limit recorded at repayment is the same formula as record_loan_payment', () => {
   const current = currentDefinition('public.record_loan_payment');
   const source = limitFormulas(current.body);
   const feeDef = currentDefinition('public.fee_discount_on_repayment');
   const fee = feeDef.body;

   it('record_loan_payment has exactly one such formula (the one the trigger copies)', () => {
      expect(source).toHaveLength(1);
      expect(source[0]).toContain('u.cs');
   });

   it('both copies in fee_discount_on_repayment (the normal close and the error fallback) are identical to it', () => {
      expect(feeDef.file >= '20261130200000').toBe(true);
      expect(fee).not.toBeNull();
      const copies = limitFormulas(fee ?? '');
      expect(copies).toHaveLength(2);
      for (const copy of copies) expect(copy).toBe(source[0]);
   });

   it('the comparison notices a different floor or cap (so this test cannot pass by accident)', () => {
      const body = "select case when u.is_world_id::text = 'ACTIVE' then least(greatest(coalesce(u.cs, 0), 15), 140) end into v_limit";
      expect(limitFormulas(body)).toHaveLength(1);
      expect(limitFormulas(body)[0]).not.toBe(source[0]);
   });
});
