// The surprise video questions on the phone: the question only shows once the camera runs, and nobody gets stuck.
import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as VideoQuestionsModule from '@/lib/videoQuestions';
import { afterHeard, clipTypeOf, heardNothing, parseMyVideoQuestions, videosDue } from '@/lib/videoQuestions';

const server = vi.hoisted(() => ({
   start: vi.fn(),
   show: vi.fn(),
   send: vi.fn(),
   typed: vi.fn(),
   hear: vi.fn()
}));
const cam = vi.hoisted(() => ({
   can: true,
   hook: null as null | { set: (s: Record<string, unknown>) => void },
   start: vi.fn()
}));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));
vi.mock('@/lib/videoQuestions', async (original) => ({
   ...(await original<typeof VideoQuestionsModule>()),
   startVideoQuestions: server.start,
   showVideoQuestion: server.show,
   sendVideoAnswer: server.send,
   sendTypedAnswer: server.typed,
   hearVideoAnswer: server.hear
}));
vi.mock('@/app/screen/intake/interviewCards/useClip', async () => {
   const React = await import('react');
   const ready = { phase: 'ready', seconds: 0, reason: null, clip: null, live: null };
   return {
      browserHint: () => 'test',
      canRecordHere: () => cam.can,
      useClip: () => {
         const [s, set] = React.useState<Record<string, unknown>>(ready);
         cam.hook = { set: (next) => set((p) => ({ ...p, ...next })) };
         return {
            ...s,
            start: () => {
               cam.start();
               set({ ...ready, phase: 'rec' });
            },
            stop: () => set({ ...ready, phase: 'preview', clip: { blob: new Blob(['x'], { type: 'video/mp4' }), seconds: 12, voiced: 9 } }),
            reset: () => set(ready),
            fromFile: (f: File) => set({ ...ready, phase: 'preview', clip: { blob: f, seconds: 0 } }),
            fail: (reason: string) => set({ ...ready, phase: 'fail', reason })
         };
      }
   };
});

const { default: VideoAnswersStep } = await import('@/views/dashboard/components/VideoAnswersStep');

const Q = (n: number) => ({ en: `Question text ${n}`, fil: `Tanong ${n}` });
let box: HTMLDivElement;
let root: Root;
const done = vi.fn();
const text = () => box.textContent ?? '';
const button = (label: RegExp) => [...box.querySelectorAll('button')].find((b) => label.test(b.textContent ?? ''));
const tap = async (label: RegExp) => {
   const b = button(label);
   if (!b) throw new Error(`no button ${label} in: ${text()}`);
   await act(async () => b.click());
};
const open = async (language: 'en' | 'fil' = 'en') => {
   await act(async () => root.render(createElement(VideoAnswersStep, { language, context: 'loan', onDone: done })));
};
const speak = async (seconds = 12) => act(async () => cam.hook?.set({ seconds }));

beforeEach(() => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   cam.can = true;
   for (const f of [...Object.values(server), cam.start, done]) f.mockReset();
   server.start.mockResolvedValue({ set: 's', total: 3, next: 1 });
   server.show.mockImplementation((_s: string, n: number) => Promise.resolve(Q(n)));
   box = document.createElement('div');
   document.body.append(box);
   root = createRoot(box);
});
afterEach(async () => {
   await act(async () => root.unmount());
   box.remove();
});

