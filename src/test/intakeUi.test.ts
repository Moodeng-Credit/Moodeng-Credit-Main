import { describe, expect, it } from 'vitest';

import type { IntakeAnswers, IntakeReads } from '@/lib/intake/cards';
import {
   createInputLock,
   formatPeso,
   INPUT_LOCK_MS,
   intakeUploadPath,
   navReducer,
   parsePeso,
   pesoKeystroke,
   progressOf
} from '@/lib/intake/ui';

describe('peso boxes', () => {
   it.each([
      ['12000', 12000],
      ['12,000', 12000],
      ['₱ 12,000', 12000],
      ['12,000.50', 12000],
      ['12,000.5', 12000],
      ['12.000', 12000],
      ['1 500', 1500],
      ['007', 7],
      ['9999999', 9999999]
   ])('%s → %s', (raw, value) => expect(parsePeso(raw)).toEqual({ value, hint: null }));
   it('a minus sign or letters: "Numbers only"', () => {
      expect(parsePeso('-500')).toEqual({ value: null, hint: 'numbers' });
      expect(parsePeso('5k')).toEqual({ value: null, hint: 'numbers' });
   });
   it('more than 7 digits: "Too big"', () => expect(parsePeso('12345678')).toEqual({ value: null, hint: 'big' }));
   it('empty stays empty', () => expect(parsePeso('  ')).toEqual({ value: null, hint: null }));
   it('formats with thousands separators', () => expect(formatPeso(12000)).toBe('12,000'));
   it('typing 12000.50 key by key ends at 12,000 (centavos shown, never counted)', () => {
      let shown = '';
      let value: number | null = null;
      for (const key of '12000.50') {
         const r = pesoKeystroke(shown + key);
         if (r.text != null) {
            shown = r.text;
            value = r.value;
         }
      }
      expect([shown, value]).toEqual(['12,000.50', 12000]);
   });
   it('deleting a digit from 1,200 gives 120, not centavos', () =>
      expect(pesoKeystroke('1,20')).toEqual({ text: '120', value: 120, hint: null }));
   it('a letter keeps the old text and says "Numbers only"', () =>
      expect(pesoKeystroke('12,000a')).toEqual({ text: null, value: null, hint: 'numbers' }));
});

describe('the input lock after a screen change', () => {
   it('ignores input for 350 ms', () => {
      const lock = createInputLock();
      lock.lock(1000);
      expect(INPUT_LOCK_MS).toBe(350);
      expect(lock.isLocked(1000)).toBe(true);
      expect(lock.isLocked(1349)).toBe(true);
      expect(lock.isLocked(1350)).toBe(false);
   });
});

describe('moving between cards (Back keeps answers, resume, re-route)', () => {
   const reads: IntakeReads = {};
   it('next walks the visible list; back steps one card without dropping answers', () => {
      let nav = navReducer({ trail: [], done: false }, { type: 'next', answers: {}, reads });
      expect(nav.trail).toEqual(['work']);
      const a: IntakeAnswers = { work: 'job' };
      nav = navReducer(nav, { type: 'next', answers: a, reads });
      expect(nav.trail).toEqual(['work', 'payday']);
      nav = navReducer(nav, { type: 'back' });
      expect(nav.trail).toEqual(['work']);
      expect(a.work).toBe('job');
   });
   it('Back on the first card stays there (the page handles leaving)', () => {
      expect(navReducer({ trail: ['work'], done: false }, { type: 'back' }).trail).toEqual(['work']);
   });
   it('a changed answer re-routes the next step', () => {
      const nav = navReducer({ trail: ['work'], done: false }, { type: 'next', answers: { work: 'student' }, reads });
      expect(nav.done).toBe(true);
   });
   it('resume lands on the first open card with the earlier ones behind it', () => {
      const nav = navReducer({ trail: [], done: false }, { type: 'resume', answers: { work: 'job', payday: 'end' }, reads });
      expect(nav.trail).toEqual(['work', 'payday', 'worktime']);
   });
   it('resume of a finished flow is done, and Back reopens the last card', () => {
      const done = navReducer({ trail: [], done: false }, { type: 'resume', answers: { work: 'student' }, reads });
      expect(done).toEqual({ trail: ['work'], done: true });
      expect(navReducer(done, { type: 'back' })).toEqual({ trail: ['work'], done: false });
   });
});

describe('progress bar', () => {
   it('plain until the proof is read, segmented after', () => {
      const a: IntakeAnswers = {
         work: 'job',
         payday: 'end',
         worktime: { type: 'full', days: 5 },
         band: 'b20',
         proof: { files: [{ path: 't/p.jpg', name: '', mime: 'image/jpeg', size: 1 }] }
      };
      expect(progressOf('band', a, {}).plain).toBe(true);
      const read: IntakeReads = {
         proof: {
            path: 't/p.jpg',
            status: 'read',
            readable: true,
            doc_type: 'payslip',
            monthly_php: 22000,
            period_days: 30,
            currency: 'PHP',
            warnings: []
         }
      };
      expect(progressOf('debts', a, read)).toEqual({ plain: false, segments: 8, done: 5 });
      // A proof that could not be read (or timed out) still turns the bar into segments after the proof card.
      expect(progressOf('debts', a, {}).plain).toBe(false);
   });
});

it('uploads go in the link folder with the intake prefix', () => {
   expect(intakeUploadPath('abc', 'bill', 'application/pdf', 'u1')).toBe('abc/intake-bill-u1.pdf');
   expect(intakeUploadPath('abc', 'proof', 'image/heic', 'u1')).toBe('abc/intake-proof-u1.jpg');
});
