// Proof required at registration (2026-12-01, switch proof_required; migration 20261202070000):
//   - the chances meter's rules (low until readable proof; skips / wrong documents move it down; answers and
//     readable proof move it up; never a number),
//   - her escalation on the same card (friendly → "this is not good" → "I can't send your application…"),
//   - the wrong-document line ("This is your GCash home screen. I need Transactions."),
//   - no path finishes without proof (strict): "I don't have one" stays on the card, other ways offer their own send page,
//     "I sent it" goes on only when the server says readable proof is in ("I don't see it yet" otherwise),
//   - the switch off (proof_required false / missing) keeps today's cards and exits exactly.
// jsdom, reduced motion (each line complete at once), the API mocked.
import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import StatementStep from '@/components/statement/StatementStep';

import { isNoProof } from '@/lib/prescreenV2';
import {
   afterProofCheck,
   docKindKey,
   escalationOf,
   isStrict,
   noShotOptionIds,
   parseStatementState,
   type StatementState
} from '@/lib/statement/machine';
import { type MeterFacts, meterFill, meterOf, meterZone, NO_FACTS } from '@/lib/statement/meter';
import { STATEMENT_STRINGS } from '@/lib/statement/strings';
import { S } from '@/lib/statement/words';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.setConfig({ testTimeout: 30_000 });

const api = vi.hoisted(() => ({
   fetchStatementState: vi.fn(),
   fetchProofStatus: vi.fn(),
   openStatement: vi.fn(async () => 'st-1'),
   markStatement: vi.fn(async () => true),
   submitStatement: vi.fn(),
   uploadStatementFiles: vi.fn(async (_w: unknown, f: File[]) => f.map((_x, i) => `u/statement-${i}.png`)),
   readStatement: vi.fn(),
   hasOwnVideo: vi.fn(async () => false)
}));
const blank = vi.hoisted(() => ({ isBlankImageFile: vi.fn(async () => false), isBlankPixels: () => false }));
vi.mock('@/lib/statement/api', () => api);
vi.mock('@/lib/statement/blank', () => blank);
vi.mock('@/lib/supabase/client', () => ({ getSupabaseBrowserClient: () => ({ rpc: vi.fn(async () => ({ data: null, error: null })) }) }));
// The send page (moodeng.app/send/…): its link and the Facebook / Safari routes have their own tests (sendInBrowser.test.ts).
const send = vi.hoisted(() => ({ browser: 'Chrome' as 'Chrome' | 'Safari' | null, opened: 0 }));
vi.mock('@/lib/sendLink', async (real) => ({
   ...(await real<object>()),
   fetchMySendLink: vi.fn(async () => `${window.location.origin}/send/${'a'.repeat(24)}`)
}));
vi.mock('@/lib/inAppBrowser', async (real) => ({
   ...(await real<object>()),
   detectInAppBrowser: () =>
      send.browser
         ? { isInApp: true, os: send.browser === 'Safari' ? 'ios' : 'android', appName: 'Facebook', canBreakOut: true }
         : { isInApp: false, os: 'other', appName: null, canBreakOut: false },
   openInChrome: () => ((send.opened += 1), true),
   watchForFailedHandOff: () => () => undefined
}));
const docs = vi.hoisted(() => ({ uploadIncomeDocuments: vi.fn(), fetchIncomeDocStatus: vi.fn(async () => null) }));
vi.mock('@/app/documents/incomeDocUpload', () => docs);

const BANNED = /\b(wallet|loan shark|tier|score|rejected|gambling|desperate|lying)\b/i;
const STATE: StatementState = {
   required: true,
   stale: true,
   last_at: null,
   reason: 'never',
   source_hint: null,
   min_days: 28,
   refresh_days: 30,
   open_id: null,
   test: false,
   proof_required: true
};
const OFF: StatementState = { ...STATE, proof_required: false };

