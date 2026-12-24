// They explain what we read wrong and she asks on, on the interview screen as a borrower goes through it (jsdom,
// reduced motion, mocked API). Everyone here is made up.
import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import InterviewFlow from '@/app/screen/intake/InterviewFlow';

const api = vi.hoisted(() => ({
   startInterview: vi.fn(),
   saveStep: vi.fn(async (_t: string, _s: Record<string, unknown>) => true),
   classifySaved: vi.fn(async () => ({ failed: true })),
   readSavedVideo: vi.fn(),
   explainSaved: vi.fn(),
   followWording: vi.fn(async (): Promise<unknown> => null),
   finishInterview: vi.fn(async () => undefined),
   helpTurn: vi.fn(async () => null),
   uploadInterviewClip: vi.fn()
}));
vi.mock('@/lib/intake/interviewApi', () => api);
vi.mock('@/lib/analytics/prescreenSteps', () => ({ trackPrescreenStep: vi.fn() }));
vi.mock('@/components/support/MessengerChatButton', () => ({ messengerSupportLinkProps: () => ({ href: '#m', onClick: () => undefined }) }));

const TOKEN = 'a'.repeat(32);
const file = (card: string) => ({ files: [{ path: `${TOKEN}/intake-${card}-1.jpg`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] });
// ₱20,000 said, ₱12,000 read; "That's not right, let me explain" tapped on the card. Everything else is in.
const ANSWERS = {
   work: 'job',
   payday: 'd1530',
   worktime: { type: 'full', days: 6 },
   band: 'b20',
   people: 'few',
   proof: file('proof'),
   gcash: file('gcash'),
   bill: file('bill'),
   debts: { has: 'no', who: [], monthly: null, late: null },
   mismatch: { v: 'not_right' }
};
const READS = {
   proof: { path: `${TOKEN}/intake-proof-1.jpg`, status: 'read', readable: true, doc_type: 'payslip', monthly_php: 12_000, period_days: 30, currency: 'PHP', warnings: [] }
};
let container: HTMLDivElement;
let root: Root;
const settle = (ms = 60) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const $ = (sel: string) => container.querySelector(sel);
const button = (t: string) => [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === t) as HTMLButtonElement | undefined;
const click = async (el: Element | null | undefined) => {
   await act(async () => (el as HTMLElement).click());
   await settle();
};
const words = () => container.textContent ?? '';
const type = async (t: string) => {
   const el = $('textarea.field') as HTMLTextAreaElement;
   await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, t);
      el.dispatchEvent(new Event('input', { bubbles: true }));
   });
   await click(button('Next'));
   await settle(900);
};
const mount = async (el: ReactElement) => {
   await act(async () => root.render(el));
   await settle(120);
};
const start = (over: Record<string, unknown> = {}) => {
   api.startInterview.mockResolvedValueOnce({ on: true, steps: [], engine: 2, answers: ANSWERS, reads: READS, ...over });
   const onDone = vi.fn();
   return mount(h(InterviewFlow, { token: TOKEN, locale: 'en', onDone })).then(() => onDone);
};
const look = (x: Record<string, unknown>) => ({ reason: 'other_account', pick: null, ask: null, choices: [], fix: null, ...x });

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   window.scrollTo = (() => undefined) as typeof window.scrollTo;
   window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   vi.clearAllMocks();
});

