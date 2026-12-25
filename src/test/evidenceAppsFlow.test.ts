// EVIDENCE apps recording (switch evidence_apps_recording, with evidence_signup), mounted: the real IntakeFlow for a
// made-up borrower. The recording (or the screenshots) is uploaded and read on the server; the phone learns only whether
// it could be read; "in the call" is the only thing it records; never stuck (hints, then screenshots, then the call).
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

const SWITCHES = vi.hoisted(() => ({ signup: true, business: true, appsRecording: true, dashboard: false }));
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
   saveApps: vi.fn(),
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
   saveApps: api.saveApps,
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
const send = async (files: File[], which: 'video' | 'image') => {
   await settle(400);
   const input = container.querySelector(
      `[data-testid^="apps-"] input[accept${which === 'video' ? '="video/*"' : '^="image/"'}]`
   ) as HTMLInputElement;
   expect(input, which).toBeTruthy();
   Object.defineProperty(input, 'files', { value: files, configurable: true });
   await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
   await settle();
};
const video = (size = 1, name = 'rec.mp4', type = 'video/mp4') => {
   const f = new File(['x'], name, { type });
   Object.defineProperty(f, 'size', { value: size });
   return f;
};
const step = () => container.querySelector('[data-testid^="apps-"]')?.getAttribute('data-testid') ?? null;
const text = () => container.textContent ?? '';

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
   SWITCHES.appsRecording = true;
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   vi.clearAllMocks();
});

const TOKEN = 'd'.repeat(32);
// Made-up Maria Santos: a job, a payslip read, every question answered; the apps card is next.
const MARIA = {
   work: 'job',
   payday: 'd1530',
   worktime: { type: 'full', days: 5 },
   jobstart: 'gt12',
   band: 'b14',
   lands: 'cash',
   side: { has: 'no', from: [], amount: null },
   proof: { files: [{ path: 't/intake-proof-1.jpg', name: 'p.jpg', mime: 'image/jpeg', size: 1 }] },
   debts: { has: 'no', who: [], monthly: null, late: null },
   // The apps recording comes last (variety: "A few photos"), after the last tap question.
   purpose: { v: 'bills' },
   payback: 'payday'
};
const READS = {
   proof: {
      path: 't/intake-proof-1.jpg',
      status: 'read',
      readable: true,
      doc_type: 'payslip',
      monthly_php: 17_500,
      period_days: 30,
      currency: 'PHP',
      warnings: []
   }
};
const appsRead = (quality: string, readable = quality === 'ok') => ({
   ...failedRead('x'),
   status: readable ? 'read' : 'unreadable',
   readable,
   doc_type: 'apps',
   apps: { quality }
});
const open = (onFinish = vi.fn()) =>
   mount(h(IntakeFlow, { token: TOKEN, boot: { answers: MARIA, reads: READS }, locale: 'en', onFinish, onExitBack: vi.fn() } as never));