// ── pure rules ───────────────────────────────────────────────────────────────────────────────────────────
describe('the chances meter (rules in src/lib/statement/meter.ts)', () => {
   const f = (o: Partial<MeterFacts>): MeterFacts => ({ ...NO_FACTS, ...o });
   it('no readable proof = the low zone, however many answers (an approval is impossible without proof)', () => {
      expect(meterZone(f({ answered: 0 }))).toBe('low');
      expect(meterZone(f({ answered: 25 }))).toBe('low');
      expect(meterFill(f({ answered: 25 }))).toBeLessThan(0.33);
   });
   it('answers move it up inside its zone', () => {
      expect(meterOf(f({ answered: 4 }), f({ answered: 3 })).move).toBe('up');
   });
   it('each skip and each wrong document moves it down (down is said once, then no move)', () => {
      const a = f({ answered: 6 });
      const b = f({ answered: 6, skips: 1 });
      const c = f({ answered: 6, skips: 1, wrong: 1 });
      expect(meterOf(b, a).move).toBe('down');
      expect(meterOf(c, b).move).toBe('down');
      expect(meterOf(c, c).move).toBeNull();
      expect(meterZone(c)).toBe('low');
   });
   it('readable proof → okay; a history that covers the window → good', () => {
      expect(meterZone(f({ proof: true }))).toBe('ok');
      expect(meterZone(f({ days: 12 }))).toBe('ok');
      expect(meterZone(f({ days: 29 }))).toBe('good');
      expect(meterOf(f({ answered: 6, days: 30, wrong: 2 }), f({ answered: 6, wrong: 2 })).move).toBe('up');
   });
   it('a miss still open drops it one zone, so "went down" always shows on the bar; put right, it goes back', () => {
      expect(meterZone(f({ days: 30, pending: true }))).toBe('ok');
      expect(meterZone(f({ proof: true, pending: true }))).toBe('low');
      expect(meterZone(f({ pending: true }))).toBe('low');
      const heard = f({ answered: 9, days: 30, skips: 1 });
      const silent = { ...heard, pending: true };
      expect(meterOf(silent, f({ answered: 9, days: 30 })).move).toBe('down');
      expect(meterZone(silent)).toBe('ok');
      expect(meterOf(heard, silent).move).toBe('up');
      expect(meterZone(heard)).toBe('good');
   });
   it('misses alone (put right) never push it out of its zone', () => {
      expect(meterZone(f({ proof: true, skips: 9, wrong: 9 }))).toBe('ok');
      expect(meterFill(f({ proof: true, skips: 9, wrong: 9 }))).toBeGreaterThanOrEqual(0.36);
   });
});

describe('her escalation on the same card', () => {
   it('1 friendly (the pose and line fit the miss), 2 firmer, 3 and after: the plain last warning', () => {
      expect(escalationOf(1, 'wrong')).toEqual({ level: 1, pose: 'h-think', line: 'x_wrong1' });
      expect(escalationOf(1, 'skip')).toEqual({ level: 1, pose: 'h-sad', line: 'x_skip1' });
      expect(escalationOf(2, 'skip')).toEqual({ level: 2, pose: 'h-disappointed', line: 'x_2' });
      expect(escalationOf(3, 'wrong')).toEqual({ level: 3, pose: 'h-serious', line: 'x_3' });
      expect(escalationOf(7, 'skip').level).toBe(3);
   });
   it('the words', () => {
      expect(S('x_skip1', 'en', { app: 'GCash' })).toBe('Everyone with GCash has this. It’s in **Transactions**.');
      expect(S('x_2', 'en')).toBe('This is not good. Without proof, your chances drop a lot.');
      expect(S('x_3', 'en')).toBe(
         'I can’t send your application without income proof (or your GCash history). Add it here, or send it another way.'
      );
   });
});

describe('the wrong-document line', () => {
   it('says what we think they sent, else "This isn\'t your transaction list."', () => {
      expect(S(docKindKey('home'), 'en', { app: 'GCash' })).toBe('This is your GCash home screen. I need Transactions.');
      expect(S(docKindKey('receipt'), 'en')).toBe('This is one receipt. I need the Transactions list.');
      expect(S(docKindKey('qr'), 'en')).toBe('This is a QR code. I need the Transactions list.');
      expect(S(docKindKey('id'), 'en')).toBe('This is an ID. I need the Transactions list.');
      expect(S(docKindKey('other'), 'en')).toBe('This isn’t your transaction list.');
      expect(S(docKindKey(null), 'en')).toBe('This isn’t your transaction list.');
      expect(S(docKindKey(undefined), 'fil')).toBe('Hindi ito ang listahan ng transactions mo.');
   });
});

