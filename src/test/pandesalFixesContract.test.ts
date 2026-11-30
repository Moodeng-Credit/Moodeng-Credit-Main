import { describe, expect, it, vi } from 'vitest';

import { createPandesalApi, EVENT_MAX_BYTES as PANDESAL_EVENT_MAX, type Rpc } from '@/views/pandesal/api';
import { refusalSay } from '@/views/pandesal/bakeryModel';
import { createTansanApi, parseBoard, EVENT_MAX_BYTES as TANSAN_EVENT_MAX } from '@/views/tansan/api';

// The Pandesal economy's review fixes (pandesal-fixes, PANDESAL_FIX_NOTES.md section 3) as the merged screens
// read them. Made-up numbers only.
const fake =
   (answers: Record<string, unknown>, calls: Array<{ fn: string; args?: Record<string, unknown> }> = []): Rpc =>
   async (fn, args) => {
      calls.push({ fn, args });
      return { data: answers[fn] ?? null, error: null };
   };

describe('pandesal-fixes contract deltas in the merged UI', () => {
   it('bakery lucky try: the new refusals (needs_repay, month_full, at_top, overdue) read as refusals with the existing words, never a charge', async () => {
      for (const reason of ['needs_repay', 'month_full', 'at_top', 'overdue'] as const) {
         const r = await createPandesalApi(fake({ bakery_trade: { ok: false, reason } })).trade(
            'lucky',
            '00000000-0000-4000-8000-000000000001'
         );
         expect(r).toMatchObject({ ok: false, reason });
         const words = refusalSay('en', reason, null);
         expect(words.length).toBeGreaterThan(0);
         expect(words).not.toBe(refusalSay('en', 'error' as never, null));
      }
   });
   it('claim_pandesal may answer not_now (the reward waits): read as that reason', async () => {
      expect(await createPandesalApi(fake({ claim_pandesal: { ok: false, reason: 'not_now' } })).claimPandesal('c1')).toEqual({
         ok: false,
         reason: 'not_now'
      });
   });
   it('lesson_answer: only passed / luck / tries left', async () => {
      const r = await createPandesalApi(
         fake({ lesson_answer: { ok: true, passed: false, luck: 1, tries_left: 1, results: [true, false, true] } })
      ).lessonAnswer('a', [0, 1, 2]);
      expect(r).toEqual({ ok: true, passed: false, luck: 1, triesLeft: 1 });
   });
   it('a Moo-Spin prize claim carries its spin id (my_pandesal().claims[].spin_id)', async () => {
      const s = await createPandesalApi(
         fake({
            my_pandesal: {
               ok: true,
               earned: 5,
               to_spend: 5,
               claims: [
                  { id: 'c1', kind: 'spin_prize', amount: 25, created_at: '2026-12-10T00:00:00Z', spin_id: 'spin-1' },
                  { id: 'c2', kind: 'streak_3', amount: 15, created_at: '2026-12-10T00:00:00Z', spin_id: 'x' }
               ],
               claims_total: 40,
               on: {}
            }
         })
      ).summary();
      expect(s?.claims[0]).toMatchObject({ id: 'c1', spinId: 'spin-1' });
      expect(s?.claims[1]).not.toHaveProperty('spinId');
   });
   it('events: at most 500 bytes are sent (the server keeps no more); past its caps it answers ok', async () => {
      expect(PANDESAL_EVENT_MAX).toBe(500);
      expect(TANSAN_EVENT_MAX).toBe(500);
      const calls: Array<{ fn: string; args?: Record<string, unknown> }> = [];
      const api = createPandesalApi(fake({ screen_event: { ok: true } }, calls));
      api.event('bakery_view', { view: 'shelf' });
      api.event('bakery_view', { view: 'x'.repeat(600) });
      await new Promise((r) => setTimeout(r, 0));
      await vi.waitFor(() => expect(calls.filter((c) => c.fn === 'screen_event')).toHaveLength(1));
      const t: Array<{ fn: string; args?: Record<string, unknown> }> = [];
      const tansan = createTansanApi(fake({ tansan_event: { ok: true } }, t));
      tansan.event('peel', { cap: 'c', how: 'tap', result: 'small' });
      tansan.event('peel', { cap: 'x'.repeat(600) });
      await vi.waitFor(() => expect(t.filter((c) => c.fn === 'tansan_event')).toHaveLength(1));
      expect(t[0].args).toEqual({ p: { cap: 'c', how: 'tap', result: 'small', kind: 'peel' } });
   });
   it('game_board: rows are [] before the first finish of the day (no characters); the board still reads', () => {
      const b = parseBoard({ ok: true, rows: [], your_best: null, plays_left: 3 }, 'munch');
      expect(b).toMatchObject({ rows: [], playsLeft: 3 });
   });
});