describe('apps recording, switches on (mounted)', () => {
   it('the recording read: on to the next card; never saved as an answer, nothing written from the phone', async () => {
      api.readIntakeCard.mockResolvedValueOnce(appsRead('ok'));
      await open();
      await settle(400);
      expect(step()).toBe('apps-record');
      expect(text()).toContain('Record your phone screen');
      await send([video()], 'video');
      expect(api.uploadIntakeFiles).toHaveBeenCalledWith(TOKEN, 'apps', expect.any(Array), expect.any(Function));
      expect(api.readIntakeCard).toHaveBeenCalledWith(TOKEN, 'apps', expect.any(Array), 75_000);
      await settle(400);
      expect(step()).toBeNull();
      expect(api.saveApps).not.toHaveBeenCalled();
      expect(api.saveIntakeCard.mock.calls.some((c) => c[1] === 'apps')).toBe(false);
      expect(api.writeEvidenceCache).toHaveBeenLastCalledWith(TOKEN, expect.objectContaining({ apps: { status: 'read' } }));
   });
   it('the phone stops waiting (a slow read): it moves on as sent, the server finishes the read', async () => {
      api.readIntakeCard.mockResolvedValueOnce({ ...failedRead('x'), status: 'timeout' });
      await open();
      await send([video()], 'video');
      await settle(400);
      expect(step()).toBeNull();
      expect(api.writeEvidenceCache).toHaveBeenLastCalledWith(TOKEN, expect.objectContaining({ apps: { status: 'sent' } }));
   });
   it('too fast: the hint, the same card; three failed reads: the screenshots', async () => {
      api.readIntakeCard.mockResolvedValue(appsRead('too_fast'));
      await open();
      await send([video()], 'video');
      expect(text()).toContain('Too fast to read. Record again, a bit slower.');
      expect(step()).toBe('apps-record');
      await send([video()], 'video');
      await send([video()], 'video');
      expect(step()).toBe('apps-shots');
   });
   it('too big: no upload, a hint; twice: the screenshots, kindly', async () => {
      await open();
      await send([video(25 * 1024 * 1024)], 'video');
      expect(api.uploadIntakeFiles).not.toHaveBeenCalled();
      expect(text()).toContain('That recording is too big. Record again, under 15 seconds.');
      await send([video(25 * 1024 * 1024)], 'video');
      expect(step()).toBe('apps-shots');
      expect(text()).toContain('Still too big. Screenshots work too.');
   });
   it('not a video: asked for one from the gallery', async () => {
      await open();
      await send([video(1, 'a.png', 'image/png')], 'video');
      expect(api.uploadIntakeFiles).not.toHaveBeenCalled();
      expect(text()).toContain('Please send a video from your gallery.');
   });
   it('I can’t record → screenshots → I can’t → Okay, in the call: recorded for the call, on to the next card', async () => {
      await open();
      await tap('I can’t record');
      expect(step()).toBe('apps-shots');
      await tap('I can’t');
      expect(step()).toBe('apps-call');
      await tap('Okay, in the call');
      await settle(400);
      expect(api.saveApps).toHaveBeenCalledWith('apps:call', { status: 'call' });
      expect(step()).toBeNull();
   });
   it('the screenshots read: up to 8 sent as the screenshots card', async () => {
      api.readIntakeCard.mockResolvedValueOnce(appsRead('ok'));
      await open();
      await tap('I can’t record');
      const shots = Array.from({ length: 10 }, (_, i) => new File(['x'], `s${i}.png`, { type: 'image/png' }));
      await send(shots, 'image');
      expect(api.uploadIntakeFiles).toHaveBeenCalledWith(TOKEN, 'appsshots', expect.any(Array), expect.any(Function));
      expect(((api.uploadIntakeFiles.mock.calls[0] as unknown[])[2] as File[]).length).toBe(8);
      await settle(400);
      expect(step()).toBeNull();
   });
   it('while it is sent and read: one send however often they pick, the wait on screen, then on by itself', async () => {
      const held = <T,>() => {
         let done!: (v: T) => void;
         return { promise: new Promise<T>((r) => (done = r)), done: (v: T) => done(v) };
      };
      const sent = held<Array<{ path: string; name: string; mime: string; size: number }>>();
      const read = held<unknown>();
      api.uploadIntakeFiles.mockReturnValueOnce(sent.promise);
      api.readIntakeCard.mockReturnValueOnce(read.promise);
      await open();
      await settle(400);
      const input = container.querySelector('[data-testid^="apps-"] input[accept="video/*"]') as HTMLInputElement;
      Object.defineProperty(input, 'files', { value: [video()], configurable: true });
      const title = () => container.querySelector('[data-testid=reading-wait] [role=status]')?.textContent;
      await act(async () => {
         // Twice before React has drawn anything in between: both reach the very same handler.
         const key = Object.keys(input).find((k) => k.startsWith('__reactProps$')) as keyof HTMLInputElement;
         const { onChange } = input[key] as unknown as { onChange: (e: unknown) => void };
         onChange({ target: input, currentTarget: input });
         Object.defineProperty(input, 'files', { value: [video()], configurable: true });
         onChange({ target: input, currentTarget: input });
      });
      expect(title()).toBe('Sending your video…');
      expect(text()).toContain('No need to send again.');
      expect(api.uploadIntakeFiles).toHaveBeenCalledTimes(1);
      await act(async () => sent.done([{ path: `${TOKEN}/intake-apps-1.mp4`, name: 'r.mp4', mime: 'video/mp4', size: 1 }]));
      expect(title()).toBe('Checking your video…');
      expect(api.readIntakeCard).toHaveBeenCalledTimes(1);
      await act(async () => read.done(appsRead('ok')));
      await settle(400);
      expect(step()).toBeNull();
   });
   it('the switch off: no apps card at all', async () => {
      SWITCHES.appsRecording = false;
      await open();
      await settle(400);
      expect(step()).toBeNull();
      expect(text()).not.toContain('Record your phone screen');
   });
});
