// The interview cards render each of their states (jsdom; reduced motion so lines are complete at once), the
// retake limit, the video fallbacks in order, the two new help asks end to end through InterviewFlow (mocked
// API), and that with the interview off nothing of this mounts.
import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import IntakeFlow from '@/app/screen/intake/IntakeFlow';
import {
   AlmostCard,
   AltChooser,
   AskCard,
   Ending,
   HistoryCard,
   LaterCard,
   LIVE_START_MS,
   LiveCam,
   Playback,
   ResumeCard,
   VideoCard,
   type VideoOut
} from '@/app/screen/intake/interviewCards/cards';
import InterviewFlow from '@/app/screen/intake/InterviewFlow';

const api = vi.hoisted(() => ({
   startInterview: vi.fn(),
   saveStep: vi.fn(async () => true),
   classifySaved: vi.fn(async () => ({ failed: true })),
   readSavedVideo: vi.fn(async () => null),
   followWording: vi.fn(async () => null),
   finishInterview: vi.fn(async () => undefined),
   helpTurn: vi.fn(),
   uploadInterviewClip: vi.fn(async () => `${'a'.repeat(32)}/interview-x-1.mp4`)
}));
const files = vi.hoisted(() => ({
   uploadIntakeFiles: vi.fn(async (_t: string, card: string, f: File[]) =>
      f.map((x, i) => ({ path: `${'a'.repeat(32)}/intake-${card}-${i}.jpg`, name: x.name, mime: x.type, size: x.size }))
   ),
   readIntakeCard: vi.fn(async () => ({
      path: '',
      status: 'read',
      readable: true,
      doc_type: 'receipt',
      monthly_php: null,
      period_days: null,
      currency: 'PHP',
      warnings: []
   })),
   saveIntakeCard: vi.fn()
}));
const family = vi.hoisted(() => ({
   said: null as { kids: number | null; others: number | null } | null | undefined,
   change: vi.fn(async (_: { kids: number; others: number }) => true)
}));
vi.mock('@/lib/earlierAnswers', async (real) => {
   const { useState } = await import('react');
   return {
      ...(await real<object>()),
      changeFamily: family.change,
      useMyFamily: () => {
         const [mine, set] = useState(family.said);
         return { family: mine, set };
      }
   };
});
vi.mock('@/lib/intake/interviewApi', () => api);
vi.mock('@/lib/intake/api', () => ({ ...files, READ_TIMEOUT_MS: 20_000 }));
vi.mock('@/lib/analytics/prescreenSteps', () => ({ trackPrescreenStep: vi.fn() }));
vi.mock('@/components/support/MessengerChatButton', () => ({
   messengerSupportLinkProps: () => ({ href: '#m', onClick: () => undefined })
}));

let container: HTMLDivElement;
let root: Root;
const mount = async (el: ReactElement) => {
   await act(async () => root.render(el));
};
const $ = (s: string) => container.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => Array.from(container.querySelectorAll(s)) as HTMLElement[];
const text = () => container.textContent ?? '';
const click = async (el: HTMLElement | null) => {
   if (!el) throw new Error('nothing to click');
   await act(async () => el.click());
};
const byText = (t: string | RegExp) =>
   $$('button').find((b) => (typeof t === 'string' ? b.textContent === t : t.test(b.textContent ?? ''))) ?? null;
const typeInto = async (el: HTMLInputElement, value: string) => {
   await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
   });
};
const addFiles = async (input: HTMLInputElement, list: File[]) => {
   await act(async () => {
      Object.defineProperty(input, 'files', { value: list, configurable: true });
      input.dispatchEvent(new Event('change', { bubbles: true }));
   });
};
const settle = async (ms = 50) => {
   await act(async () => {
      await new Promise((r) => setTimeout(r, ms));
   });
};
const png = (n = 'p.png') => new File(['x'], n, { type: 'image/png' });

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   window.scrollTo = (() => undefined) as typeof window.scrollTo;
   // Reduced motion: every line is complete at once (and "said" right away).
   window.matchMedia = ((q: string) => ({
      matches: /reduce/.test(q),
      media: q,
      addEventListener() {},
      removeEventListener() {}
   })) as unknown as typeof window.matchMedia;
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   vi.clearAllMocks();
});