describe('strict, the switch and the server', () => {
   it('strict only at registration and only when the server says proof_required (missing = off)', () => {
      expect(isStrict(STATE, 'registration')).toBe(true);
      expect(isStrict(STATE, 'loan_request')).toBe(false);
      expect(isStrict(OFF, 'registration')).toBe(false);
      const parsed = parseStatementState({ required: true, stale: true, min_days: 28 });
      expect(parsed?.proof_required).toBe(false);
      expect(parseStatementState({ required: true, proof_required: true })?.proof_required).toBe(true);
   });
   it('the other ways: strict offers the send page, never "other proof" (attached, never read)', () => {
      expect(noShotOptionIds(true, true)).toEqual(['file', 'photo', 'web', 'send']);
      expect(noShotOptionIds(false, true)).toEqual(['file', 'photo', 'web', 'other']);
   });
   it('"I sent it": on only with readable proof', () => {
      expect(afterProofCheck('readable')).toEqual({ go: true, line: 'ck_got' });
      expect(afterProofCheck('checking')).toEqual({ go: false, line: 'ck_none' });
      expect(afterProofCheck('none')).toEqual({ go: false, line: 'ck_none' });
      expect(afterProofCheck(null)).toEqual({ go: false, line: 'ck_none' });
      expect(afterProofCheck('unreadable')).toEqual({ go: false, line: 'ck_bad' });
   });
   it('the refused send is told apart from other bad_docs by its hint', () => {
      expect(isNoProof({ message: 'bad_docs', details: 'proof', hint: 'no_proof' })).toBe(true);
      expect(isNoProof({ message: 'bad_docs', details: 'proof', hint: null })).toBe(false);
      expect(isNoProof({ message: 'missing_answer', hint: 'no_proof' })).toBe(false);
      expect(isNoProof(null)).toBe(false);
   });
   it('every new string: both languages, same blanks, no banned word', () => {
      const keys = Object.keys(STATEMENT_STRINGS).filter((k) => /^(mt_|x_|dk_|ck_|lt_|b_|rd_)/.test(k)) as Array<
         keyof typeof STATEMENT_STRINGS
      >;
      expect(keys.length).toBe(44);
      for (const k of keys) {
         const { en, fil } = STATEMENT_STRINGS[k];
         const blanks = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
         expect(blanks(fil), k).toEqual(blanks(en));
         expect(en, k).not.toMatch(BANNED);
         expect(fil, k).not.toMatch(BANNED);
      }
   });
});

// ── the cards ─────────────────────────────────────────────────────────────────────────────────────────────
let container: HTMLDivElement;
let root: Root;
const seen: string[] = [];
const mount = async (el: ReactElement) => {
   await act(async () => root.render(el));
};
const $ = (s: string) => container.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => Array.from(container.querySelectorAll(s)) as HTMLElement[];
const line = () =>
   $$('[data-testid=dialogue] .line')
      .map((l) => l.getAttribute('aria-label'))
      .join(' ');
const pose = () => ($('img.hip') as HTMLImageElement | null)?.getAttribute('src') ?? '';
const zone = () => $('[data-testid=chances-meter]')?.getAttribute('data-zone') ?? null;
const fill = () => Number.parseFloat(($('[data-testid=chances-meter] .cm-bar u') as HTMLElement | null)?.style.width ?? 'NaN');
const settle = async (ms = 30) => {
   await act(async () => {
      await new Promise((r) => setTimeout(r, ms));
   });
   seen.push(container.textContent ?? '', line());
};
const click = async (el: HTMLElement | null | undefined) => {
   if (!el) throw new Error(`nothing to click in: ${container.textContent}`);
   await act(async () => el.click());
   await settle();
};
const byText = (t: string | RegExp) =>
   $$('button, a').find((b) => (typeof t === 'string' ? b.textContent?.trim() === t : t.test(b.textContent ?? '')));
