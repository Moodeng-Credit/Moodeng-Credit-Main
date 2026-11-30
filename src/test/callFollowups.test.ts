import { describe, expect, it } from 'vitest';

import {
   buildSuggestions,
   isCallFollowup,
   parseNoteCommands,
   plainNotes,
   toAiPicks,
   toFollowupRead
} from '../../supabase/functions/_shared/callFollowups';

const ticked = (list: ReturnType<typeof buildSuggestions>) => list.filter((s) => s.ask).map((s) => s.item.id);

describe('call follow-ups: what gets asked', () => {
   it('asks only for the bank statement when nothing else applies', () => {
      const picks = toAiPicks({ payslips: { ask: false, why: 'x' }, gscore: { ask: false, why: 'y' }, bills: { ask: false, why: 'z' } });
      expect(ticked(buildSuggestions('Nice guy, works at Jollibee.', picks))).toEqual(['cf_bank']);
   });

   it('never adds anything outside the fixed menu and the host’s ask: lines', () => {
      // Even if the AI sends extra keys or its own questions, they are dropped.
      const picks = toAiPicks({ gscore: { ask: true, why: 'GLoan' }, questions: ['Why do you gamble?'], extra: { ask: true } });
      const list = buildSuggestions('He said "ask me anything"\nask: Who else in your house works?', picks);
      expect(list.map((s) => s.item.id)).toEqual(['cf_bank', 'cf_payslips', 'cf_gscore', 'cf_bills', 'cfq_1']);
      expect(list.find((s) => s.item.id === 'cfq_1')?.item.label).toBe('Who else in your house works?');
   });

   it('only treats ask:/skip: at the start of a line as a command', () => {
      const { asks, skip } = parseNoteCommands('He asked me: can I pay late?\nshe wants to skip: nothing\n- ask: Send your rent bill\n• Skip: bank statement, showed it');
      expect(asks).toEqual(['Send your rent bill']);
      expect([...skip]).toEqual(['bank']);
   });

   it('skip: removes even the always-asked bank statement', () => {
      const list = buildSuggestions('skip: bank statement, showed me on the call', null);
      expect(ticked(list)).not.toContain('cf_bank');
      expect(list.find((s) => s.item.id === 'cf_bank')?.from).toBe('skipped');
   });

   it('reports skip: lines it could not match', () => {
      expect(parseNoteCommands('skip: the selfie').unknownSkips).toEqual(['the selfie']);
   });

   it('when the AI is down, ticks only the bank statement and ask: lines — no guessing from words', () => {
      const list = buildSuggestions('Half goes to household. Never borrowed. Pays rent.\nask: Who else works?', null);
      expect(ticked(list)).toEqual(['cf_bank', 'cfq_1']);
      expect(list.every((s) => s.from !== 'ai')).toBe(true);
   });

   it('AI can only say yes/no per menu item, with a reason', () => {
      const picks = toAiPicks({ bills: { ask: true, why: 'Notes: loan is for the Meralco bill' }, gscore: { ask: 'yes' } });
      const list = buildSuggestions('loan for bill', picks);
      expect(ticked(list)).toEqual(['cf_bank', 'cf_bills']);
      expect(list.find((s) => s.item.id === 'cf_bills')?.why).toBe('Notes: loan is for the Meralco bill');
   });

   it('keeps ask:/skip: lines out of what the AI reads', () => {
      expect(plainNotes('Earns 9k\nask: Send payslips\nskip: bank')).toBe('Earns 9k');
   });

   it('caps ask: lines at 6 so the link stays under 10 items', () => {
      const notes = Array.from({ length: 9 }, (_, i) => `ask: question ${i}`).join('\n');
      expect(buildSuggestions(notes, null).length).toBe(10);
   });
});

describe('call follow-ups: reading what came back', () => {
   it('knows a call follow-up request by its item ids', () => {
      expect(isCallFollowup([{ id: 'cf_bank' }])).toBe(true);
      expect(isCallFollowup([{ id: 'work' }, { id: 'q_company' }])).toBe(false);
   });

   it('keeps at most 6 lines and a known worry level', () => {
      const read = toFollowupRead({ lines: ['a', 'b', 'c', 'd', 'e', 'f', 'g', ''], worry: 'approve' });
      expect(read?.lines).toHaveLength(6);
      expect(read?.worry).toBe('none');
      expect(toFollowupRead({ lines: [], worry: 'serious' })).toBeNull();
   });
});