describe('AskCard', () => {
   it('answers rise only once she has spoken; a tap selects, the purple Next confirms; or typed', async () => {
      const onNext = vi.fn();
      const options = [
         { id: 'd1530', label: '15th and 30th' },
         { id: 'day', label: 'Every day' }
      ];
      await mount(h(AskCard, { lang: 'en', said: false, options, allowType: true, onNext }));
      // They take their room from the start (the picture above never jumps), but nobody sees, hears or taps them yet.
      expect($$('.opt')).toHaveLength(2);
      expect($('.keep')?.getAttribute('data-wait')).toBe('1');
      expect($('.keep')?.hasAttribute('inert')).toBe(true);
      await mount(h(AskCard, { lang: 'en', said: true, options, allowType: true, onNext }));
      expect($$('.opt')).toHaveLength(2);
      expect([$('.keep')?.hasAttribute('data-wait'), $('.keep')?.hasAttribute('inert')]).toEqual([false, false]);
      const main = $('[data-main]') as HTMLButtonElement;
      // Never grey: a tap too early says what to do (stepsNobodyWalked.test.ts).
      expect(main.disabled).toBe(false);
      await click($('.opt[data-id=day]'));
      expect($('.opt[data-id=day]')?.getAttribute('aria-pressed')).toBe('true');
      expect(main.disabled).toBe(false);
      await click(main);
      expect(onNext).toHaveBeenCalledWith({ id: 'day' });
      await click(byText('Type it instead'));
      expect($$('.opt')).toHaveLength(0);
      await typeInto($('input.field') as HTMLInputElement, 'tuwing sahod');
      await click($('[data-main]'));
      expect(onNext).toHaveBeenLastCalledWith({ text: 'tuwing sahod' });
      expect($$('[data-main]')).toHaveLength(1);
   });
});