const addFiles = async (list: File[]) => {
   const input = $('[data-testid=statement-file-input]') as HTMLInputElement;
   await act(async () => {
      Object.defineProperty(input, 'files', { value: list, configurable: true });
      input.dispatchEvent(new Event('change', { bubbles: true }));
   });
   await settle(60);
};
const png = (n = 'p.png') => new File(['x'], n, { type: 'image/png' });
const cov = (days: number) => ({
   days,
   complete: days >= 28,
   all: days >= 30,
   seen: days ? [{ from: '2026-11-01', to: '2026-11-30' }] : [],
   need: days ? [] : [{ from: '2026-11-01', to: '2026-11-30' }],
   window: { from: '2026-11-01', to: '2026-11-30' }
});
const wrong = (kind?: string) => ({
   ok: true,
   files: [{ path: 'u/statement-0.png', from: null, to: null, problem: 'wrong_doc' }],
   problem: 'wrong_doc',
   doc_word: 'photo',
   ...(kind ? { doc_kind: kind } : {}),
   locked_path: null,
   coverage: cov(0)
});
const good = () => ({
   ok: true,
   files: [{ path: 'u/statement-0.png', from: '2026-11-01', to: '2026-11-30', problem: null }],
   problem: null,
   doc_word: null,
   locked_path: null,
   coverage: cov(30)
});

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   window.matchMedia = ((q: string) => ({
      matches: /reduce/.test(q),
      media: q,
      addEventListener() {},
      removeEventListener() {}
   })) as unknown as typeof window.matchMedia;
   seen.length = 0;
   for (const f of Object.values(api)) f.mockReset();
   api.openStatement.mockImplementation(async () => 'st-1');
   api.markStatement.mockImplementation(async () => true);
   api.uploadStatementFiles.mockImplementation(async (_w: unknown, f: File[]) => f.map((_x, i) => `u/statement-${i}.png`));
   api.hasOwnVideo.mockImplementation(async () => false);
   blank.isBlankImageFile.mockImplementation(async () => false);
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   vi.clearAllMocks();
   for (const t of seen) expect(t).not.toMatch(BANNED);
});

const step = (state: StatementState, onDone = vi.fn(), more: Record<string, unknown> = {}) =>
   h(StatementStep, { context: 'registration', lang: 'en', state, token: 't'.repeat(32), onDone, answered: 6, ...more });

