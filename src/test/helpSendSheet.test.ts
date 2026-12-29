// "Help Moodeng say yes": the electric bill and GScore cards, sent from the dashboard's own small sheet (switch
// evidence_dashboard). Supabase mocked; a made-up borrower. Switch off: no upload, no read call, nothing rendered.
// Switch on: the card's button opens the sheet; a read that works = a quiet "Got it" row at once; a read that doesn't =
// one kind line, up to 3 tries, then "Not now" (bill) or the sign-up's "Show it to us in your call" (GScore).
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isFailedTry, parseSendReply, SEND_COPY, SEND_FAILED, SEND_MAX_TRIES, sendPath, sendView } from '@/lib/evidence/cardSend';
import HelpMoodengSayYes from '@/views/dashboard-v2/components/HelpMoodengSayYes';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const USER = '00000000-0000-4000-8000-0000000000b2';

const supa = vi.hoisted(() => {
   const calls: Array<{ fn: string; args: unknown }> = [];
   let answer: unknown = null;
   let replies: unknown[] = [];
   const client = {
      rpc: (fn: string, args?: unknown) => {
         calls.push({ fn, args });
         if (fn === 'evidence_dashboard_not_now') return Promise.resolve({ data: { ok: true }, error: null });
         return Promise.resolve({ data: answer, error: null });
      },
      auth: { getUser: () => Promise.resolve({ data: { user: { id: '00000000-0000-4000-8000-0000000000b2' } }, error: null }) },
      storage: {
         from: (bucket: string) => ({
            upload: (path: string) => {
               calls.push({ fn: `upload:${bucket}`, args: path });
               return Promise.resolve({ data: { path }, error: null });
            }
         })
      },
      functions: {
         invoke: (name: string, opts: { body: unknown }) => {
            calls.push({ fn: `invoke:${name}`, args: opts.body });
            return Promise.resolve({ data: replies.shift() ?? { ok: true, readable: false, reason: 'unreadable' }, error: null });
         }
      }
   };
   return {
      calls,
      client,
      setAnswer: (a: unknown) => {
         answer = a;
      },
      setReplies: (r: unknown[]) => {
         replies = [...r];
      }
   };
});
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => supa.client, isSupabaseBrowserConfigured: () => true }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));

const SWITCHES = { signup: false, business: false, appsRecording: false, dashboard: false };
vi.mock('@/hooks/useEvidenceSwitches', () => ({ useEvidenceSwitches: () => SWITCHES }));

// A GCash borrower with a month of history on file: the open cards are the bill and the GScore.
const ANSWER = {
   on: true,
   month: '2026-11',
   pay_lands: 'gcash',
   sent_app: 'gcash',
   history: true,
   payslip: 'none',
   pay_paper: true,
   bill: false,
   gscore: false,
   gscore_call: false,
   job: true,
   job_start: true,
   pay: true,
   hidden: []
};

let container: HTMLDivElement;
let root: Root;
const mount = async () => {
   const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
   await act(async () =>
      root.render(h(QueryClientProvider, { client }, h(MemoryRouter, null, h(HelpMoodengSayYes, { userId: USER, language: 'en' }))))
   );
};
const settle = async (ms = 40) => {
   await act(async () => {
      await new Promise((r) => setTimeout(r, ms));
   });
};
const buttonIn = (sel: string, text: string) =>
   [...container.querySelectorAll(`${sel} button`)].find((b) => b.textContent === text) as HTMLButtonElement | undefined;
const click = async (el: Element | null | undefined) => {
   expect(el).toBeTruthy();
   await act(async () => {
      (el as HTMLElement).click();
   });
};
/** Pick one file in the sheet's hidden input. */
const pick = async (name = 'photo.jpg', type = 'image/jpeg') => {
   const input = container.querySelector('[data-testid="help-send-input"]') as HTMLInputElement;
   expect(input).toBeTruthy();
   const file = new File([new Uint8Array([1, 2, 3])], name, { type });
   Object.defineProperty(input, 'files', { value: [file], configurable: true });
   await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
   });
   await settle();
};
const openSheet = async (card: 'bill' | 'gscore', text: string) => {
   await click(buttonIn(`[data-testid="help-card-${card}"]`, text));
   // The lazy sheet: its first load takes longer on a busy machine, so wait for it, not for a fixed time.
   for (let i = 0; i < 100 && !container.querySelector('[data-testid="help-send-sheet"]'); i += 1) await settle(40);
   await settle();
   expect(container.querySelector('[data-testid="help-send-sheet"]')).not.toBeNull();
};

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   supa.calls.length = 0;
   supa.setAnswer(ANSWER);
   supa.setReplies([]);
   SWITCHES.dashboard = false;
});
afterEach(() => {
   act(() => root.unmount());
   container.remove();
});