// A stand-in recorder: records nothing real; stop() hands back a small clip.
class FakeRecorder {
   static isTypeSupported = (t: string) => t === 'video/mp4';
   state = 'inactive';
   ondataavailable: ((e: { data: Blob }) => void) | null = null;
   onstop: (() => void) | null = null;
   onerror: (() => void) | null = null;
   start() {
      this.state = 'recording';
   }
   stop() {
      this.state = 'inactive';
      this.ondataavailable?.({ data: new Blob(['v'], { type: 'video/mp4' }) });
      this.onstop?.();
   }
}
describe('VideoCard / ShowMeCard', () => {
   let gum: ReturnType<typeof vi.fn>;
   let now = 0;
   beforeEach(() => {
      now = 0;
      vi.spyOn(performance, 'now').mockImplementation(() => now);
      (window as unknown as { MediaRecorder: unknown }).MediaRecorder = FakeRecorder;
      gum = vi.fn(async () => ({ getTracks: () => [{ stop() {} }] }));
      Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: gum }, configurable: true });
      // jsdom has no media playback: a live view that has frames, and object URLs for the clip.
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
      Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { get: () => 4, configurable: true });
      URL.createObjectURL = (() => 'blob:clip') as typeof URL.createObjectURL;
      URL.revokeObjectURL = (() => undefined) as typeof URL.revokeObjectURL;
   });
   const node = (stages: unknown[]) => (stages.at(-1) as { vfNode?: { type?: unknown; props?: Record<string, unknown> } }).vfNode;
   const card = (over: Record<string, unknown> = {}) => {
      const out: VideoOut[] = [];
      const stages: unknown[] = [];
      const el = h(VideoCard, {
         lang: 'en',
         said: true,
         question: 'Tell me about a normal work day.',
         show: false,
         maxSeconds: 45,
         used: 0,
         typeAllowed: false,
         stage: (s) => stages.push(s),
         onOut: (o) => out.push(o),
         ...over
      });
      return { el, out, stages };
   };
   const lastLine = (stages: unknown[]) => (stages.at(-1) as { lines?: Array<{ text: string }> }).lines?.[0]?.text;
   const tick = async (secs: number) => {
      now += secs * 1000;
      await settle(260);
   };

   it('"I can’t record this": the reasons, the answer to the one tapped, back to the record button; no skip', async () => {
      const c = card({ show: true, needed: true });
      await mount(c.el);
      expect(text()).toContain('We need this video.');
      await click(byText('I can’t record this'));
      expect(lastLine(c.stages)).toMatch(/We need this video/);
      expect($$('.opt')).toHaveLength(6);
      expect($('.recb')).toBeNull();
      await click($('.opt[data-id=not_allowed]'));
      expect(lastLine(c.stages)).toMatch(/company ID/);
      expect(c.out).toEqual([{ kind: 'event', name: 'interview:video_excuse', data: { excuse: 'not_allowed', how: 'tapped', worked: false } }]);
      expect($$('button').map((b) => b.textContent)).toEqual(['Okay, I’ll record', 'It’s something else']);
      await click(byText('Okay, I’ll record'));
      expect($('.recb')).not.toBeNull();
      expect(c.stages.at(-1)).not.toHaveProperty('lines');
   });
   it('a video that is not required has no such link', async () => {
      await mount(card().el);
      expect(byText('I can’t record this')).toBeNull();
   });
   it('an excuse typed as the answer comes back twice, then goes through; a real answer goes at once', async () => {
      const c = card({ needed: true, notHeard: 'type' });
      await mount(c.el);
      const put = async (v: string) => {
         const field = $('textarea, input.field') as HTMLTextAreaElement | HTMLInputElement;
         const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
         await act(async () => {
            Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(field, v);
            field.dispatchEvent(new Event('input', { bubbles: true }));
         });
      };
      const typed = () => c.out.filter((o) => o.kind === 'type');
      await put('my phone camera is broken');
      await click($('[data-main]'));
      expect(typed()).toHaveLength(0);
      expect($('[role=alert]')?.textContent).toContain('We can’t go on without your answer');
      await click($('[data-main]'));
      expect(typed()).toHaveLength(0);
      await click($('[data-main]'));
      expect(typed()).toEqual([{ kind: 'type', text: 'my phone camera is broken' }]);
      await put('I sell fish at the market, paid every day');
      await click($('[data-main]'));
      expect(typed()).toHaveLength(2);
   });

   it('ready → rec (the camera is asked only on the tap) → too early → preview → Retake → last one: no Retake → sent', async () => {
      const c = card();
      await mount(c.el);
      expect(gum).not.toHaveBeenCalled();
      expect($('.recb')).not.toBeNull();
      expect(text()).toContain('15 to 45 seconds');
      await click($('.recb'));
      await settle();
      expect(gum).toHaveBeenCalledTimes(1);
      // The front camera for a talking answer; the live view shows on the stage (mirrored, muted).
      expect(gum.mock.calls[0][0]).toMatchObject({ video: { facingMode: 'user' }, audio: expect.anything() });
      expect(node(c.stages)?.type).toBe(LiveCam);
      expect(node(c.stages)?.props).toMatchObject({ mirror: true });
      expect($('.recb.on')).not.toBeNull();
      // A tap before 15 s: "A little more. At least 15 seconds."
      await tick(5);
      await click($('.recb'));
      expect(lastLine(c.stages)).toBe('A little more. At least 15 seconds.');
      expect($('.recb.on')).not.toBeNull();
      await tick(11);
      await click($('.recb'));
      expect(lastLine(c.stages)).toBe('Nice! Want to send this one?');
      // The clip can be played back before Send / Retake.
      expect(node(c.stages)?.type).toBe(Playback);
      expect(node(c.stages)?.props).toMatchObject({ url: 'blob:clip' });
      expect(byText('Send')).not.toBeNull();
      expect(byText('Retake')).not.toBeNull();
      await click(byText('Retake'));
      await click($('.recb'));
      await settle();
      await tick(20);
      await click($('.recb'));
      // The second recording is the last one (2 per video question): no Retake, the answer in hand is sent.
      expect(byText('Retake')).toBeNull();
      expect(lastLine(c.stages)).toBe('Nice! This one is good to send.');
      await click(byText('Send'));
      expect(c.out.at(-1)).toMatchObject({ kind: 'clip', retakes: 1, attempts: 2 });
   });
   it('at the limit it stops by itself (30 s for "show me"); the five icons and the sentence to say', async () => {
      const c = card({ show: true, maxSeconds: 30 });
      await mount(c.el);
      expect($$('.icons figure')).toHaveLength(5);
      expect(text()).toContain('“This is where I work.”');
      await click($('.recb'));
      await settle();
      // "Show me": the back camera, not mirrored.
      expect(gum.mock.calls[0][0]).toMatchObject({ video: { facingMode: 'environment' } });
      expect(node(c.stages)?.props).toMatchObject({ mirror: false });
      await tick(31);
      expect($('.recb')).toBeNull();
      expect(byText('Send')).not.toBeNull();
   });
   it('in a normal browser (not an app\'s): no "Open in Chrome", Type instead is offered', async () => {
      const ua = navigator.userAgent;
      for (const plain of [
         'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
         'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
      ]) {
         Object.defineProperty(navigator, 'userAgent', { value: plain, configurable: true });
         gum.mockRejectedValueOnce(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
         await act(async () => root.unmount());
         root = createRoot(container);
         await mount(card().el);
         await click($('.recb'));
         await settle();
         const labels = $$('.ft button, .ft a').map((b) => b.textContent);
         expect(labels).not.toContain('Open in Chrome to record');
         expect(labels).toContain('Type instead');
      }
      Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });
   });
   it('a recording that did not work: Try again → camera app → Open in Chrome → Type instead, measured', async () => {
      gum.mockRejectedValueOnce(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
      // Inside Messenger's browser: the Chrome help is offered there.
      const ua0 = navigator.userAgent;
      Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Linux; Android 13; wv) [FB_IAB/MESSENGER;FBAV/470.0]', configurable: true });
      const c = card();
      await mount(c.el);
      await click($('.recb'));
      await settle();
      expect(lastLine(c.stages)).toBe('Oh no, that did not record. Not your fault!');
      const labels = $$('.ft button, .ft a').map((b) => b.textContent);
      expect(labels).toEqual(['Try again', 'Record with my camera app', 'Open in Chrome to record', 'Type instead']);
      expect(c.out.find((o) => o.kind === 'event')).toMatchObject({
         name: 'interview:video_fail',
         data: { reason: 'denied', attempts: 1 }
      });
      // The parent records that attempt and re-renders: the open card does not count it twice.
      const again = card({ used: 1 });
      await mount(again.el);
      expect(byText('Try again')).not.toBeNull();
      Object.assign(c, { out: again.out, stages: again.stages });
      expect($$('.ft a')).toHaveLength(0);
      const ua = navigator.userAgent;
      Object.defineProperty(navigator, 'userAgent', {
         value: 'Mozilla/5.0 (Linux; Android 13; wv) [FB_IAB/MESSENGER;FBAV/470.0]',
         configurable: true
      });
      await click(byText('Open in Chrome to record'));
      // The existing PickerHelp (Chrome link, the phone's own camera app).
      expect(text()).toMatch(/Open in Chrome to record \(you may need/);
      Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });
      await click(byText('Type instead'));
      await typeInto($('input.field') as HTMLInputElement, 'Cashier ako');
      await click($('[data-main]'));
      expect(c.out.at(-1)).toEqual({ kind: 'type', text: 'Cashier ako' });
      Object.defineProperty(navigator, 'userAgent', { value: ua0, configurable: true });
   });
   it('a live view that never shows a picture is a recording that did not work (the fallbacks follow)', async () => {
      Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { get: () => 0, configurable: true });
      const onFail = vi.fn();
      await mount(h(LiveCam, { stream: {} as MediaStream, mirror: true, onFail }));
      expect(($('video') as HTMLVideoElement).muted).toBe(true);
      await settle(LIVE_START_MS + 200);
      expect(onFail).toHaveBeenCalledTimes(1);
      Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { get: () => 4, configurable: true });
      const fine = vi.fn();
      await act(async () => root.unmount());
      root = createRoot(container);
      await mount(h(LiveCam, { stream: {} as MediaStream, mirror: false, onFail: fine }));
      await settle(LIVE_START_MS + 200);
      expect(fine).not.toHaveBeenCalled();
   }, 15_000);
   it('the "Open in Chrome" help says it in video words, and its camera button is not a second purple button', async () => {
      gum.mockRejectedValueOnce(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
      const ua = navigator.userAgent;
      Object.defineProperty(navigator, 'userAgent', {
         value: 'Mozilla/5.0 (Linux; Android 13; wv) [FB_IAB/MESSENGER;FBAV/470.0]',
         configurable: true
      });
      await mount(card().el);
      await click($('.recb'));
      await settle();
      await click(byText('Open in Chrome to record'));
      expect(text()).toContain('Can’t record here? Open in Chrome to record');
      expect(text()).toContain('Open in Chrome to record (you may need to sign in again)');
      expect(text()).not.toMatch(/photo/i);
      const cam = byText('🎥 Record with your phone’s camera') as HTMLElement;
      expect(cam.dataset.secondary).toBe('1');
      expect(cam.className).not.toMatch(/6b55f7/);
      expect($$('[data-main]')).toHaveLength(1);
      Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });
   });
   it('past the retake limit (one used before, this one failed): no "Try again", the other ways stay', async () => {
      gum.mockRejectedValueOnce(Object.assign(new Error('no'), { name: 'NotReadableError' }));
      const c = card({ used: 1 });
      await mount(c.el);
      await click($('.recb'));
      await settle();
      expect(byText('Try again')).toBeNull();
      expect(byText('Type instead')).not.toBeNull();
      // Both used up before this card: the record button is off; typing is offered (the engine allows it).
      await act(async () => root.unmount());
      root = createRoot(container);
      await mount(card({ used: 2, typeAllowed: true }).el);
      expect(($('.recb') as HTMLButtonElement).disabled).toBe(true);
      expect(byText('Type instead')).not.toBeNull();
   });
});

