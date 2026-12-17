import { describe, expect, it, vi } from 'vitest';

import { loadDoubtInput, loadDoubtLines } from '../../supabase/functions/_shared/notAddingUpLoad';

// The loader behind the team's post. Invented people only.
type Reply = { data: unknown; error: { message: string } | null } | 'throws';
const svc = (tables: Record<string, Reply>) => {
   const asked: string[] = [];
   const from = (table: string) => {
      asked.push(table);
      const q: Record<string, unknown> = {};
      for (const k of ['select', 'eq', 'not', 'order', 'limit']) q[k] = () => q;
      q.then = (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => {
         const t = tables[table] ?? { data: [], error: null };
         return (t === 'throws' ? Promise.reject(new Error('down')) : Promise.resolve(t)).then(ok, no);
      };
      return q;
   };
   return { client: { from } as never, asked };
};
const ok = (...data: unknown[]): Reply => ({ data, error: null });
const people: Record<string, Reply> = {
   kyc_identities: ok({ full_name: 'Andres Santos Reyes' }),
   borrower_evidence: ok({ key: 'bills:bill', value: { name: 'MARIA D. LOPEZ', readable: true, path: 'u/bill.jpg' } }),
   loan_checkins: ok({ created_at: new Date().toISOString(), answers: { jobstart: 'gt12' } }),
   call_screenings: ok({
      created_at: new Date(Date.now() - 86_400_000).toISOString(),
      call_starts_at: null,
      answers: {},
      notes: 'Working at Sample Corp for 4 months.'
   })
};

describe('the lines for the team’s post', () => {
   it('reads the same things as the profile and words them in one block', async () => {
      const [block] = await loadDoubtLines(svc(people).client, 'u1');
      expect(block.split('\n')[0]).toBe('🔎 What doesn’t add up');
      expect(block).toContain('• Time at work: On the loan form');
      expect(block).toContain('• Bill: It is in the name of MARIA D. LOPEZ, not theirs. Ask who that is to them.');
      // never a link to their files in a chat
      expect(block).not.toMatch(/https?:|u\/bill/);
   });
   it('nobody to look up, or nothing found: no line at all', async () => {
      expect(await loadDoubtLines(svc(people).client, null)).toEqual([]);
      expect(await loadDoubtLines(svc({}).client, 'u1')).toEqual([]);
   });
   it('a failed read is "not loaded", never "nothing there", and the post still goes out', async () => {
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const down = svc({
         ...people,
         loan_checkins: { data: null, error: { message: 'x' } },
         video_question_sets: 'throws',
         borrower_evidence: 'throws'
      });
      const input = await loadDoubtInput(down.client, 'u1');
      expect([input.loanForm, input.video, input.evidence]).toEqual([null, null, null]);
      expect(input.signUp).toBeUndefined();
      expect(await loadDoubtLines(down.client, 'u1')).toEqual([]);
      expect(
         await loadDoubtLines(
            {
               from: () => {
                  throw new Error('no');
               }
            } as never,
            'u1'
         )
      ).toEqual([]);
      quiet.mockRestore();
   });
   it('reads the pay card, the payslips added up and the pay that landed', async () => {
      const month = { status: 'full', gross: 19600, net: 16000 };
      const route = { who: 'employer', when: 'twice', days: [15, 30], amount: 20000 };
      const landing = { status: 'landed', payslip_net: 8000, landed_on: '2026-11-30', landed_in: 'Sample Bank' };
      const paid = {
         users: ok({ pay_route: route, pay_answers: null, market: 'PH', monthly_income: 'under_200' }),
         // The newest sign-up has no payslips yet: the one before it does.
         pre_screenings: ok(
            { intake: {}, created_at: 'x', payslip_month: null },
            { created_at: new Date().toISOString(), payslip_month: month }
         ),
         pay_landings: ok(landing)
      };
      const input = await loadDoubtInput(svc(paid).client, 'u1');
      expect([input.payRoute, input.landing, input.payslipMonth?.month, input.monthlyIncome]).toEqual([route, landing, month, 'under_200']);
      expect((await loadDoubtLines(svc(paid).client, 'u1'))[0]).toContain(
         '• Pay: They typed ₱20,000 each payday, but the payslip shows ₱8,000.'
      );
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      expect((await loadDoubtInput(svc({ ...paid, pay_landings: 'throws' }).client, 'u1')).landing).toBeNull();
      quiet.mockRestore();
   });
   it('asks for the video answers only when there is a set', async () => {
      const none = svc(people);
      await loadDoubtInput(none.client, 'u1');
      expect(none.asked).not.toContain('video_answers');
      const set = svc({
         ...people,
         video_question_sets: ok({ id: 's1', decision: null }),
         video_answers: ok({ n: 1, kind: 'money_out', paper: 'x', path: null, read: null })
      });
      expect((await loadDoubtInput(set.client, 'u1')).video?.answers).toHaveLength(1);
   });
});