describe('send sheet: pure parts', () => {
   it('the upload path is their own folder, one card, a safe name', () => {
      expect(sendPath(USER, 'bill', 'image/jpeg', 'ab12-cd34')).toBe(`${USER}/evidence/bill-ab12-cd34.jpg`);
      expect(sendPath(USER, 'gscore', 'image/png', '../../x')).toBe(`${USER}/evidence/gscore-x.png`);
      expect(sendPath(USER, 'bill', 'application/pdf', 'id')).toBe(`${USER}/evidence/bill-id.pdf`);
      // A prescription (purpose 'medical'): bill-med-<uuid>, the name the papers rule tells apart from a utility bill.
      expect(sendPath(USER, 'bill', 'image/jpeg', 'med-0b6f2c1e-4a8d-4c55-9a8e-2f0d1c3b4a5e')).toBe(
         `${USER}/evidence/bill-med-0b6f2c1e-4a8d-4c55-9a8e-2f0d1c3b4a5e.jpg`
      );
   });

   it('the reply: only ok / readable / reason; anything odd is a failed try', () => {
      expect(parseSendReply({ ok: true, readable: true, reason: 'read', score: 712 })).toEqual({
         ok: true,
         readable: true,
         reason: 'read'
      });
      expect(parseSendReply({ ok: true, readable: true, reason: 'unreadable' }).readable).toBe(false);
      expect(parseSendReply(null)).toEqual(SEND_FAILED);
      expect(parseSendReply({ ok: false, reason: 'weird' })).toEqual(SEND_FAILED);
      expect(isFailedTry({ ok: false, readable: false, reason: 'limit' })).toBe(false);
      expect(isFailedTry({ ok: true, readable: false, reason: 'not_bill' })).toBe(true);
      // Our own failure (reader down, no signal) is never one of their tries.
      expect(isFailedTry({ ok: true, readable: false, reason: 'failed' })).toBe(false);
      expect(isFailedTry(SEND_FAILED)).toBe(false);
   });

   it('the steps: pick → kind line (twice) → bill "Not now" / GScore "in the call"; the daily limit closes', () => {
      const bad = { ok: true, readable: false, reason: 'unreadable' as const };
      expect(sendView('bill', 0, null, 'en')).toEqual({ stage: 'ready', line: null, action: 'pick' });
      expect(sendView('bill', 1, bad, 'en')).toEqual({ stage: 'retry', line: SEND_COPY.retry.bill.en, action: 'pick' });
      expect(sendView('gscore', 2, bad, 'en').line).toBe(SEND_COPY.retry.gscore.en);
      expect(sendView('bill', SEND_MAX_TRIES, bad, 'en').action).toBe('not_now');
      expect(sendView('gscore', SEND_MAX_TRIES, bad, 'en')).toEqual({ stage: 'stuck', line: SEND_COPY.callLine.en, action: 'call' });
      expect(sendView('bill', 1, { ok: false, readable: false, reason: 'limit' }, 'en')).toEqual({
         stage: 'limit',
         line: SEND_COPY.limit.en,
         action: 'close'
      });
      expect(sendView('bill', 0, null, 'en', true).stage).toBe('busy');
   });

   it('the agreed words', () => {
      expect(SEND_COPY.retry.bill.en).toBe('I can’t read it. Try again with the whole page in the photo.');
      expect(SEND_COPY.callLine.en).toBe('Still stuck? **Show it to us in your call**. Keep the app open on another phone.');
      const all = [
         SEND_COPY.billHint,
         ...SEND_COPY.gscoreSteps,
         SEND_COPY.retry.bill,
         SEND_COPY.retry.gscore,
         SEND_COPY.limit,
         SEND_COPY.callLine,
         SEND_COPY.inTheCall,
         SEND_COPY.sending,
         SEND_COPY.reading
      ].flatMap((x) => [x.en, x.fil]);
      for (const s of all) {
         expect(s.replace(/GScore/g, ''), s).not.toMatch(/gambl|sugal|desperate|lying|loan shark|wallet|pitaka|score|tier|rejected/i);
         expect(s, s).not.toMatch(/\d+\s*(of|sa)\s*\d+|%|progress|meter|guarantee|approved|₱/i);
      }
   });
});