describe('HistoryCard, AltChooser, AlmostCard, LaterCard, ResumeCard, endings', () => {
   it('history: pages stack, "Send n pages" with a dashed "+ Add another page"', async () => {
      const onSend = vi.fn();
      const stage = vi.fn();
      await mount(h(HistoryCard, { lang: 'en', said: true, max: 6, stage, onSend }));
      expect(text()).toContain('No pages yet');
      expect($('[data-main]')?.textContent).toBe('Add a page');
      await addFiles($('[data-testid=file-input]') as HTMLInputElement, [png('1.png')]);
      expect($('[data-main]')?.textContent).toBe('Send 1 page');
      expect(stage).toHaveBeenLastCalledWith({ lines: [{ text: 'Nice! Now the next page.' }] });
      await addFiles($('[data-testid=file-input]') as HTMLInputElement, [png('2.png'), png('3.png'), png('4.png')]);
      expect($('[data-main]')?.textContent).toBe('Send 4 pages');
      expect(byText('+ Add another page')).not.toBeNull();
      expect(stage).toHaveBeenLastCalledWith({ lines: [{ text: 'That covers **30** days. Thank you!' }] });
      await click($('[data-main]'));
      expect(onSend.mock.calls[0][0]).toHaveLength(4);
   });
   it('other ways: the help table’s alternatives and "None of these"', async () => {
      const onPick = vi.fn();
      const onNone = vi.fn();
      await mount(h(AltChooser, { lang: 'en', said: true, item: 'bill', onPick, onNone }));
      expect($$('.opt').map((o) => o.dataset.id)).toEqual(['landlord', 'barangay', 'none']);
      await click($('.opt[data-id=none]'));
      await click($('[data-main]'));
      expect(onNone).toHaveBeenCalled();
   });
   it('almost there: one ask, "Add it now", another way, later; an explainable flag also takes words or a video', async () => {
      const onExplain = vi.fn();
      const onLater = vi.fn();
      await mount(
         h(AlmostCard, {
            lang: 'en',
            said: true,
            multiple: false,
            explain: true,
            hasAlt: true,
            onFiles: vi.fn(),
            onAlt: vi.fn(),
            onLater,
            onExplain
         })
      );
      expect($('[data-main]')?.textContent).toBe('Add it now');
      expect(text()).toContain('This helps us say yes.');
      await click(byText('Explain it in a few words instead'));
      expect(onExplain).toHaveBeenCalledWith('type');
      await click(byText('I’ll do it later'));
      expect(onLater).toHaveBeenCalled();
      expect(text()).not.toMatch(/\d+\s*\/\s*\d+|score|%/i);
   });
   it('later: the one Messenger reminder, word for word', async () => {
      await mount(h(LaterCard, { lang: 'fil', said: true, link: null, onOk: vi.fn() }));
      expect(text()).toContain('Isa pang makakatulong.');
      expect($('[data-main]')?.textContent).toBe('Okay, kita tayo ulit');
   });
   it('welcome back: done items ticked, open ones as circles', async () => {
      await mount(
         h(ResumeCard, {
            lang: 'en',
            said: true,
            items: [
               { label: 'Income proof', done: true },
               { label: 'Your answers', done: false },
               { label: 'One bill', done: false }
            ],
            onGo: vi.fn()
         })
      );
      expect($$('.need li').map((l) => l.className)).toEqual(['', 'now', 'todo']);
   });
   it('endings: not now with the date; the claim sign flips', async () => {
      await mount(
         h(Ending, {
            lang: 'en',
            said: true,
            kind: 'notnow',
            note: 'One bill at home would help.',
            date: 'December 30, 2026',
            onGo: vi.fn()
         })
      );
      expect(text()).toContain('You can try again on');
      expect(text()).toContain('December 30, 2026');
      const stage = vi.fn();
      await mount(h(Ending, { lang: 'en', said: true, kind: 'claim', amount: '10', stage, onGo: vi.fn() }));
      expect($('[data-main]')?.textContent).toBe('Claim $10');
      await click($('[data-main]'));
      expect(stage.mock.calls.at(-1)?.[0]).toMatchObject({
         hip: 'app-approved',
         lines: [{ text: 'It’s yours!' }]
      });
   });
});

