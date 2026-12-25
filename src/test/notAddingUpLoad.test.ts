import { describe, expect, it, vi } from 'vitest';

import { loadDoubtInput, loadDoubtLines, markOthersPapers, withOthersPapers } from '../../supabase/functions/_shared/notAddingUpLoad';

// The loader behind the team's post. Invented people only.
type Reply = { data: unknown; error: { message: string } | null } | 'throws';
const svc = (tables: Record<string, Reply>) => {
   const asked: string[] = [];
   const from = (table: string) => {
      asked.push(table);
      const q: Record<string, unknown> = {};
      for (const k of ['select', 'eq', 'in', 'or', 'not', 'order', 'limit']) q[k] = () => q;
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

describe('the risk check’s papers in somebody else’s name', () => {
   const ID = 'Andres Santos Reyes';
   const fact = (over: Record<string, unknown> = {}) => ({
      at: '2026-12-16',
      type: 'payslip',
      flags: ['name_mismatch'],
      monthly_php: 26000,
      net_pay: '19000',
      ...over
   });
   const row = (holder: string, over: Record<string, unknown> = {}) => ({
      doc_type: 'payslip',
      created_at: '2026-12-16T09:51:43.4313+00:00',
      decision: null,
      files: [],
      extracted: { holder_name: holder },
      ...over
   });
   const docsOf = (facts: unknown) => (facts as { income_documents: Array<Record<string, unknown>> }).income_documents;

   it('marks the paper and takes its pay out; never the name', () => {
      const [d] = docsOf(markOthersPapers({ income_documents: [fact()] }, ID, [row('LORNA S CRUZ')]));
      expect(d).toEqual({ at: '2026-12-16', type: 'payslip', flags: ['name_mismatch'], other_name: true });
   });
   it('says whether the app asked them about it and whether they answered, never their words', () => {
      const asked = (over: Record<string, unknown>) =>
         docsOf(markOthersPapers({ income_documents: [fact()] }, ID, [row('LORNA S CRUZ', over)]))[0];
      const questions = [{ id: 'n1' }];
      expect(asked({ questions }).other_name_asked).toBe('asked');
      const told = asked({ questions, answers: [{ id: 'n1', a: 'My wife' }] });
      expect(told.other_name_asked).toBe('answered');
      expect(JSON.stringify(told)).not.toContain('wife');
   });
   it('only a name that is theirs, or no name at all, clears the flag: a paper not found again keeps it', () => {
      const marked = (docs: unknown[] | null, id: string | null = ID) =>
         docsOf(markOthersPapers({ income_documents: [fact()] }, id, docs as never))[0].other_name === true;
      expect(marked([row('REYES, ANDRES S.')])).toBe(false);
      expect(marked([row('Emri Mbiemri I Klientit')])).toBe(false);
      expect(marked([])).toBe(true);
      expect(marked(null)).toBe(true);
      expect(marked([row('REYES, ANDRES S.')], null)).toBe(true);
      expect(marked([row('REYES, ANDRES S.', { created_at: '2026-12-01T00:00:00+00:00' })])).toBe(true);
   });
   it('two payslips on one day: only the flagged one, and the flag holds when either name is another', () => {
      const own = fact({ flags: [], monthly_php: 18000 });
      const docs = docsOf(markOthersPapers({ income_documents: [own, fact()] }, ID, [row('ANDRES REYES'), row('LORNA S CRUZ')] as never));
      expect(docs[0]).toBe(own);
      expect(docs[1].other_name).toBe(true);
   });
   it('reads nothing when no paper was flagged, or the team approved it', async () => {
      const s = svc({});
      const facts = { income_documents: [fact({ flags: ['old_document'] }), fact({ team_decision: 'approved' })] };
      expect(await withOthersPapers(s.client, 'u1', facts)).toBe(facts);
      expect(s.asked).toEqual([]);
      expect(await withOthersPapers(s.client, 'u1', {})).toEqual({});
   });
   it('a read that fails leaves the flag standing', async () => {
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const s = svc({ kyc_identities: 'throws', income_documents: 'throws' });
      expect(docsOf(await withOthersPapers(s.client, 'u1', { income_documents: [fact()] }))[0].other_name).toBe(true);
      quiet.mockRestore();
   });
});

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

describe('betting on a photo from Messenger', () => {
   const find = {
      at: '2026-12-25T10:00:00Z',
      names: [{ name: 'TestBingo', count: 1 }],
      php: 3000,
      open: 0,
      paths: ['u/messenger-a.jpg'],
      counts: false
   };
   it('is in the post about a loan request, as one to look at', async () => {
      const { client } = svc({ ...people, receipt_bets: ok({ bet_find: find }) });
      const lines = (await loadDoubtLines(client, 'u1')).join('\n');
      expect(lines).toContain('TestBingo, ₱3,000 bet in all, on a photo they sent on Messenger');
   });
   it('a table that cannot be read costs nothing else', async () => {
      const { client } = svc({ ...people, receipt_bets: { data: null, error: { message: 'down' } } });
      expect((await loadDoubtInput(client, 'u1')).bets).toBeNull();
      expect(await loadDoubtLines(client, 'u1')).toEqual(await loadDoubtLines(svc(people).client, 'u1'));
   });
});