describe('strict: the same card changes in place', () => {
   it('a wrong document three times: the same card, firmer each time, the meter down each time; then a good one brings it up', async () => {
      await mount(step({ ...STATE, source_hint: 'gcash' }));
      await settle();
      expect(zone()).toBe('low');
      const f0 = fill();
      api.readStatement.mockResolvedValueOnce(wrong('home'));
      await addFiles([png()]);
      expect($('[data-testid=interview-scene]')?.getAttribute('data-card')).toBe('st-ask');
      expect(line()).toBe('Almost! Open Transactions in GCash and send that list.');
      expect(pose()).toContain('h-think');
      expect($('[data-testid=wrong-sent]')?.textContent).toBe('This is your GCash home screen. I need Transactions.');
      expect(byText('Add your pages')).toBeTruthy();
      expect(byText('Show me where in GCash')).toBeTruthy();
      const f1 = fill();
      expect(f1).toBeLessThan(f0);
      expect($('.cm-why')?.textContent).toBe('Not the right page: your chances went down.');

      api.readStatement.mockResolvedValueOnce(wrong());
      await addFiles([png()]);
      expect(line()).toBe('This is not good. Without proof, your chances drop a lot.');
      expect(pose()).toContain('h-disappointed');
      // The second wrong photo: the button shows them how now; adding is the link.
      expect(byText('Show me how')?.getAttribute('data-main')).toBe('1');
      expect(byText('I know how. Add the right one')).toBeTruthy();
      expect(byText('Add your pages')).toBeUndefined();
      expect($('[data-testid=wrong-sent]')?.textContent).toBe('This isn’t your transaction list.');
      expect(byText('Send it another way')).toBeTruthy();
      const f2 = fill();
      expect(f2).toBeLessThan(f1);

      api.readStatement.mockResolvedValueOnce(wrong('receipt'));
      await addFiles([png()]);
      expect(line()).toBe(
         'I can’t send your application without income proof (or your GCash history). Add it here, or send it another way.'
      );
      expect(pose()).toContain('h-serious');
      expect(byText('Show me how')?.getAttribute('data-main')).toBe('1');
      expect(byText('I know how. Add the right one')).toBeTruthy();
      expect(byText('Send it another way')).toBeTruthy();
      expect(fill()).toBeLessThanOrEqual(f2);
      expect(zone()).toBe('low');

      api.readStatement.mockResolvedValueOnce(good());
      await addFiles([png()]);
      expect(line()).toBe('I can see all 30 days. Thank you!');
      expect(zone()).toBe('good');
      expect($('.cm-why')?.textContent).toBe('I can read it: your chances went up!');
      expect($('[data-testid=wrong-sent]')).toBeNull();
   });

   it('one receipt, twice: the picture says the whole list, then "Show me how" opens the steps without the firm words', async () => {
      await mount(step({ ...STATE, source_hint: 'gcash' }));
      await settle();
      // Said before they pick anything.
      expect($('[data-testid=list-not-receipt]')?.getAttribute('aria-label')).toBe('Send the whole list of payments, not one receipt');
      for (let i = 0; i < 2; i += 1) {
         api.readStatement.mockResolvedValueOnce(wrong('receipt'));
         await addFiles([png()]);
         expect($('[data-testid=wrong-sent]')?.textContent).toBe('This is one receipt. I need the Transactions list.');
         expect($('[data-testid=list-not-receipt]')).toBeTruthy();
      }
      await click(byText('Show me how'));
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'howto', 'wrong_doc');
      expect(line()).toBe('Here is how to get it from GCash.');
      expect($('[data-testid=wrong-sent]')).toBeNull();
      // A third one, from the steps: firm again, and the button there stays "Add".
      api.readStatement.mockResolvedValueOnce(wrong('receipt'));
      await addFiles([png()]);
      expect($('[data-testid=interview-scene]')?.getAttribute('data-card')).toBe('st-howto');
      expect(pose()).toContain('h-serious');
      expect(byText('Add proof')?.getAttribute('data-main')).toBe('1');
   });

   it('on the file steps the swap to screenshots stays at every level (the old tabs did)', async () => {
      await mount(step({ ...STATE, source_hint: 'bpi' }));
      await settle();
      await click(byText('Show me how'));
      expect(line()).toBe('Here is how to get it from BPI.');
      for (let i = 1; i <= 3; i += 1) {
         api.readStatement.mockResolvedValueOnce(wrong('receipt'));
         await addFiles([png()]);
         expect($('[data-testid=interview-scene]')?.getAttribute('data-card')).toBe('st-howto');
         expect(byText('My app can’t make a file'), `level ${i}`).toBeTruthy();
      }
      await click(byText('My app can’t make a file'));
      expect(byText('Get the BPI file instead')).toBeTruthy();
   });

   it('a list and a receipt picked together: the thumbnail is the receipt, not the good page', async () => {
      const made: string[] = [];
      const [was, wasRevoke] = [URL.createObjectURL, URL.revokeObjectURL];
      URL.createObjectURL = ((f: File) => (made.push(f.name), `blob:${f.name}`)) as typeof URL.createObjectURL;
      URL.revokeObjectURL = () => undefined;
      await mount(step({ ...STATE, source_hint: 'gcash' }));
      await settle();
      api.readStatement.mockResolvedValueOnce({
         ...wrong('receipt'),
         files: [
            { path: 'u/statement-0.png', from: '2026-11-01', to: '2026-11-30', problem: null },
            { path: 'u/statement-1.png', from: null, to: null, problem: 'wrong_doc' }
         ]
      });
      await addFiles([png('list.png'), png('receipt.png')]);
      expect($('[data-testid=wrong-sent] img')?.getAttribute('src')).toBe('blob:receipt.png');
      expect(made).toEqual(['receipt.png']);
      [URL.createObjectURL, URL.revokeObjectURL] = [was, wasRevoke];
   });

   it('"I can\'t do this" → "I don\'t have one": no exit; the ask card again, sad, "Everyone with GCash has this"', async () => {
      const onDone = vi.fn();
      await mount(step({ ...STATE, source_hint: 'gcash' }, onDone, { payslipExit: true }));
      await settle();
      await click(byText('I can’t do this'));
      await click($('.opt[data-id=none]'));
      await click($('[data-main]'));
      expect(line()).toBe('Everyone with GCash has this. It’s in Transactions.');
      expect(pose()).toContain('h-sad');
      // Back on GCash's steps: the file first (2026-12-21), the swap to screenshots still one tap away.
      expect(byText('Add the file')).toBeTruthy();
      expect(byText('My app can’t make a file')).toBeTruthy();
      expect($('.cm-why')?.textContent).toBe('No proof added: your chances went down.');
      expect(api.markStatement).not.toHaveBeenCalledWith('st-1', 'no_statement');
      expect(onDone).not.toHaveBeenCalled();
      // The payslip is proof too: "I'll send a payslip instead" ends the statement, the proof card comes next.
      await click(byText('I’ll send a payslip instead'));
      await settle(30);
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'no_statement');
      expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ status: 'no_statement' }));
   });

   it('the other ways: the send page instead of other proof, and no "I can\'t do any of these"', async () => {
      await mount(step(STATE));
      await settle();
      await click(byText('I can’t do this'));
      await click($('.opt[data-id=shot]'));
      await click($('[data-main]'));
      expect($$('.opt').map((o) => o.getAttribute('data-id'))).toEqual(['photo', 'web', 'send']);
      expect(byText('I can’t do any of these')).toBeUndefined();
      await click($('.opt[data-id=send]'));
      await click($('[data-main]'));
      expect(line()).toBe('Let’s add it in Chrome. No sign-in needed.');
      expect(container.textContent).not.toMatch(/Messenger/);
   });

   it('the send page: "I sent it" → not yet ("I don\'t see it yet") → Check again → readable → on (proof_in)', async () => {
      const onDone = vi.fn();
      await mount(step(STATE, onDone, { startView: 'browser' }));
      await settle();
      expect(byText('I sent it')).toBeUndefined();
      send.opened = 0;
      await click(byText('Open in Chrome'));
      expect(send.opened).toBe(1);
      expect(line()).toBe('I’m waiting for your file. Then we go on.');
      api.fetchProofStatus.mockResolvedValueOnce('none');
      await click(byText('I sent it'));
      expect(api.fetchProofStatus).toHaveBeenCalledWith('t'.repeat(32));
      expect(line()).toBe('I don’t see it yet. It can take a minute.');
      expect(byText('Check again')).toBeTruthy();
      expect(byText('I’ll come back later')).toBeTruthy();
      expect(onDone).not.toHaveBeenCalled();
      api.fetchProofStatus.mockResolvedValueOnce('unreadable');
      await click(byText('Check again'));
      expect(line()).toBe('I got it, but I can’t use it as proof. Send your Transactions list or a payslip.');
      api.fetchProofStatus.mockResolvedValueOnce('readable');
      await click(byText('Check again'));
      expect(line()).toBe('Got it! Thank you.');
      await settle(1600);
      expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ status: 'proof_in' }));
   });

   it('the send page in another browser: this card goes on by itself when they come back', async () => {
      const onDone = vi.fn();
      await mount(step(STATE, onDone, { startView: 'browser' }));
      await settle();
      await click(byText('Open in Chrome'));
      const back = async () => {
         await act(async () => document.dispatchEvent(new Event('visibilitychange')));
         await settle();
      };
      // An older paper that was no proof says nothing about the one on its way.
      api.fetchProofStatus.mockResolvedValueOnce('unreadable');
      await back();
      expect(line()).toBe('I’m waiting for your file. Then we go on.');
      api.fetchProofStatus.mockResolvedValueOnce('checking');
      await back();
      expect(line()).toBe('I have your files! I’m still reading them.');
      api.fetchProofStatus.mockResolvedValueOnce('readable');
      await back();
      expect(line()).toBe('Got it! Thank you.');
      await settle(1600);
      expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ status: 'proof_in' }));
   });

   it('on an iPhone it says Safari; in a real browser the send page opens here or by its link', async () => {
      send.browser = 'Safari';
      await mount(step(STATE, vi.fn(), { startView: 'browser' }));
      await settle();
      expect(byText('Open in Safari')?.getAttribute('data-main')).toBe('1');
      // The menu opens the address showing: the send link while the guide is up, this page again once the proof is seen.
      const here = window.location.pathname;
      await click(byText('Open in Safari'));
      expect(window.location.pathname).toBe('/send/' + 'a'.repeat(24));
      api.fetchProofStatus.mockResolvedValueOnce('checking');
      await act(async () => document.dispatchEvent(new Event('visibilitychange')));
      await settle();
      expect(line()).toBe('I have your files! I’m still reading them.');
      expect(window.location.pathname).toBe(here);
      await act(async () => root.unmount());
      root = createRoot(container);
      send.browser = null;
      await mount(step(STATE, vi.fn(), { startView: 'browser' }));
      await settle();
      expect(byText('Open my send page')?.getAttribute('data-main')).toBe('1');
      expect(byText('Copy my link')).toBeTruthy();
      send.browser = 'Chrome';
   });

   it('OUR read keeps failing: the files they already added go in as their proof, never a third ask and never the chat', async () => {
      const onDone = vi.fn();
      docs.uploadIncomeDocuments.mockResolvedValueOnce({ ok: true, count: 1, id: 'd-1' });
      api.readStatement.mockResolvedValue(null);
      await mount(step(STATE, onDone));
      await settle();
      const page = png('gcash-page.png');
      await addFiles([page]);
      await click(byText('Try again'));
      await click(byText('Try again'));
      await click(byText('Continue'));
      expect(docs.uploadIncomeDocuments).toHaveBeenCalledWith([page], { onFileDone: expect.any(Function) });
      expect(line()).toBe('I have your files! I’m still reading them.');
      expect(container.textContent).not.toMatch(/Messenger/);
      api.fetchProofStatus.mockResolvedValueOnce('readable');
      await act(async () => document.dispatchEvent(new Event('visibilitychange')));
      await settle(1700);
      expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ status: 'proof_in' }));
   });

   it('"It is mine. The name is different." is asked once: the next page with that name is taken', async () => {
      const other = (days: number) => ({ ...good(), problem: 'other_name', coverage: cov(days) });
      await mount(step(STATE));
      await settle();
      api.readStatement.mockResolvedValueOnce(other(12));
      await addFiles([png()]);
      expect(line()).toBe('This one has another name on it. I need the one in your name.');
      await click(byText('It is mine. The name is different.'));
      api.readStatement.mockResolvedValueOnce(other(12));
      await addFiles([png('q.png')]);
      expect(line()).not.toBe('This one has another name on it. I need the one in your name.');
   });

   it('"I\'ll come back later": saved, no way on without proof; Check again still there', async () => {
      const onDone = vi.fn();
      await mount(step(STATE, onDone, { startView: 'browser' }));
      await settle();
      await click(byText('Open in Chrome'));
      api.fetchProofStatus.mockResolvedValueOnce('checking');
      await click(byText('I sent it'));
      await click(byText('I’ll come back later'));
      expect(line()).toBe('Okay! Your answers are saved. Send it when you can, then come back. I’ll remind you.');
      expect(byText('Check again')).toBeTruthy();
      expect(container.textContent).toContain('Your application is sent once your proof is in.');
      expect(onDone).not.toHaveBeenCalled();
   });

   it('the server refused the send: firm from the first card (level 3), the meter low', async () => {
      await mount(step(STATE, vi.fn(), { startMisses: 3 }));
      await settle();
      expect(line()).toMatch(/^I can’t send your application without income proof/);
      expect(pose()).toContain('h-serious');
      expect(byText('Add proof')).toBeTruthy();
      expect(byText('Send it another way')).toBeTruthy();
      expect(zone()).toBe('low');
   });
});

