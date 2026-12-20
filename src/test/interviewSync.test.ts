import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The phone's copy (src/lib/intake/interview*.ts) and the server's copy
// (supabase/functions/_shared/intakeInterview*.ts) must be the same text apart from the import lines: the
// server replays every answer through its own copy and never trusts the phone's result.
const withoutImports = (text: string) => text.replace(/^import[\s\S]*?from '[^']+';\n/gm, '');
const PAIRS: Array<[string, string]> = [
   ['src/lib/intake/interviewParse.ts', 'supabase/functions/_shared/intakeInterviewParse.ts'],
   ['src/lib/intake/interviewSignals.ts', 'supabase/functions/_shared/intakeInterviewSignals.ts'],
   ['src/lib/intake/interview.ts', 'supabase/functions/_shared/intakeInterview.ts'],
   ['src/lib/intake/interviewHelp.ts', 'supabase/functions/_shared/intakeInterviewHelp.ts'],
   ['src/lib/intake/interviewDecide.ts', 'supabase/functions/_shared/intakeInterviewDecide.ts']
];

describe('income interview: phone and server copies', () => {
   it.each(PAIRS)('%s = %s', (app, server) => {
      const a = withoutImports(readFileSync(app, 'utf8'));
      const b = withoutImports(readFileSync(server, 'utf8'));
      expect(a.length).toBeGreaterThan(2000);
      expect(b).toBe(a);
   });
   it('the server copies import only each other, the cards and (the decision) the ladder', () => {
      for (const [, server] of PAIRS) {
         const froms = [...readFileSync(server, 'utf8').matchAll(/from '([^']+)';/g)].map((m) => m[1]);
         const allowed = [
            './intakeCards.ts',
            './intakeInterviewParse.ts',
            './intakeInterviewSignals.ts',
            './intakeInterview.ts',
            './intakeInterviewDecide.ts',
            // SIGN-UP PAYROLL PATH: the pay card's own checks and words (the same file on both sides, signupPayrollPath.test.ts).
            './intakePayroll.ts'
         ];
         // The tier comes from the ladder's own rule (one source of truth), so only the decision imports it.
         if (server.endsWith('intakeInterviewDecide.ts')) allowed.push('./creditAndPoints.ts');
         for (const f of froms) expect(allowed).toContain(f);
      }
   });
   it("the phone's engine works out no tier: no tier names, no peso → tier map, no decision", () => {
      const engine = withoutImports(readFileSync('src/lib/intake/interview.ts', 'utf8'));
      expect(engine).not.toMatch(
         /NO LOAN|STARTER|'CORE'|GROWTH|PRIME|tierOfPhp|proposedTier|export const decide|teamCardLines|DEFAULT_BARS/
      );
   });
});
