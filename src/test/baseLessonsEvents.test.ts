import { describe, expect, it } from 'vitest';

import { buildBaseLessonEvent, deviceHint, MAX_PANELS, MAX_WRONG } from '@/views/baseLessons/events';
import type { BaseEventPayload } from '@/views/baseLessons/events';
import { createRecorder } from '@/views/baseLessons/recorder';

const ID = '1b4e28ba-2fa1-11d2-883f-0016d3cca427';

describe('buildBaseLessonEvent', () => {
   it('start carries only who / where / which app', () => {
      expect(buildBaseLessonEvent({ action: 'start', kind: 'pinball', where: 'cashout', app: 'PDAX', lang: 'fil', device: 'android_messenger' })).toEqual({
         action: 'start',
         kind: 'pinball',
         where: 'cashout',
         app: 'PDAX',
         replay: false,
         lang: 'fil',
         device: 'android_messenger'
      });
   });
   it('finish carries everything measured, cleaned', () => {
      const p = buildBaseLessonEvent({
         action: 'finish',
         attemptId: ID,
         kind: 'lesson',
         where: 'repay',
         app: 'GCrypto',
         lang: 'en',
         seconds: 12.345,
         log: {
            wrong: [{ net: 'Worldchain', at: 'q1' }, { net: "x'; drop table--", at: 'q<2>' }],
            answers: [{ q: 1, pick: 'Base', ok: true }],
            checkTries: 2,
            readAgain: 1,
            panels: [{ i: 0, ms: 3210.7 }],
            tapVersion: true
         }
      });
      expect(p).toMatchObject({
         action: 'finish',
         attempt_id: ID,
         seconds: 12.3,
         wrong: [
            { net: 'Worldchain', at: 'q1' },
            { net: 'xdroptable', at: 'q2' }
         ],
         answers: [{ q: 1, pick: 'Base', ok: true }],
         check_tries: 2,
         read_again: 1,
         panels: [{ i: 0, ms: 3211 }],
         tap_version: true
      });
   });
   it('caps lists and numbers to what the server accepts', () => {
      const p = buildBaseLessonEvent({
         action: 'finish',
         kind: 'pinball',
         where: 'cashout',
         lang: 'en',
         seconds: 1e9,
         log: {
            wrong: Array.from({ length: 90 }, () => ({ net: 'Solana', at: 'lane' })),
            panels: Array.from({ length: 30 }, (_, i) => ({ i, ms: 1e12 }))
         }
      });
      expect(p.wrong).toHaveLength(MAX_WRONG);
      expect(p.panels).toHaveLength(MAX_PANELS);
      expect(p.seconds).toBe(86400);
      expect(p.panels?.every((x) => x.i <= 20 && x.ms <= 3_600_000)).toBe(true);
   });
   it('drops a bad attempt id, an unknown app and an unknown language', () => {
      const p = buildBaseLessonEvent({ action: 'abandon', attemptId: 'nope', kind: 'basket', where: 'repay', app: 'Binance' as never, lang: 'id' as never });
      expect(p.attempt_id).toBeUndefined();
      expect(p.app).toBeNull();
      expect(p.lang).toBe('en');
   });
   it('a serialised payload stays far under the 8 KB server cap even when full', () => {
      const p = buildBaseLessonEvent({
         action: 'finish',
         attemptId: ID,
         kind: 'lesson',
         where: 'cashout',
         lang: 'fil',
         device: 'x'.repeat(200),
         seconds: 99,
         log: {
            wrong: Array.from({ length: 99 }, () => ({ net: 'A'.repeat(99), at: 'B'.repeat(99) })),
            answers: Array.from({ length: 99 }, () => ({ q: 3, pick: 'C'.repeat(99), ok: false })),
            panels: Array.from({ length: 99 }, (_, i) => ({ i, ms: 5 })),
            checkTries: 9999,
            readAgain: 9999
         }
      });
      expect(new TextEncoder().encode(JSON.stringify(p)).length).toBeLessThan(8192);
      expect(p.device).toHaveLength(40);
   });
});

describe('deviceHint', () => {
   it('names the OS and the in-app browser, nothing identifying', () => {
      expect(deviceHint('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) [FBAN/FBIOS;FBAV/450.0;FBOP/5]')).toBe('ios_fb');
      expect(deviceHint('Mozilla/5.0 (Linux; Android 14) [FB_IAB/Orca-Android;FBAV/440.0]')).toBe('android_messenger');
      expect(deviceHint('Mozilla/5.0 (Linux; Android 13) musical_ly_2023')).toBe('android_tiktok');
      expect(deviceHint('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Chrome/130')).toBe('desktop');
      expect(deviceHint(undefined)).toBe('desktop');
   });
});

describe('createRecorder', () => {
   const setup = (startResult: string | null | 'throw') => {
      const sent: BaseEventPayload[] = [];
      let t = 1000;
      const rec = createRecorder({
         kind: 'lesson',
         where: 'cashout',
         app: null,
         lang: 'en',
         ua: 'Android',
         now: () => t,
         send: async (p) => {
            sent.push(p);
            if (p.action === 'start') {
               if (startResult === 'throw') throw new Error('offline');
               return startResult;
            }
            return null;
         }
      });
      return { rec, sent, advance: (ms: number) => (t += ms) };
   };
   it('start, then one finish with the attempt id and everything counted', async () => {
      const { rec, sent, advance } = setup(ID);
      rec.start();
      rec.setApp('PDAX');
      rec.wrong('Worldchain', 'q1');
      rec.answer(1, 'Worldchain', false);
      rec.answer(1, 'Base', true);
      rec.checkTry();
      rec.panel(0, 2500);
      advance(31_400);
      rec.finish();
      rec.finish();
      rec.abandon();
      await new Promise((r) => setTimeout(r, 0));
      expect(sent.map((p) => p.action)).toEqual(['start', 'finish']);
      expect(sent[1]).toMatchObject({ attempt_id: ID, app: 'PDAX', seconds: 31.4, check_tries: 1, device: 'android' });
      expect(sent[1].wrong).toEqual([{ net: 'Worldchain', at: 'q1' }]);
      expect(rec.wrongCount()).toBe(1);
   });
   it('a start that failed (offline) still lets the finish go out, without an id', async () => {
      const { rec, sent } = setup('throw');
      rec.start();
      rec.abandon();
      await new Promise((r) => setTimeout(r, 0));
      expect(sent.map((p) => p.action)).toEqual(['start', 'abandon']);
      expect(sent[1].attempt_id).toBeUndefined();
   });
   it('a replay is marked replay', async () => {
      const sent: BaseEventPayload[] = [];
      const rec = createRecorder({ kind: 'basket', where: 'play', app: null, replay: true, lang: 'fil', send: async (p) => (sent.push(p), null) });
      rec.start();
      rec.finish();
      await new Promise((r) => setTimeout(r, 0));
      expect(sent.every((p) => p.replay && p.where === 'play' && p.lang === 'fil')).toBe(true);
   });
});