describe('“That’s not right, let me explain”', () => {
   it('her own words first, then the next question is about what she said, with taps, then on to the rest', async () => {
      await start();
      expect(words()).toContain('What did we get wrong? Tell me in your own words.');
      // The box is open at once: nothing to tap first, and a video is still possible.
      expect([Boolean($('textarea.field')), Boolean(button('Answer by video')), button('Type it instead')]).toEqual([true, true, undefined]);
      api.explainSaved.mockResolvedValueOnce(look({ ask: 'Which account does the rest go to?', choices: ['Maya', 'My bank'] }));
      await type('half of my pay goes to another account');
      expect(api.saveStep.mock.calls[0][1]).toMatchObject({ seq: 1, qid: 'follow:said_vs_shown:t2', raw: 'half of my pay goes to another account' });
      expect(api.explainSaved).toHaveBeenCalledWith(TOKEN, 1, 'en');
      expect(words()).toContain('Which account does the rest go to?');
      // Once she has read it, there is no going back to change it.
      expect(button('Back')).toBeUndefined();
      api.explainSaved.mockResolvedValueOnce(look({ ask: 'About how much comes in there a month?' }));
      await click(button('Maya'));
      await click(button('Next'));
      await settle(900);
      expect(api.saveStep.mock.calls[1][1]).toMatchObject({ seq: 2, qid: 'follow:said_vs_shown:t3', option: 'c1' });
      expect(words()).toContain('About how much comes in there a month?');
      api.explainSaved.mockResolvedValueOnce(look({}));
      await type('around 8 thousand');
      expect(words()).not.toContain('About how much comes in there');
      expect(api.classifySaved).not.toHaveBeenCalled();
   });
   it('our AI down or too slow: thanks, and on to the next thing, never stuck', async () => {
      await start();
      api.explainSaved.mockResolvedValueOnce(null);
      await type('my pay is on other days');
      expect(words()).not.toContain('What did we get wrong?');
      expect(Boolean(button('Next')) || Boolean($('.recb')) || api.finishInterview.mock.calls.length > 0).toBe(true);
   });
   it('a reload while she was looking: the look is finished first, then the same next question', async () => {
      api.explainSaved.mockResolvedValueOnce(look({ ask: 'Which account does the rest go to?', choices: ['Maya', 'My bank'] }));
      await start({
         steps: [{ seq: 1, qid: 'follow:said_vs_shown:t2', kind: 'follow', fact: null, raw: 'another account', option_id: null, ms: 1, video: false, retakes: null, pub: null }]
      });
      expect(api.explainSaved).toHaveBeenCalledWith(TOKEN, 1, 'en');
      await click(button('Let’s go') ?? button('Continue') ?? [...container.querySelectorAll('button')].at(-1));
      await settle(300);
      expect(words()).toContain('Which account does the rest go to?');
   });
});

describe('the open question at the end (engine 3)', () => {
   const noGap = { ...ANSWERS, band: 'b20', mismatch: undefined };
   const reads = { proof: { ...READS.proof, monthly_php: 22_000 } };
   /** Taps through everything until the open question or the end. */
   const through = async () => {
      for (let i = 0; i < 12 && !api.finishInterview.mock.calls.length; i += 1) {
         const opt = $('.opt') as HTMLElement | null;
         if (!opt) break;
         await click(opt);
         await click(button('Next'));
         await settle(900);
      }
   };
   it('nothing left to ask: it is over by itself, nobody sees an empty card', async () => {
      api.followWording.mockResolvedValue({ ok: true, skip: true });
      await start({ engine: 3, answers: noGap, reads });
      await through();
      await settle(300);
      expect(api.saveStep.mock.calls.at(-1)?.[1]).toMatchObject({ qid: 'follow:open', option: 'skip' });
      expect(api.finishInterview).toHaveBeenCalledTimes(1);
   });
   it('a question: shown in our AI’s words, answered in hers', async () => {
      api.followWording.mockResolvedValue({ ok: true, question: 'You said your pay changes. What was your lowest month?', options: [] });
      await start({ engine: 3, answers: noGap, reads });
      await through();
      await settle(300);
      expect(words()).toContain('You said your pay changes. What was your lowest month?');
      api.explainSaved.mockResolvedValueOnce(look({ reason: 'irregular' }));
      await type('December, only 9k');
      expect(api.saveStep.mock.calls.at(-1)?.[1]).toMatchObject({ qid: 'follow:open', raw: 'December, only 9k' });
      expect(api.finishInterview).toHaveBeenCalledTimes(1);
   });
});
