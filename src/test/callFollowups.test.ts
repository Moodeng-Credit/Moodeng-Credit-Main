import { describe, expect, it } from 'vitest';

import {
   buildSuggestions,
   type FollowupRead,
   gameTopUpsAloneAreNoWorry,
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
      const { asks, skip } = parseNoteCommands(
         'He asked me: can I pay late?\nshe wants to skip: nothing\n- ask: Send your rent bill\n• Skip: bank statement, showed it'
      );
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
      expect(isCallFollowup([{ id: 'cfq_1' }])).toBe(true);
      expect(isCallFollowup([{ id: 'p_abc123' }, null])).toBe(false);
      expect(isCallFollowup(null)).toBe(false);
      expect(isCallFollowup([{ id: 'work' }, { id: 'q_company' }])).toBe(false);
   });

   it('keeps at most 6 lines and a known worry level', () => {
      const read = toFollowupRead({ lines: ['a', 'b', 'c', 'd', 'e', 'f', 'g', ''], worry: 'approve' });
      expect(read?.lines).toHaveLength(6);
      expect(read?.worry).toBe('none');
      expect(toFollowupRead({ lines: [], worry: 'serious' })).toBeNull();
   });
});

describe('call follow-ups: gaming is not gambling', () => {
   const GAME = 'Game top-ups: 5 Codashop buys in Oct, about ₱1,200';
   const FITS = 'Statement: salary ₱15,000 lands on the 15th and 30th, fits what they told us';
   const read = (lines: string[], worry: FollowupRead['worry']): FollowupRead => ({ lines, worry });

   it('game top-ups alone never make a worry: 🔴 or 🟡 goes back to 🟢, lines untouched', () => {
      const lines = [GAME, FITS, 'Payslips: cover all of November, net ₱14,800'];
      expect(gameTopUpsAloneAreNoWorry(read(lines, 'serious'))).toEqual({ lines, worry: 'none' });
      expect(gameTopUpsAloneAreNoWorry(read([GAME], 'some')).worry).toBe('none');
   });

   it('keeps the worry when there is gambling, even next to game top-ups', () => {
      const lines = [GAME, 'Statement: 9 Casino Plus cash-ins in Oct, ₱2,350 total', FITS];
      expect(gameTopUpsAloneAreNoWorry(read(lines, 'serious')).worry).toBe('serious');
   });

   it('keeps the worry when the game line names a betting site', () => {
      expect(gameTopUpsAloneAreNoWorry(read(['Game top-ups: 3 GameZone buys, ₱900', FITS], 'serious')).worry).toBe('serious');
   });

   it('keeps the worry when another line is a concern or only a bare fact', () => {
      for (const other of [
         'Payslips: Nov 15 cut-off, net ₱7,200',
         'Work ID: different person’s name on it',
         'Statement: money runs out to near zero every month',
         'Payslips: only the 15th is covered',
         'Bill: amount doesn’t match the loan they asked for'
      ]) {
         expect(gameTopUpsAloneAreNoWorry(read([GAME, other], 'some')).worry).toBe('some');
      }
   });

   it('leaves it alone with no game line, a game line with no buys, or worry already none', () => {
      expect(gameTopUpsAloneAreNoWorry(read([FITS], 'some')).worry).toBe('some');
      expect(gameTopUpsAloneAreNoWorry(read(['Game top-ups: none seen', FITS], 'some')).worry).toBe('some');
      const calm = read([GAME, FITS], 'none');
      expect(gameTopUpsAloneAreNoWorry(calm)).toBe(calm);
   });

   it('an unread PDF line keeps the worry', () => {
      const lines = [GAME, FITS, "PDF the AI couldn't open (maybe password-locked): stmt.pdf — open it by hand"];
      expect(gameTopUpsAloneAreNoWorry(read(lines, 'some')).worry).toBe('some');
   });
});