// ── InterviewFlow with the mocked API ──
const TOKEN = 'a'.repeat(32);
const ANSWERS = {
   work: 'job',
   payday: 'd1530',
   worktime: { type: 'full', days: 6 },
   band: 'b20',
   proof: { files: [{ path: `${TOKEN}/intake-proof-1.jpg`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] },
   debts: { has: 'no', who: [], monthly: null, late: null }
};
const READS = {
   proof: {
      path: `${TOKEN}/intake-proof-1.jpg`,
      status: 'read',
      readable: true,
      doc_type: 'payslip',
      monthly_php: 22_400,
      period_days: 30,
      currency: 'PHP',
      warnings: []
   }
};
/** Every main question already answered (a second sitting): straight to the help rounds. */
const ANSWERED = [
   {
      seq: 1,
      qid: 'fact:proof_own',
      kind: 'fact',
      fact: 'proof_own',
      raw: null,
      option_id: 'mine_recent',
      ms: 1,
      video: false,
      retakes: null,
      pub: null
   },
   {
      seq: 2,
      qid: 'fact:household',
      kind: 'fact',
      fact: 'household',
      raw: null,
      option_id: 'few',
      ms: 1,
      video: false,
      retakes: null,
      pub: null
   }
];
const ask = (item: string, seq: number) => ({
   ok: true,
   done: false,
   item,
   alt: null,
   round: 1,
   text: `ask ${item}`,
   card: 'extra',
   multiple: false,
   options: [],
   seq,
   explain: true
});

describe('InterviewFlow', () => {
   it('off: nothing mounts, today’s flow goes on; the start call fails: "Try again", nothing skipped', async () => {
      api.startInterview.mockResolvedValueOnce({ on: false });
      const onDone = vi.fn();
      await mount(h(InterviewFlow, { token: TOKEN, locale: 'en', onDone }));
      await settle();
      expect(onDone).toHaveBeenCalledTimes(1);
      expect(container.innerHTML).toBe('');
      api.startInterview.mockResolvedValueOnce(null);
      const again = vi.fn();
      await mount(h(InterviewFlow, { token: TOKEN, locale: 'en', onDone: again, key: 2 }));
      await settle();
      expect(again).not.toHaveBeenCalled();
      expect($('.ivx')).toBeNull();
      expect(container.textContent).toContain('The next questions did not load.');
      expect(container.textContent).toContain('Try again');
   });
   it('prescreen_config.interview off: the income cards never mount it or call it', async () => {
      await mount(
         h(IntakeFlow, {
            token: TOKEN,
            boot: { answers: {}, reads: {} },
            locale: 'en',
            interview: false,
            onFinish: vi.fn(),
            onExitBack: vi.fn()
         })
      );
      await settle();
      expect(api.startInterview).not.toHaveBeenCalled();
      expect($('.ivx')).toBeNull();
   });
   describe('who lives on her money: asked at sign-up, said back here', () => {
      const line = () => $('[data-testid=dialogue] .line')?.getAttribute('aria-label') ?? '';
      const open = async (said: typeof family.said, locale = 'en') => {
         family.said = said;
         family.change.mockReset().mockResolvedValue(true);
         api.saveStep.mockClear();
         window.sessionStorage.clear();
         api.startInterview.mockResolvedValueOnce({ on: true, steps: ANSWERED.slice(0, 1), answers: ANSWERS, reads: READS });
         await mount(h(InterviewFlow, { token: TOKEN, locale, onDone: vi.fn(), key: String(Math.random()) }));
         await settle();
         if (/Welcome back|Nagbalik/.test(text())) await click($('[data-main]'));
         await settle();
      };
      const pick = (row: 'kids' | 'others', n: number) => click($$(`[data-testid=family-${row}] button`)[n]);
      const saved = (option: string) => expect.objectContaining({ qid: 'fact:household', option, raw: null });
      afterEach(() => {
         family.said = null;
      });

      it('her own numbers, and one tap says they are still right: nothing is saved twice', async () => {
         await open({ kids: 2, others: 1 });
         expect(line()).toBe('You told us: 2 kids and 1 other person. Still right?');
         expect($('.opt')).toBeNull();
         expect(api.saveStep).not.toHaveBeenCalled();
         await click(byText('Yes, still right'));
         await settle();
         expect(api.saveStep).toHaveBeenCalledWith(TOKEN, saved('many'));
         expect(family.change).not.toHaveBeenCalled();
      });
      it('"Change it": the two rows with her numbers on them; the new ones go to her account, then the interview follows them', async () => {
         await open({ kids: 2, others: 0 });
         expect(line()).toBe('You told us: 2 kids. Still right?');
         await click(byText('Change it'));
         await settle();
         expect(line()).toBe('Who do you support?');
         expect($('[data-testid=family-kids] [aria-pressed=true]')?.textContent).toBe('2');
         expect(text()).toContain('Partner, parents, siblings. Not counting kids.');
         await pick('kids', 0);
         await click(byText('Next'));
         await settle();
         expect(family.change).toHaveBeenCalledWith({ kids: 0, others: 0 });
         expect(api.saveStep).toHaveBeenCalledWith(TOKEN, saved('me'));
      });
      it('never asked: the two rows, and Next says what is missing', async () => {
         await open(null);
         expect(line()).toBe('Who do you support?');
         await pick('kids', 1);
         await click(byText('Next'));
         expect($('[data-testid=need-line]')?.textContent).toBe('Tap a number in both rows.');
         expect(api.saveStep).not.toHaveBeenCalled();
         await pick('others', 1);
         await click(byText('Next'));
         await settle();
         expect(family.change).toHaveBeenCalledWith({ kids: 1, others: 1 });
         expect(api.saveStep).toHaveBeenCalledWith(TOKEN, saved('few'));
      });
      it('no signal: her numbers are not lost, "Send it again" sends the same ones', async () => {
         await open({ kids: 0, others: 0 });
         expect(line()).toBe('You told us: only you. Still right?');
         await click(byText('Change it'));
         await settle();
         await pick('others', 5);
         family.change.mockResolvedValueOnce(false);
         await click(byText('Next'));
         await settle();
         expect(api.saveStep).not.toHaveBeenCalled();
         await click(byText('Send it again'));
         await settle();
         expect(family.change.mock.calls).toEqual([[{ kids: 0, others: 5 }], [{ kids: 0, others: 5 }]]);
         expect(api.saveStep).toHaveBeenCalledWith(TOKEN, saved('many'));
      });
      it('still looking it up: no empty rows yet', async () => {
         await open(undefined);
         expect($('[data-testid=family-kids]')).toBeNull();
         expect($('.opt')).toBeNull();
      });
      it('Filipino', async () => {
         await open({ kids: 1, others: 5 }, 'fil');
         expect(line()).toBe('Sabi mo: 1 anak at 5 o higit pang ibang tao. Tama pa rin ba?');
      });
   });
   it('help ask "bill late under 2 months": explained in words → saved as the help step → re-scored by the server turn', async () => {
      api.startInterview.mockResolvedValueOnce({ on: true, steps: ANSWERED, answers: ANSWERS, reads: READS, late: true });
      api.helpTurn
         .mockResolvedValueOnce(ask('late_bill', 101))
         .mockResolvedValueOnce({ ok: true, done: true, outcome: 'passed', text: 'Thank you.', link: null });
      const onDone = vi.fn();
      await mount(h(InterviewFlow, { token: TOKEN, locale: 'en', onDone }));
      await settle();
      expect(text()).toContain('Welcome back!');
      await click($('[data-main]'));
      await settle();
      expect(api.finishInterview).toHaveBeenCalled();
      expect($('.ivx')?.getAttribute('data-card')).toBe('help-ask');
      expect($('[data-testid=dialogue] .line')?.getAttribute('aria-label')).toContain('ask late_bill');
      await click(byText('Explain it in a few words instead'));
      await typeInto($('input.field') as HTMLInputElement, 'Paid it on Friday, the rest on the 15th');
      await click($('[data-main]'));
      await settle();
      expect(api.saveStep).toHaveBeenCalledWith(
         TOKEN,
         expect.objectContaining({
            seq: 101,
            qid: 'help:late_bill',
            kind: 'help',
            raw: 'Paid it on Friday, the rest on the 15th',
            option: null
         })
      );
      expect(api.helpTurn).toHaveBeenLastCalledWith(TOKEN, 'en', { item: 'late_bill', result: 'given' });
      // Passed, and the page was already sent (a later sitting): "You're set!" (no queue position).
      expect($('[data-testid=dialogue] .line')?.getAttribute('aria-label')).toBe(
         'You’re set! I’ll invite you to a call when a slot opens.'
      );
      expect(files.saveIntakeCard).not.toHaveBeenCalled();
   });
   it('help ask "one lending app, not late": a receipt picture goes to the link’s extra folder, never an income card', async () => {
      api.startInterview.mockResolvedValueOnce({ on: true, steps: ANSWERED, answers: ANSWERS, reads: READS });
      api.helpTurn
         .mockResolvedValueOnce(ask('lending_app', 102))
         .mockResolvedValueOnce({
            ok: true,
            done: true,
            outcome: 'not_now',
            text: 'What would help next time: your e-wallet or bank history…',
            link: null,
            retry_on: '2026-12-30',
            would: ['history', 'bill']
         });
      await mount(h(InterviewFlow, { token: TOKEN, locale: 'en', onDone: vi.fn() }));
      await settle();
      await click($('[data-main]'));
      await settle();
      await addFiles($('[data-testid=file-input]') as HTMLInputElement, [png('receipt.png')]);
      await settle();
      expect(files.uploadIntakeFiles).toHaveBeenCalledWith(TOKEN, 'extra', expect.any(Array), expect.any(Function));
      expect(api.saveStep).toHaveBeenCalledWith(
         TOKEN,
         expect.objectContaining({ seq: 102, qid: 'help:lending_app', kind: 'help', option: 'receipt' })
      );
      expect(files.saveIntakeCard).not.toHaveBeenCalled();
      expect(api.helpTurn).toHaveBeenLastCalledWith(TOKEN, 'en', { item: 'lending_app', result: 'given' });
      expect(text()).toContain('December 30, 2026');
      // Worded on the card from the item keys; the server's sentence (with its banned word) never shows.
      expect(text()).toContain('A full 30 days of GCash history');
      expect(text()).toContain('One bill with a name and a date');
      expect(text()).not.toMatch(/wallet/i);
   });
   it('a photo whose upload fails fast goes back to the receive card (never stuck on "reading")', async () => {
      api.startInterview.mockResolvedValueOnce({
         on: true,
         steps: [],
         answers: { ...ANSWERS, band: 'u10' },
         reads: { proof: { ...READS.proof, monthly_php: 7_500 } }
      });
      files.uploadIntakeFiles.mockResolvedValueOnce(null as never);
      await mount(h(InterviewFlow, { token: TOKEN, locale: 'en', onDone: vi.fn() }));
      await settle();
      expect($('.ivx')?.getAttribute('data-card')).toBe('photo');
      await addFiles($('[data-testid=file-input]') as HTMLInputElement, [png('1.png')]);
      await click($('[data-main]'));
      await settle(900);
      expect(text()).toContain('That didn’t go through.');
      expect(text()).toContain('Add a page');
      expect(text()).not.toContain('Adding it up');
      expect(api.saveStep).not.toHaveBeenCalled();
   });
});
