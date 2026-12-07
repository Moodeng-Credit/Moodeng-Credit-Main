// EVIDENCE business branch (switch evidence_business, with evidence_signup), mounted: the real IntakeFlow with both
// switches forced on for a made-up seller. Answers go to the evidence record through evidence_business_save (never the
// saved answers); a photo moves on when it is read as asked, or by itself after 3 failed reads, or by its link; a photo
// read is never written from the phone; the page gets no business answer at the end.
import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import IntakeFlow from '@/app/screen/intake/IntakeFlow';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const supa = vi.hoisted(() => {
   const chain: unknown = new Proxy(function () {} as unknown as object, {
      get(_t, p) {
         if (p === 'then') return (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(res);
         return chain;
      },
      apply() {
         return chain;
      }
   });
   const rpc = (fn: string) =>
      Promise.resolve(
         fn === 'my_statement_state'
            ? { data: { required: false, stale: false, last_at: null, reason: null, source_hint: null, min_days: 28 }, error: null }
            : { data: null, error: null }
      );
   const client = new Proxy({} as Record<string, unknown>, { get: (_t, p) => (p === 'rpc' ? rpc : chain) });
   return { client };
});
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => supa.client, isSupabaseBrowserConfigured: () => false }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn(), identify: vi.fn() } }));
vi.mock('@/lib/analytics/prescreenSteps', () => ({ trackPrescreenStep: vi.fn() }));
vi.mock('@/lib/intake/interviewApi', () => ({}));

const SWITCHES = vi.hoisted(() => ({ signup: true, business: true, appsRecording: false, dashboard: false }));
vi.mock('@/hooks/useEvidenceSwitches', () => ({ useEvidenceSwitches: () => SWITCHES }));
vi.mock('@/lib/evidenceSwitches', async (orig) => ({ ...(await orig<object>()), getEvidenceSwitches: () => SWITCHES }));

const failedRead = (path: string) => ({
   path,
   status: 'failed',
   readable: false,
   doc_type: null,
   monthly_php: null,
   period_days: null,
   currency: null,
   warnings: []
});
const api = vi.hoisted(() => ({
   saveEvidence: vi.fn(),
   saveBusiness: vi.fn(),
   readEvidenceCache: vi.fn((): Record<string, unknown> => ({})),
   writeEvidenceCache: vi.fn(),
   saveIntakeCard: vi.fn(),
   uploadIntakeFiles: vi.fn(async (token: string, card: string) => [
      { path: `${token}/intake-${card}-1.jpg`, name: 'p.jpg', mime: 'image/jpeg', size: 1 }
   ]),
   readIntakeCard: vi.fn()
}));
vi.mock('@/lib/intake/api', async (orig) => ({
   ...(await orig<object>()),
   saveEvidence: api.saveEvidence,
   saveBusiness: api.saveBusiness,
   readEvidenceCache: api.readEvidenceCache,
   writeEvidenceCache: api.writeEvidenceCache,
   saveIntakeCard: api.saveIntakeCard,
   uploadIntakeFiles: api.uploadIntakeFiles,
   readIntakeCard: api.readIntakeCard
}));

let container: HTMLDivElement;
let root: Root;
const mount = async (el: ReactElement) => {
   await act(async () => root.render(el));
};
const settle = async (ms = 60) => {
   await act(async () => {
      await new Promise((r) => setTimeout(r, ms));
   });
};
const tap = async (text: string) => {
   await settle(400);
   const el = [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
   expect(el, `button "${text}"`).toBeTruthy();
   await act(async () => el!.click());
};
const sendPhoto = async (type = 'image/jpeg') => {
   await settle(400);
   const input = container.querySelector('[data-testid^="business-photo"] input[type="file"]') as HTMLInputElement;
   expect(input).toBeTruthy();
   Object.defineProperty(input, 'files', { value: [new File(['x'], 'p.jpg', { type })], configurable: true });
   await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
   await settle();
};
const photoOn = () => container.querySelector('[data-testid^="business-photo"]')?.getAttribute('data-testid') ?? null;

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   window.scrollTo = (() => undefined) as typeof window.scrollTo;
   window.matchMedia = ((q: string) => ({
      matches: /reduce/.test(q),
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {}
   })) as unknown as typeof window.matchMedia;
   api.readEvidenceCache.mockReturnValue({});
   api.readIntakeCard.mockImplementation(async (_t: string, _c: string, files: { path: string }[]) => failedRead(files[0].path));
   SWITCHES.business = true;
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   vi.clearAllMocks();
});

