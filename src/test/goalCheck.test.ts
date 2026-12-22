import { describe, expect, it } from 'vitest';

import { goalCheckView } from '@/app/admin/goalCheck';

const side = (where: string, says: string) => ({ where, says });

describe('goalCheckView', () => {
   it('says nothing for someone who was not checked this way', () => {
      expect(goalCheckView(null)).toBeNull();
      expect(goalCheckView(undefined)).toBeNull();
   });
   it('says when the check did not finish', () => {
      expect(goalCheckView({ failed: 'gemini 503' })).toEqual({ failed: true, aiLine: null, notes: [], goals: [], problems: [] });
   });
   it('says what was not read twice, and what was heard first', () => {
      const v = goalCheckView({ papers_read_twice: false, heard_first: { job: 'I am a cook' }, problems: [{ id: 'p1', one: side('paper', 'pay 7,500'), other: side('paper, second reading', 'pay 750'), could_be: '', ruling: 'upheld', why: '', ask: null }] });
      expect(v?.notes).toEqual(['The papers were read once only.', 'Heard again (job). The first time it heard: “I am a cook”']);
      expect(v?.problems[0].line).toBe('👀 Two readings of the paper differ, look yourself: “pay 7,500” (paper) and “pay 750” (paper, read again).');
      expect(goalCheckView({ papers_read_twice: true })?.notes).toEqual([]);
   });
   it('says which AI looked for problems', () => {
      expect(goalCheckView({ challenger: 'gemini' })?.aiLine).toContain('No second AI');
      expect(goalCheckView({ challenger: 'deepseek' })?.aiLine).toBe('Gemini read the evidence, DeepSeek looked for problems in it.');
      expect(goalCheckView({})?.aiLine).toBeNull();
   });
   it('puts both sides and the question in one line', () => {
      const v = goalCheckView({
         goals: [{ goal: 'income', result: 'unclear', because: 'two amounts' }],
         problems: [
            { id: 'c1', one: side('typed:pay', '15,000'), other: side('paper', 'net pay: 6200'), could_be: 'Half a month.', ruling: 'cant_tell', why: 'No date.', ask: 'How often are you paid?' },
            { id: 'c2', one: side('video:job', 'cook'), other: side('paper, second reading', 'driver'), could_be: 'x', ruling: 'not_upheld', why: 'Misheard.', ask: null }
         ]
      });
      expect(v?.goals[0].line).toBe('Income each month: ❓ not clear. two amounts');
      expect(v?.problems[0].line).toBe('❓ Not clear: “15,000” (typed) and “net pay: 6200” (paper). No date. Could be: Half a month. Ask: How often are you paid?');
      expect(v?.problems[1]).toMatchObject({ fine: true, line: '✅ Checked, it fits: “cook” (video) and “driver” (paper, read again). Misheard.' });
   });
});