describe('send sheet mounted (switch evidence_dashboard)', () => {
   it('switch off: nothing rendered, no upload, no read call, no query', async () => {
      await mount();
      await settle();
      expect(container.innerHTML).toBe('');
      expect(supa.calls).toEqual([]);
   });

   it('switch on: the bill and GScore cards show, with a button (no link)', async () => {
      SWITCHES.dashboard = true;
      await mount();
      await settle();
      expect(container.querySelectorAll('[data-testid^="help-card-"]')).toHaveLength(2);
      expect(container.textContent).toContain('Take a photo of your electric bill');
      expect(container.textContent).toContain('Take a screenshot of your GScore');
      expect(container.querySelector('[data-testid="help-card-bill"] a')).toBeNull();
      expect(buttonIn('[data-testid="help-card-bill"]', 'Take photo')).toBeTruthy();
      // Nothing is sent until they pick a file
      expect(supa.calls.map((c) => c.fn)).toEqual(['evidence_dashboard_cards']);
   });

   it('bill read: uploaded to their own folder, read by the server, the card becomes "Got it" at once', async () => {
      SWITCHES.dashboard = true;
      supa.setReplies([{ ok: true, readable: true, reason: 'read' }]);
      await mount();
      await settle();
      await openSheet('bill', 'Take photo');
      expect(container.textContent).toContain('The newest one. Whole page.');
      expect(container.textContent).toContain('We never post it or show it to anyone outside our team.');
      await pick();
      const upload = supa.calls.find((c) => c.fn === 'upload:income-docs');
      expect(String(upload?.args)).toMatch(new RegExp(`^${USER}/evidence/bill-elec-[0-9a-f-]+\\.jpg$`));
      const read = supa.calls.find((c) => c.fn === 'invoke:check-loan-input');
      expect(read?.args).toEqual({ kind: 'evidence_card_read', card: 'bill', path: upload?.args, purpose: 'electric' });
      expect(container.querySelector('[data-testid="help-send-sheet"]')).toBeNull();
      expect(container.querySelector('[data-testid="help-card-bill"]')).toBeNull();
      expect(container.querySelector('[data-testid="help-done-bill"]')?.textContent).toContain('Got it');
   });

   it('bill not readable: one kind line, up to 3 tries, then "Not now" (7 days)', async () => {
      SWITCHES.dashboard = true;
      await mount();
      await settle();
      await openSheet('bill', 'Take photo');
      await pick();
      expect(container.querySelector('[data-testid="help-send-line"]')?.textContent).toBe(
         'I can’t read it. Try again with the whole page in the photo.'
      );
      expect(container.querySelector('[data-testid="help-send-bill-retry"]')).not.toBeNull();
      await click(buttonIn('[data-testid="help-send-sheet"]', 'Take photo'));
      await pick();
      await pick();
      expect(container.querySelector('[data-testid="help-send-bill-stuck"]')).not.toBeNull();
      await click(buttonIn('[data-testid="help-send-sheet"]', 'Not now'));
      await settle();
      expect(container.querySelector('[data-testid="help-send-sheet"]')).toBeNull();
      expect(container.querySelector('[data-testid="help-card-bill"]')).toBeNull();
      expect(supa.calls.find((c) => c.fn === 'evidence_dashboard_not_now')?.args).toEqual({ p_card: 'bill' });
      expect(supa.calls.filter((c) => c.fn === 'invoke:check-loan-input')).toHaveLength(3);
   });

   it('our reader was down: "our team will check it", never "I can’t read it", and no try used up', async () => {
      SWITCHES.dashboard = true;
      supa.setReplies([{ ok: true, readable: false, reason: 'failed' }]);
      await mount();
      await settle();
      await openSheet('bill', 'Take photo');
      await pick();
      const line = () => container.querySelector('[data-testid="help-send-line"]')?.textContent;
      expect(line()).toBe('Sent. Our team will check it.');
      expect(container.querySelector('[data-testid="help-send-bill-kept"]')).not.toBeNull();
      await click(buttonIn('[data-testid="help-send-sheet"]', 'Close'));
      expect(container.querySelector('[data-testid="help-send-sheet"]')).toBeNull();
      // It never got to us: said so, and they still have all three tries.
      await openSheet('bill', 'Take photo');
      for (let i = 0; i < 4; i += 1) {
         supa.setReplies([{ ok: false, readable: false, reason: 'failed' }]);
         await pick();
         expect(line()).toBe('It didn’t send. Try again.');
      }
      await pick();
      expect(container.querySelector('[data-testid="help-send-bill-retry"]')).not.toBeNull();
      expect(line()).toBe('I can’t read it. Try again with the whole page in the photo.');
   });

   it('GScore: the how-to steps; 3 tries that can’t be read → "Show it to us in your call" → noted, card gone', async () => {
      SWITCHES.dashboard = true;
      await mount();
      await settle();
      await openSheet('gscore', 'Send screenshot');
      expect([...container.querySelectorAll('[data-testid="help-send-steps"] li')].map((li) => li.textContent)).toEqual([
         '1Open GCash',
         '2Tap Borrow',
         '3Tap GScore',
         '4Screenshot the page'
      ]);
      await pick('shot.png', 'image/png');
      expect(container.querySelector('[data-testid="help-send-line"]')?.textContent).toBe(
         'I can’t read it. Try again with the whole GScore page in the screenshot.'
      );
      await pick('shot.png', 'image/png');
      await pick('shot.png', 'image/png');
      expect(container.querySelector('[data-testid="help-send-line"]')?.textContent).toBe(
         'Still stuck? Show it to us in your call. Keep the app open on another phone.'
      );
      supa.setReplies([{ ok: true, readable: false, reason: 'call' }]);
      await click(buttonIn('[data-testid="help-send-sheet"]', 'Okay, in the call'));
      await settle();
      expect(supa.calls.filter((c) => c.fn === 'invoke:check-loan-input').at(-1)?.args).toEqual({
         kind: 'evidence_card_read',
         card: 'gscore',
         call: true
      });
      expect(container.querySelector('[data-testid="help-send-sheet"]')).toBeNull();
      expect(container.querySelector('[data-testid="help-card-gscore"]')).toBeNull();
      expect(container.querySelector('[data-testid="help-done-gscore"]')).toBeNull();
   });

   it('"Okay, in the call" not noted (server says no): the sheet stays, the card stays', async () => {
      SWITCHES.dashboard = true;
      await mount();
      await settle();
      await openSheet('gscore', 'Send screenshot');
      await pick('shot.png', 'image/png');
      await pick('shot.png', 'image/png');
      await pick('shot.png', 'image/png');
      supa.setReplies([{ ok: false, readable: false, reason: 'off' }]);
      await click(buttonIn('[data-testid="help-send-sheet"]', 'Okay, in the call'));
      await settle();
      expect(container.querySelector('[data-testid="help-send-gscore-stuck"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="help-card-gscore"]')).not.toBeNull();
   });

   it('over the daily limit: a line and Close (not counted as a try)', async () => {
      SWITCHES.dashboard = true;
      supa.setReplies([{ ok: false, readable: false, reason: 'limit' }]);
      await mount();
      await settle();
      await openSheet('bill', 'Take photo');
      await pick();
      expect(container.querySelector('[data-testid="help-send-line"]')?.textContent).toBe(
         'That’s all the tries for today. Try again tomorrow.'
      );
      await click(buttonIn('[data-testid="help-send-sheet"]', 'Close'));
      expect(container.querySelector('[data-testid="help-send-sheet"]')).toBeNull();
      expect(container.querySelector('[data-testid="help-card-bill"]')).not.toBeNull();
   });
});