const TOKEN = 'c'.repeat(32);
// A made-up seller: sells, has run it over a year, ₱10–14k kept, pay lands in GCash, no side income.
const SELLER = {
   work: 'sell',
   sales: 30_000,
   jobstart: 'gt12',
   band: 'b10',
   lands: 'gcash',
   gcredit: 'no',
   gscore: { status: 'call' },
   side: { has: 'no' }
};
// The rest of the same seller's cards, up to the last tap question: the business photos come last (variety: "A few photos").
const REST = {
   permit: 'dti',
   proof: { files: [], skipped: true },
   rent: { mode: 'none', amount: null },
   bills: { none: false, amount: 800 },
   late: { v: 'no' },
   debts: { has: 'no', who: [], monthly: null, late: null },
   bill: { files: [], skipped: true },
   purpose: { v: 'bills' },
   payback: 'payday',
   backup: 'wait'
};
// The food questions answered (plain questions, no figure from a photo: they stay with the tap questions).
const FOOD_ASKS = { bizq0: { type: 'food', n: 40 }, bizq1: { type: 'food', v: 'few_days' } };
const open = (answers: Record<string, unknown>, onFinish = vi.fn()) =>
   mount(h(IntakeFlow, { token: TOKEN, boot: { answers, reads: {} }, locale: 'en', onFinish, onExitBack: vi.fn() } as never));