describe("switch off (proof_required false): today's cards exactly", () => {
   it('a wrong document opens today\'s card; no meter; "None of these" still ends with a person', async () => {
      const onDone = vi.fn();
      await mount(step(OFF, onDone));
      await settle();
      expect($('[data-testid=chances-meter]')).toBeNull();
      api.readStatement.mockResolvedValueOnce(wrong('home'));
      await addFiles([png()]);
      expect(line()).toBe('This looks like a photo. I need the list of money in and out.');
      expect($('[data-testid=interview-scene]')?.getAttribute('data-card')).toBe('st-wrong');
      expect($('[data-testid=wrong-sent]')).toBeNull();
      await root.unmount();
      root = createRoot(container);
      await mount(step(OFF, onDone));
      await settle();
      await click(byText('I can’t do this'));
      await click($('.opt[data-id=none]'));
      await click($('[data-main]'));
      expect(line()).toBe('No problem. Pick another way.');
      await click(byText('None of these'));
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'no_statement');
      expect(line()).toBe('Thank you. A teammate will look at it.');
   });
   it('a missing proof_required (an older server) is off', async () => {
      const old: Partial<StatementState> = { ...STATE };
      delete old.proof_required;
      await mount(step(old as StatementState));
      await settle();
      expect($('[data-testid=chances-meter]')).toBeNull();
   });
});
