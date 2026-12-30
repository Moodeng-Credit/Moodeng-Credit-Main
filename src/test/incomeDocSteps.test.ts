import { describe, expect, it } from 'vitest';

import {
   gateMessage,
   type IncomeDocFacts,
   incomeDocGate,
   incomeDocUnread,
   incomeDocWaits,
   paperWaitWords,
   parseSteps,
   stepFor
} from '@/lib/incomeDocSteps';

const steps = parseSteps([
   { min: 40, months: 0, fresh: false, autoApprove: true, maxShare: null, balance: false, liveCall: false },
   { min: 60, months: 2, fresh: false, autoApprove: false, maxShare: 0.5, balance: false, liveCall: false },
   { min: 100, months: 2, fresh: true, autoApprove: false, maxShare: 0.3, balance: true, liveCall: false },
   { min: 140, months: 2, fresh: true, autoApprove: false, maxShare: 0.3, balance: true, liveCall: true }
]);

const NOW = Date.parse('2026-11-10T00:00:00Z');
const day = 86_400_000;
const facts = (doc: IncomeDocFacts['doc'], lastFundedAt: number | null = null): IncomeDocFacts => ({ steps, doc, lastFundedAt });

describe('proof-of-income steps', () => {
   it('picks the step by amount', () => {
      expect(stepFor(20, steps)).toBeNull();
      expect(stepFor(40, steps)?.min).toBe(40);
      expect(stepFor(80, steps)?.min).toBe(60);
      expect(stepFor(120, steps)?.min).toBe(100);
      expect(stepFor(140, steps)?.liveCall).toBe(true);
   });

   it('small loans need nothing', () => {
      expect(incomeDocGate(20, facts(null), NOW).ok).toBe(true);
   });

   it('asks for a document when there is none', () => {
      const gate = incomeDocGate(40, facts(null), NOW);
      expect(gate.ok).toBe(false);
      if (!gate.ok) expect(gate.missing).toBe('doc');
   });

   it('one screenshot covers $40 but not $60', () => {
      const oneWeek = { createdAt: NOW - day, months: 0.3, read: true, approved: true };
      expect(incomeDocGate(40, facts(oneWeek), NOW).ok).toBe(true);
      const gate = incomeDocGate(60, facts(oneWeek), NOW);
      expect(gate.ok).toBe(false);
      if (!gate.ok) {
         expect(gate.missing).toBe('months');
         expect(gateMessage(gate)).toContain('about 1 week.');
      }
   });

   it('a document still being read lets the request through', () => {
      expect(incomeDocGate(60, facts({ createdAt: NOW - day, months: null, read: false, approved: false }), NOW).ok).toBe(true);
   });

   it('$100+ needs a fresh document after the last funded loan', () => {
      const twoMonths = { createdAt: NOW - 3 * day, months: 2.5, read: true, approved: true };
      expect(incomeDocGate(100, facts(twoMonths, NOW - 30 * day), NOW).ok).toBe(true);
      const usedBefore = incomeDocGate(100, facts(twoMonths, NOW - day), NOW);
      expect(usedBefore.ok).toBe(false);
      if (!usedBefore.ok) expect(usedBefore.missing).toBe('fresh');
      const stale = incomeDocGate(100, facts({ ...twoMonths, createdAt: NOW - 20 * day }), NOW);
      expect(stale.ok).toBe(false);
   });

   it('sent and not read yet = unread; read, missing or good enough = not', () => {
      const sent = { id: 'x', createdAt: NOW - day, read: false, failed: false, waiting: true, useful: false };
      expect(incomeDocUnread(40, { ...facts(null), latest: sent }, NOW)).toBe(true);
      expect(incomeDocUnread(40, { ...facts(null), latest: { ...sent, waiting: false, createdAt: NOW - 60_000 } }, NOW)).toBe(true);
      expect(incomeDocUnread(40, { ...facts(null), latest: { ...sent, waiting: false, read: true } }, NOW)).toBe(false);
      expect(incomeDocUnread(40, facts(null), NOW)).toBe(false);
      expect(incomeDocUnread(40, { ...facts({ createdAt: NOW - day, months: 2, read: true, approved: true }), latest: sent }, NOW)).toBe(false);
   });
   describe('useful threshold (latest send)', () => {
      const latest = (o: Partial<NonNullable<IncomeDocFacts['latest']>>) => ({ id: 'x', createdAt: NOW - 60_000, read: true, useful: false, ...o });

      it('a weak send they just made says "doesn’t show enough", not "send proof"', () => {
         const gate = incomeDocGate(40, { ...facts(null), latest: latest({}) }, NOW);
         expect(gate.ok).toBe(false);
         if (!gate.ok) {
            expect(gate.missing).toBe('weak');
            expect(gateMessage(gate)).toContain('doesn’t show your income clearly enough');
         }
      });

      it('a send not read yet is "still reading" for 10 minutes, then just missing', () => {
         const reading = incomeDocGate(40, { ...facts(null), latest: latest({ read: false }) }, NOW);
         expect(!reading.ok && reading.missing).toBe('reading');
         const stuck = incomeDocGate(40, { ...facts(null), latest: latest({ read: false, createdAt: NOW - 11 * 60_000 }) }, NOW);
         expect(!stuck.ok && stuck.missing).toBe('doc');
      });

      it('a read that failed on our side says so', () => {
         const gate = incomeDocGate(40, { ...facts(null), latest: latest({ read: false, failed: true, createdAt: NOW - day }) }, NOW);
         expect(gate.ok).toBe(false);
         if (!gate.ok) {
            expect(gate.missing).toBe('unread');
            expect(gateMessage(gate)).toContain('on our side');
         }
      });

      it('a paper that waits because our AI was down: nothing to send again, also days later', () => {
         const gate = incomeDocGate(40, { ...facts(null), latest: latest({ read: false, waiting: true, createdAt: NOW - 3 * day }) }, NOW);
         expect(gate.ok).toBe(false);
         if (!gate.ok) {
            expect(gate.missing).toBe('waiting');
            // 10:00 in Manila.
            expect(gateMessage(gate, Date.parse('2026-11-10T02:00:00Z'))).toBe(
               'We are reading it. This can take an hour or two. We will message you when you can finish your request. Please don’t send it again.'
            );
         }
      });

      it('the wait is said as it is: an hour or two by day, the morning for a paper sent at night (Manila time)', () => {
         const at = (manila: string) => paperWaitWords(Date.parse(`2026-11-10T${manila}:00+08:00`));
         const byDay = at('10:00');
         const atNight = at('23:30');
         expect(byDay).toBe(
            'We are reading it. This can take an hour or two. We will message you when you can finish your request. Please don’t send it again.'
         );
         expect(atNight).toBe(
            'We read papers sent at night in the morning. We will message you when you can finish your request. Please don’t send it again.'
         );
         expect([at('05:00'), at('07:00'), at('20:59')]).toEqual([byDay, byDay, byDay]);
         expect([at('21:00'), at('00:10'), at('04:59')]).toEqual([atNight, atNight, atNight]);
         // Never the old "a few times a day", and never a clock time we would have to keep.
         for (const words of [byDay, atNight]) expect(words).not.toMatch(/few times a day|No need|\d/);
      });

      it('"waits" is only the waiting line: not the first minutes of a read, a failed read, or a paper already good enough', () => {
         const sent = { id: 'x', createdAt: NOW - day, read: false, failed: false, waiting: true, useful: false };
         expect(incomeDocWaits(40, { ...facts(null), latest: sent }, NOW)).toBe(true);
         expect(incomeDocWaits(40, { ...facts(null), latest: { ...sent, waiting: false, createdAt: NOW - 60_000 } }, NOW)).toBe(false);
         expect(incomeDocWaits(40, { ...facts(null), latest: { ...sent, waiting: false, failed: true } }, NOW)).toBe(false);
         expect(incomeDocWaits(40, facts(null), NOW)).toBe(false);
         expect(incomeDocWaits(20, { ...facts(null), latest: sent }, NOW)).toBe(false);
         expect(incomeDocWaits(40, { ...facts({ createdAt: NOW - day, months: 2, read: true, approved: true }), latest: sent }, NOW)).toBe(false);
      });

      it('an older useful doc still counts when the newest send is weak', () => {
         const good = { createdAt: NOW - 5 * day, months: 0.5, read: true, approved: false };
         expect(incomeDocGate(40, { ...facts(good), latest: latest({}) }, NOW).ok).toBe(true);
      });

      it('a weak send newer than the doc that is too short explains the weak one', () => {
         const short = { createdAt: NOW - 5 * day, months: 0.3, read: true, approved: false };
         const gate = incomeDocGate(60, { ...facts(short), latest: latest({}) }, NOW);
         expect(!gate.ok && gate.missing).toBe('weak');
      });

      it('older servers (no latest) behave as before', () => {
         const gate = incomeDocGate(40, facts(null), NOW);
         expect(!gate.ok && gate.missing).toBe('doc');
      });
   });

   it('drops malformed steps', () => {
      expect(parseSteps([{ min: 'x' }, null, { min: 50 }])).toHaveLength(1);
      expect(parseSteps('nope')).toEqual([]);
   });

   it('a step from $1 covers every loan and says so', () => {
      const fromOne = parseSteps([{ min: 1, months: 0, autoApprove: true }]);
      const gate = incomeDocGate(10, { steps: fromOne, doc: null, lastFundedAt: null });
      expect(gate.ok).toBe(false);
      if (!gate.ok) {
         expect(gateMessage(gate)).toContain('Every loan needs proof of income.');
         expect(gateMessage(gate)).not.toContain('$1');
      }
   });
});