describe('business branch, both switches on (mounted)', () => {
   it('Q-BIZ: a tap goes to the business record, then its plain questions (tap questions); the photos of that kind come last', async () => {
      await open(SELLER);
      await settle();
      expect(container.textContent).toContain('What kind of business?');
      await tap('Food');
      await settle(800);
      expect(api.saveBusiness).toHaveBeenCalledWith('business:type', { type: 'food' });
      expect(api.saveEvidence).not.toHaveBeenCalled();
      expect(api.saveIntakeCard.mock.calls.some((c) => String((c as unknown[])[1]).startsWith('biz'))).toBe(false);
      expect(photoOn()).toBeNull();
      expect(container.textContent).toContain('About how many plates on a normal day?');
      await mount(h('div'));
      await open({ ...SELLER, biztype: 'food', ...FOOD_ASKS, ...REST });
      await settle();
      expect(photoOn()).toBe('business-photo-menu');
      expect(container.textContent).toContain('Take a photo of your menu with prices');
      // Four food photos and the permit photo (a DTI permit): five "take a photo" cards.
      expect(container.querySelector('[data-testid="business-photo-number"]')?.textContent).toBe('Photo 1 of 5');
   }, 15_000);

   it('a photo: three reads that fail → "ask in the call" and on; a read that shows it → on, nothing written from the phone', async () => {
      await open({ ...SELLER, biztype: 'food', ...FOOD_ASKS, ...REST });
      await settle();
      expect(photoOn()).toBe('business-photo-menu');
      await sendPhoto();
      await sendPhoto();
      expect(photoOn()).toBe('business-photo-menu');
      expect(container.textContent).toContain('We couldn’t read that. Try again.');
      await sendPhoto();
      expect(api.uploadIntakeFiles.mock.calls.map((c) => (c as unknown[])[1])).toEqual(['biz0', 'biz0', 'biz0']);
      expect(api.saveBusiness).toHaveBeenCalledWith('business:call:0', { status: 'cant' });
      expect(photoOn()).toBe('business-photo-kitchen');
      api.readIntakeCard.mockImplementationOnce(async (_t: string, _c: string, files: { path: string }[]) => ({
         ...failedRead(files[0].path),
         status: 'read',
         readable: true,
         doc_type: 'business',
         biz: { photo: 'kitchen', matches_ask: true, what_it_shows: 'A stove and pots', numbers: {} }
      }));
      await sendPhoto();
      expect(photoOn()).toBe('business-photo-food');
      expect(api.saveBusiness.mock.calls.some((c) => (c as unknown[])[0] === 'business:call:1')).toBe(false);
      expect(api.saveBusiness.mock.calls.some((c) => String((c as unknown[])[0]).startsWith('business:photo'))).toBe(false);
      // A PDF is not a photo: refused before any upload.
      await sendPhoto('application/pdf');
      expect(api.uploadIntakeFiles).toHaveBeenCalledTimes(4);
      // The small link always moves on.
      await tap('I can’t');
      await settle(300);
      expect(api.saveBusiness).toHaveBeenCalledWith('business:call:2', { status: 'cant' });
      expect(photoOn()).toBe('business-photo-receipt');
   });

   it('the questions, then the permit; its photo comes with the other photos', async () => {
      await open({ ...SELLER, biztype: 'food' });
      await settle();
      expect(container.textContent).toContain('About how many plates on a normal day?');
      const box = container.querySelector('input#business-ask-plates') as HTMLInputElement;
      expect(box).toBeTruthy();
      await settle(400);
      await act(async () => {
         const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
         set.call(box, '40');
         box.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await tap('Next');
      await settle(300);
      expect(api.saveBusiness).toHaveBeenCalledWith('business:ask:plates', { n: 40 });
      expect(container.textContent).toContain('How often do you buy ingredients?');
      await tap('Every few days');
      await settle(800);
      expect(api.saveBusiness).toHaveBeenCalledWith('business:ask:buy', { v: 'few_days' });
      expect(photoOn()).toBeNull();
      expect(container.textContent).toContain('Do you have a permit?');
      await tap('DTI');
      await settle(800);
      expect(api.saveBusiness).toHaveBeenCalledWith('business:permit', { permit: 'dti' });
      await mount(h('div'));
      await open({
         ...SELLER,
         ...FOOD_ASKS,
         ...REST,
         biztype: 'food',
         biz0: { type: 'food', status: 'call' },
         biz1: { type: 'food', status: 'read' },
         biz2: { type: 'food', status: 'read' },
         biz3: { type: 'food', status: 'call' }
      });
      await settle();
      expect(photoOn()).toBe('business-photo-permit');
      // The permit photo counts in "Photo i of N" like every other "take a photo" card.
      expect(container.querySelector('[data-testid="business-photo-number"]')?.textContent).toBe('Photo 5 of 5');
      expect(container.textContent).toContain('Take a photo of it.');
      // ~3.6 s of waits by design: a longer limit so a busy machine does not time it out.
   }, 15_000);

   it('"Something else": the page’s own recorder records in the page; the clip goes up as a plain video type', async () => {
      const FakeRecorder = ({ onUse, maxSeconds }: { onUse: (c: unknown) => void; maxSeconds?: number }) =>
         h(
            'button',
            {
               type: 'button',
               'data-max': String(maxSeconds),
               onClick: () => onUse({ video: new Blob(['v'], { type: 'video/webm;codecs=vp8,opus' }), audio: null, seconds: 12, url: null })
            },
            'Fake record'
         );
      api.readIntakeCard.mockImplementationOnce(async (_t: string, _c: string, files: { path: string }[]) => ({
         ...failedRead(files[0].path),
         status: 'read',
         readable: true,
         doc_type: 'business',
         biz: { photo: 'video', matches_ask: false, what_it_shows: null, numbers: {} }
      }));
      await mount(
         h(IntakeFlow, {
            token: TOKEN,
            boot: { answers: { ...SELLER, ...REST, biztype: 'other' }, reads: {} },
            locale: 'en',
            onFinish: vi.fn(),
            onExitBack: vi.fn(),
            recorder: FakeRecorder
         } as never)
      );
      await settle();
      expect(photoOn()).toBe('business-photo-video');
      expect(container.querySelector('[data-testid="business-photo-video"] button[data-max]')?.getAttribute('data-max')).toBe('20');
      await tap('Fake record');
      await settle(300);
      const sent = api.uploadIntakeFiles.mock.calls[0] as unknown as [string, string, File[]];
      expect(sent[1]).toBe('biz0');
      expect([sent[2][0].type, sent[2][0].name]).toEqual(['video/webm', 'clip.webm']);
      expect(photoOn()).not.toBe('business-photo-video');
   });

   it('"Something else": the video reader takes longer; the phone waits longer, then goes on as sent (never stuck)', async () => {
      const FakeRecorder = ({ onUse }: { onUse: (c: unknown) => void }) =>
         h(
            'button',
            {
               type: 'button',
               onClick: () => onUse({ video: new Blob(['v'], { type: 'video/mp4' }), audio: null, seconds: 12, url: null })
            },
            'Fake record'
         );
      api.readIntakeCard.mockImplementationOnce(async (_t: string, _c: string, files: { path: string }[]) => ({
         ...failedRead(files[0].path),
         status: 'timeout'
      }));
      await mount(
         h(IntakeFlow, {
            token: TOKEN,
            boot: { answers: { ...SELLER, ...REST, biztype: 'other' }, reads: {} },
            locale: 'en',
            onFinish: vi.fn(),
            onExitBack: vi.fn(),
            recorder: FakeRecorder
         } as never)
      );
      await settle();
      await tap('Fake record');
      await settle(300);
      expect(api.readIntakeCard.mock.calls[0][3]).toBe(75_000);
      expect(photoOn()).not.toBe('business-photo-video');
      expect(api.writeEvidenceCache).toHaveBeenLastCalledWith(TOKEN, expect.objectContaining({ biz0: { type: 'other', status: 'sent' } }));
   });

   it('business switch off: the same seller never sees a business card', async () => {
      SWITCHES.business = false;
      await open(SELLER);
      await settle();
      expect(container.textContent).not.toContain('What kind of business?');
      expect(photoOn()).toBeNull();
      expect(api.saveBusiness).not.toHaveBeenCalled();
   });

   it('the end: "Part 2 of 3 done", the short video last; the page gets no business answer or read', async () => {
      api.readEvidenceCache.mockReturnValue({ biztype: 'other', permit: 'none' });
      const all = {
         ...SELLER,
         proof: { files: [], skipped: true },
         rent: { mode: 'pay', amount: 1500 },
         bills: { none: false, amount: 800 },
         late: { v: 'no' },
         debts: { has: 'no', who: [], monthly: null, late: null },
         bill: { files: [], skipped: true },
         gcash: { files: [], skipped: true },
         people: 'me',
         purpose: { v: 'bills' },
         payback: 'payday'
      };
      const onFinish = vi.fn();
      await open(all, onFinish);
      await settle(300);
      // The business answers kept on this phone are valid: the flow opens on the last tap question.
      expect(container.textContent).toContain('If we can’t lend this time');
      await tap('Wait for my next sales');
      await settle(800);
      // The end of "Your papers": one short screen, never a card, then the photos part.
      expect(container.querySelector('[data-testid="intake-part-done-2"]')).toBeTruthy();
      expect(container.textContent).toContain('Part 2 of 3 done. Only a short video left.');
      expect(onFinish).not.toHaveBeenCalled();
      await tap('Next: a short video');
      await settle(300);
      expect(photoOn()).toBe('business-photo-video');
      await tap('I can’t');
      await settle(800);
      expect(onFinish).toHaveBeenCalled();
      const [, b] = onFinish.mock.calls[0] as [unknown, { answers: Record<string, unknown>; reads: Record<string, unknown> }];
      for (const k of ['biztype', 'biz0', 'permit']) expect(b.answers).not.toHaveProperty(k);
      expect((b.reads.rules as Record<string, unknown> | undefined)?.business).toBeUndefined();
   });
});