describe('the surprise video questions on the phone', () => {
   it('keeps the question hidden until the camera runs, then goes through all three', async () => {
      server.send
         .mockResolvedValueOnce({ ok: true, done: false, next: 2 })
         .mockResolvedValueOnce({ ok: true, done: false, next: 3 })
         .mockResolvedValueOnce({ ok: true, done: true, next: null });
      await open();
      expect(text()).toContain('Question 1 of 3');
      expect(text()).not.toContain('Question text');
      expect(server.show).not.toHaveBeenCalled();
      for (const n of [1, 2, 3]) {
         await tap(/Start recording/);
         expect(server.show).toHaveBeenLastCalledWith('s', n);
         expect(text()).toContain(`Question text ${n}`);
         await speak();
         await tap(/^Done$/);
         await tap(/^Send$/);
         expect(server.send.mock.calls[n - 1][0]).toEqual({ set: 's', n });
         expect(text()).not.toContain(`Question text ${n}`);
      }
      expect(text()).toContain('Thank you!');
      expect(done).not.toHaveBeenCalled();
      await tap(/Continue/);
      expect(done).toHaveBeenCalledWith(true);
   });

   it('in Filipino', async () => {
      await open('fil');
      expect(text()).toContain('Tanong 1 sa 3');
      await tap(/Simulan/);
      expect(text()).toContain('Tanong 1');
   });

   it('carries on when the server says off, or does not answer', async () => {
      for (const reply of ['off', null]) {
         done.mockReset();
         server.start.mockResolvedValue(reply);
         await act(async () => root.unmount());
         root = createRoot(box);
         await open();
         expect(done).toHaveBeenCalledWith(false);
      }
   });

   it('one "record again", and never an empty clip', async () => {
      await open();
      await tap(/Start recording/);
      await speak(1);
      await tap(/^Done$/);
      expect(text()).toContain('Say a little more');
      await speak(12);
      await tap(/Say a little more|^Done$/);
      await tap(/Record again/);
      await speak();
      await tap(/^Done$/);
      expect(button(/Record again/)).toBeUndefined();
      expect(button(/^Send$/)).toBeDefined();
   });

   it('a silent clip is recorded again without using up the retake', async () => {
      await open();
      await tap(/Start recording/);
      await act(async () => cam.hook?.set({ phase: 'preview', clip: { blob: new Blob(['x']), seconds: 12, voiced: 0.2 } }));
      expect(text()).toContain('could not hear you');
      expect(button(/^Send$/)).toBeUndefined();
      await tap(/Record again/);
      await speak();
      await tap(/^Done$/);
      expect(button(/Record again/)).toBeDefined();
   });

   it('the sound check: a clip with no words is not sent; record again, then it goes', async () => {
      server.start.mockResolvedValue({ set: 's', total: 3, next: 1, hear: true });
      server.hear.mockResolvedValueOnce('none').mockResolvedValueOnce('ok');
      server.send.mockResolvedValue({ ok: true, done: false, next: 2 });
      await open();
      await tap(/Start recording/);
      await speak();
      await tap(/^Done$/);
      await tap(/^Send$/);
      expect(text()).toContain('could not hear you');
      expect(server.send).not.toHaveBeenCalled();
      // Asked by us: their one "record again" is still there afterwards.
      await tap(/Record again/);
      await speak();
      await tap(/^Done$/);
      expect(button(/Record again/)).toBeDefined();
      await tap(/^Send$/);
      expect(server.send).toHaveBeenCalledTimes(1);
   });

   it('the sound check: words that can not be made out are asked for once, the second clip is sent', async () => {
      server.start.mockResolvedValue({ set: 's', total: 3, next: 1, hear: true });
      server.hear.mockResolvedValue('hard');
      server.send.mockResolvedValue({ ok: true, done: false, next: 2 });
      await open();
      await tap(/Start recording/);
      await speak();
      await tap(/^Done$/);
      await tap(/^Send$/);
      expect(text()).toContain('but not clearly');
      await tap(/Record again/);
      await speak();
      await tap(/^Done$/);
      await tap(/^Send$/);
      expect(server.send).toHaveBeenCalledTimes(1);
   });

   it('the sound check is off (or the server is older): nothing is listened to, the clip is sent as before', async () => {
      server.send.mockResolvedValue({ ok: true, done: false, next: 2 });
      await open();
      await tap(/Start recording/);
      await speak();
      await tap(/^Done$/);
      await tap(/^Send$/);
      expect(server.hear).not.toHaveBeenCalled();
      expect(server.send).toHaveBeenCalledTimes(1);
   });

   it('what the sound check leads to', () => {
      const fresh = { none: 0, hard: 0 };
      expect([afterHeard('ok', fresh), afterHeard('skip', fresh), afterHeard('few', fresh)]).toEqual(['send', 'send', 'send']);
      expect([afterHeard('none', fresh), afterHeard('none', { none: 1, hard: 0 }), afterHeard('none', { none: 2, hard: 0 })]).toEqual([
         'none',
         'none',
         'send'
      ]);
      // Unclear is asked once, and never after any other "record again" on this question.
      expect([afterHeard('hard', fresh), afterHeard('hard', { none: 0, hard: 1 }), afterHeard('hard', { none: 1, hard: 0 })]).toEqual([
         'hard',
         'send',
         'send'
      ]);
   });

   it('no signal while the camera runs: says so, and they try again', async () => {
      server.show.mockResolvedValueOnce(null);
      await open();
      await tap(/Start recording/);
      expect(text()).toContain('No signal');
      await tap(/Start recording/);
      expect(text()).toContain('Question text 1');
   });

   it('a clip that does not send is kept and sent again; after two tries they may type', async () => {
      server.send.mockResolvedValue({ ok: false, error: 'failed' });
      await open();
      await tap(/Start recording/);
      await speak();
      await tap(/^Done$/);
      await tap(/^Send$/);
      expect(text()).toContain('did not send');
      expect(button(/Type my answer/)).toBeUndefined();
      await tap(/Send again/);
      expect(server.send.mock.calls[0][1].blob).toBe(server.send.mock.calls[1][1].blob);
      expect(button(/Type my answer/)).toBeDefined();
   });

   it('the camera is blocked: try again, their camera app, or typing', async () => {
      server.typed.mockResolvedValue({ ok: true, done: false, next: 2 });
      await open();
      await tap(/Start recording/);
      await act(async () => cam.hook?.set({ phase: 'fail', reason: 'denied', clip: null }));
      expect(text()).toContain('allow the camera');
      expect(button(/Try again/)).toBeDefined();
      expect(button(/camera app/)).toBeDefined();
      await tap(/Type my answer/);
      expect(text()).toContain('Question text 1');
      const area = box.querySelector('textarea') as HTMLTextAreaElement;
      await act(async () => {
         Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(area, 'My brother sent it for food');
         area.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await tap(/^Send$/);
      expect(server.typed).toHaveBeenCalledWith({ set: 's', n: 1 }, 'My brother sent it for food');
      expect(text()).toContain('Question 2 of 3');
   });

   it('a browser that cannot record opens the phone’s camera app, with the question on screen', async () => {
      cam.can = false;
      server.send.mockResolvedValue({ ok: false, error: 'too_big' });
      await open();
      await tap(/Start recording/);
      expect(cam.start).not.toHaveBeenCalled();
      expect(text()).not.toContain('Question text');
      await tap(/Show my question/);
      expect(text()).toContain('Question text 1');
      const input = box.querySelector('input[type=file]') as HTMLInputElement;
      expect(input.getAttribute('capture')).toBe('user');
      const file = new File(['x'], 'a.mov', { type: 'video/quicktime' });
      await act(async () => {
         Object.defineProperty(input, 'files', { value: [file], configurable: true });
         input.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await tap(/^Send$/);
      expect(server.send.mock.calls[0][1]).toMatchObject({ blob: file, via: 'camera' });
      expect(text()).toContain('too long');
   });

   it('answered in another tab: picks up where the server is', async () => {
      server.show.mockResolvedValueOnce('moved');
      server.start.mockResolvedValueOnce({ set: 's', total: 3, next: 1 }).mockResolvedValueOnce({ set: 's', total: 3, next: 3 });
      await open();
      await tap(/Start recording/);
      expect(text()).toContain('Question 3 of 3');
   });
});

describe('the small rules', () => {
   it('anything unexpected from the server is "off"', () => {
      for (const raw of [
         null,
         undefined,
         'x',
         {},
         { on: 'true' },
         { on: true },
         { on: true, state: 'weird' },
         { on: false, state: 'open' }
      ])
         expect(videosDue(parseMyVideoQuestions(raw))).toBe(false);
      expect(videosDue(parseMyVideoQuestions({ on: true, state: 'done' }))).toBe(false);
      for (const state of ['none', 'open']) expect(videosDue(parseMyVideoQuestions({ on: true, state }))).toBe(true);
   });
   it('a two-second answer is an answer; not measured is never silent', () => {
      expect(heardNothing(2)).toBe(false);
      expect(heardNothing(0.4)).toBe(true);
      expect(heardNothing(null)).toBe(false);
      expect(heardNothing(undefined)).toBe(false);
   });
   it('file types', () => {
      expect(clipTypeOf('video/webm;codecs=vp8,opus')).toEqual({ mime: 'video/webm', ext: 'webm' });
      expect(clipTypeOf('video/quicktime').ext).toBe('mov');
      expect(clipTypeOf('')).toEqual({ mime: 'video/mp4', ext: 'mp4' });
   });
});
