// Statement step cards (jsdom, reduced motion so each line is complete at once), with the API mocked:
// the first card, the how-to only when asked / after 60 s / after a wrong document, the upload card's coverage
// sentences and buttons, a locked file, a blank screenshot, other proof → a person, the loan-request front,
// one purple button per card, nothing red, no banned word on any card visited.
import { act, createElement as h, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.setConfig({ testTimeout: 30_000 });

const api = vi.hoisted(() => ({
   fetchStatementState: vi.fn(),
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
vi.mock('@/components/support/MessengerChatButton', () => ({ messengerSupportLinkProps: () => ({ href: '#m', onClick: () => undefined }) }));

import StatementStep from '@/components/statement/StatementStep';
import type { StatementState } from '@/lib/statement/machine';

const BANNED = /\b(wallet|loan shark|tier|score|rejected|gambling|desperate|lying)\b/i;
let container: HTMLDivElement;
let root: Root;
const seen: string[] = [];
const htmls: string[] = [];
const mount = async (el: ReactElement) => {
   await act(async () => root.render(el));
};
const $ = (s: string) => container.querySelector(s) as HTMLElement | null;
const $$ = (s: string) => Array.from(container.querySelectorAll(s)) as HTMLElement[];
const line = () => $$('[data-testid=dialogue] .line').map((l) => l.getAttribute('aria-label')).join(' ');
const settle = async (ms = 30) => {
   await act(async () => {
      await new Promise((r) => setTimeout(r, ms));
   });
   seen.push(container.textContent ?? '', line());
   htmls.push(container.innerHTML);
};
const click = async (el: HTMLElement | null | undefined) => {
   if (!el) throw new Error(`nothing to click in: ${container.textContent}`);
   await act(async () => el.click());
   await settle();
};
const byText = (t: string | RegExp) => $$('button, a').find((b) => (typeof t === 'string' ? b.textContent?.trim() === t : t.test(b.textContent ?? '')));
const addFiles = async (list: File[]) => {
   const input = ($('[data-testid=statement-file-input]') ?? $('[data-testid=file-input]')) as HTMLInputElement;
   await act(async () => {
      Object.defineProperty(input, 'files', { value: list, configurable: true });
      input.dispatchEvent(new Event('change', { bubbles: true }));
   });
   await settle(60);
};
const png = (n = 'p.png') => new File(['x'], n, { type: 'image/png' });
const pdf = (n = 's.pdf') => new File(['%PDF'], n, { type: 'application/pdf' });
const typeInto = async (el: HTMLInputElement, value: string) => {
   await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
   });
};
const oneMain = () => expect($$('[data-main]').length).toBeLessThanOrEqual(1);

const STATE: StatementState = { required: true, stale: true, last_at: null, reason: 'never', source_hint: null, min_days: 28, refresh_days: 30, open_id: null, test: false };
const cov = (seenR: Array<[string, string]>, need: Array<[string, string]>, days: number) => ({
   days,
   complete: days >= 28,
   all: days >= 30,
   seen: seenR.map(([from, to]) => ({ from, to })),
   need: need.map(([from, to]) => ({ from, to })),
   window: { from: '2026-11-01', to: '2026-11-30' }
});
const reply = (o: Record<string, unknown>) => ({ ok: true, files: [{ path: 'u/statement-0.png', from: null, to: null, problem: null }], problem: null, doc_word: null, locked_path: null, ...o });

beforeEach(() => {
   container = document.createElement('div');
   document.body.appendChild(container);
   root = createRoot(container);
   window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
   seen.length = 0;
   htmls.length = 0;
   for (const f of Object.values(api)) f.mockReset();
   api.openStatement.mockImplementation(async () => 'st-1');
   api.markStatement.mockImplementation(async () => true);
   api.uploadStatementFiles.mockImplementation(async (_w: unknown, f: File[]) => f.map((_x, i) => `u/statement-${i}.png`));
   api.hasOwnVideo.mockImplementation(async () => false);
   blank.isBlankImageFile.mockReset();
   blank.isBlankImageFile.mockImplementation(async () => false);
});
afterEach(async () => {
   await act(async () => root.unmount());
   container.remove();
   vi.clearAllMocks();
   vi.useRealTimers();
   // Every card visited: no banned word, nothing red.
   for (const t of seen) expect(t).not.toMatch(BANNED);
   for (const x of htmls) {
      expect(x).not.toMatch(/class="[^"]*\b(red|danger|error)\b/);
      expect(x).not.toMatch(/#f00\b|#ff0000|color:\s*red/i);
      // One purple main button per card, at most.
      expect((x.match(/data-main="1"/g) ?? []).length).toBeLessThanOrEqual(1);
   }
});

describe('the button that opens their photos', () => {
   it('says it is opening on the first tap, and is itself again after a moment', async () => {
      await mount(h(StatementStep, { context: 'registration', lang: 'en', state: { ...STATE, source_hint: 'gcash' }, token: 'a'.repeat(32), onDone: vi.fn() }));
      await settle();
      await click(byText('Show me how'));
      await click(byText('My app can’t make a file'));
      await click(byText('Add your pages'));
      expect($('[data-main]')?.textContent).toBe('Opening your photos…');
      expect($('[data-main]')?.hasAttribute('disabled')).toBe(true);
      await settle(1600);
      expect($('[data-main]')?.textContent).toBe('Add your pages');
   });
});

describe('a quiet account: it still helps, and she asks once for the one they use most', () => {
   const full = () => cov([['2026-11-01', '2026-11-30']], [], 30);
   it('the first card says a little-used account still helps', async () => {
      await mount(h(StatementStep, { context: 'registration', lang: 'en', state: STATE, token: 'a'.repeat(32), onDone: vi.fn() }));
      await settle();
      expect(container.textContent).toContain('Don’t use it much? It still helps us');
   });
   it('little money in: Send shows the second-account card first; adding Maya joins the same statement, then it is sent', async () => {
      await mount(h(StatementStep, { context: 'registration', lang: 'en', state: STATE, token: 'a'.repeat(32), onDone: vi.fn() }));
      await settle();
      api.readStatement.mockResolvedValueOnce(reply({ coverage: full(), seen: { money_in: 0, rows: 3 } }));
      await addFiles([png()]);
      await click(byText('Send 1 page'));
      expect(api.submitStatement).not.toHaveBeenCalled();
      expect(line()).toContain('still helps us, even if you don’t use it much.');
      expect(line()).toContain('Show me the one you use most too.');
      expect(byText('Add another account')?.hasAttribute('data-main')).toBe(true);
      expect(byText('This is the only one I use')).toBeTruthy();
      oneMain();
      await click(byText('Add another account'));
      expect(line()).toBe('Which one do you use most?');
      await click($('.chip[data-app=maya]'));
      await click($('[data-main]'));
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'second_account', 'maya');
      expect(api.markStatement).not.toHaveBeenCalledWith('st-1', 'source_app', 'maya');
      api.readStatement.mockResolvedValueOnce(reply({ coverage: full(), seen: { money_in: 42000, rows: 61 } }));
      await addFiles([png('m.png')]);
      api.submitStatement.mockResolvedValueOnce({ status: 'complete', income_in_php: 42000, days_covered: 30, bet_total_php: 0, bet_name: null });
      await click(byText('Send 2 pages'));
      expect(api.submitStatement).toHaveBeenCalledWith('st-1');
   });
   it('"This is the only one I use": marked for the team, then sent as it is, never asked twice', async () => {
      await mount(h(StatementStep, { context: 'loan_request', lang: 'en', state: STATE, onDone: vi.fn() }));
      await settle();
      api.readStatement.mockResolvedValueOnce(reply({ coverage: full(), seen: { money_in: 800, rows: 12 } }));
      await addFiles([png()]);
      await click(byText('Send 1 page'));
      api.submitStatement.mockResolvedValueOnce({ status: 'complete', income_in_php: 800, days_covered: 30, bet_total_php: 0, bet_name: null });
      await click(byText('This is the only one I use'));
      await settle(60);
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'second_account', 'none');
      expect(api.submitStatement).toHaveBeenCalledWith('st-1');
   });
   it('the full month is in and the second account’s picture is refused: Send is still there, and it sends', async () => {
      await mount(h(StatementStep, { context: 'registration', lang: 'en', state: STATE, token: 'a'.repeat(32), onDone: vi.fn() }));
      await settle();
      api.readStatement.mockResolvedValueOnce(reply({ coverage: full(), seen: { money_in: 800, rows: 12 } }));
      await addFiles([png()]);
      await click(byText('Send 1 page'));
      await click(byText('Add another account'));
      await click($('.chip[data-app=maya]'));
      await click($('[data-main]'));
      // On the steps for the second account already: they may not have it after all.
      expect(byText('Send 1 page')).toBeTruthy();
      oneMain();
      api.readStatement.mockResolvedValueOnce(
         reply({ files: [{ path: 'u/statement-0.png', from: null, to: null, problem: 'unreadable' }], problem: 'unreadable', coverage: full(), seen: { money_in: 800, rows: 12 } })
      );
      await addFiles([png('m.png')]);
      expect(line()).toContain('I can’t read this one.');
      expect(byText('Add it again')?.hasAttribute('data-main')).toBe(true);
      oneMain();
      api.submitStatement.mockResolvedValueOnce({ status: 'complete', income_in_php: 800, days_covered: 30, bet_total_php: 0, bet_name: null });
      await click(byText('Send 1 page'));
      expect(api.submitStatement).toHaveBeenCalledWith('st-1');
   });
   it('the full month is in and one more page is the wrong paper: Send stays, with proof required too', async () => {
      for (const proof_required of [false, true]) {
         api.submitStatement.mockReset();
         await mount(h(StatementStep, { key: String(proof_required), context: 'registration', lang: 'en', state: { ...STATE, proof_required }, token: 'a'.repeat(32), onDone: vi.fn() }));
         await settle();
         api.readStatement.mockResolvedValueOnce(reply({ coverage: full(), seen: { money_in: 42000, rows: 61 } }));
         await addFiles([png()]);
         api.readStatement.mockResolvedValueOnce(
            reply({ files: [{ path: 'u/statement-0.png', from: null, to: null, problem: 'wrong_doc' }], problem: 'wrong_doc', doc_word: 'photo', doc_kind: 'other', coverage: full(), seen: { money_in: 42000, rows: 61 } })
         );
         await addFiles([png('w.png')]);
         oneMain();
         api.submitStatement.mockResolvedValueOnce({ status: 'complete', income_in_php: 42000, days_covered: 30, bet_total_php: 0, bet_name: null });
         await click(byText('Send 1 page'));
         expect(api.submitStatement, `proof_required ${proof_required}`).toHaveBeenCalledWith('st-1');
      }
   });
   it('days still missing: a refused picture shows no Send', async () => {
      await mount(h(StatementStep, { context: 'registration', lang: 'en', state: STATE, token: 'a'.repeat(32), onDone: vi.fn() }));
      await settle();
      const part = cov([['2026-11-14', '2026-11-30']], [['2026-11-01', '2026-11-13']], 17);
      api.readStatement.mockResolvedValueOnce(reply({ coverage: part }));
      await addFiles([png()]);
      api.readStatement.mockResolvedValueOnce(reply({ files: [{ path: 'u/statement-0.png', from: null, to: null, problem: 'unreadable' }], problem: 'unreadable', coverage: part }));
      await addFiles([png('b.png')]);
      expect(line()).toContain('I can’t read this one.');
      expect(byText(/^Send /)).toBeUndefined();
   });
   it('an account in another money (Wise, Australian dollars): still asked for the one they spend from', async () => {
      // Pay lands on Wise and is spent from another account. In pesos it is plenty of money, so never "I don't see much".
      await mount(h(StatementStep, { context: 'registration', lang: 'en', state: STATE, token: 'a'.repeat(32), onDone: vi.fn() }));
      await settle();
      api.readStatement.mockResolvedValueOnce(reply({ coverage: full(), seen: { money_in: 48000, rows: 40, foreign: true }, intake_read: { currency: 'PHP' } }));
      await addFiles([png()]);
      await click(byText('Send 1 page'));
      expect(api.submitStatement).not.toHaveBeenCalled();
      expect(line()).toContain('Which account do you spend from? Show me that one too.');
      expect(line()).not.toMatch(/see much money|use it much/);
      expect(container.textContent).toContain('GCash, Maya or your bank');
      oneMain();
      await click(byText('Add another account'));
      expect(line()).toBe('Which one do you spend from?');
      await click($('.chip[data-app=gcash]'));
      await click($('[data-main]'));
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'second_account', 'gcash');
      // Their GCash is in the same statement now: the server no longer says foreign, and nobody is asked twice.
      api.readStatement.mockResolvedValueOnce(reply({ coverage: full(), seen: { money_in: 48000, rows: 90 } }));
      await addFiles([png('g.png')]);
      api.submitStatement.mockResolvedValueOnce({ status: 'complete', income_in_php: 48000, days_covered: 30, bet_total_php: 0, bet_name: null });
      await click(byText('Send 2 pages'));
      expect(api.submitStatement).toHaveBeenCalledWith('st-1');
   });
   it('enough money moving, or a reader that does not say: sent straight away', async () => {
      await mount(h(StatementStep, { context: 'registration', lang: 'en', state: STATE, token: 'a'.repeat(32), onDone: vi.fn() }));
      await settle();
      api.readStatement.mockResolvedValueOnce(reply({ coverage: full() }));
      await addFiles([png()]);
      api.submitStatement.mockResolvedValueOnce({ status: 'complete', income_in_php: 0, days_covered: 30, bet_total_php: 0, bet_name: null });
      await click(byText('Send 1 page'));
      expect(api.submitStatement).toHaveBeenCalledWith('st-1');
   });
});

describe('registration: knows how → two uploads → Send → one sentence → done', () => {
   it('the ask, then coverage sentences after each file, then Send, the reading card, what came in, done', async () => {
      const onDone = vi.fn();
      await mount(h(StatementStep, { context: 'registration', lang: 'en', state: STATE, token: 'a'.repeat(32), onDone }));
      await settle();
      expect(line()).toContain('This helps us say yes faster. Everyone does this.');
      expect(container.textContent).toContain('From GCash, Maya, your bank or pay app');
      // File first (2026-12-21): the file is named as the best; the gold opens the steps, adding now is the link.
      expect(container.textContent).toContain('Best: a PDF. Last month’s is fine');
      expect(container.textContent).not.toMatch(/screenshot/i);
      expect(byText('Show me how')?.hasAttribute('data-main')).toBe(true);
      expect(byText('I already have it')).toBeTruthy();
      expect(byText('I can’t do this')).toBeTruthy();
      oneMain();
      expect(api.openStatement).toHaveBeenCalledWith('registration', null);
      api.readStatement.mockResolvedValueOnce(reply({ coverage: cov([['2026-11-12', '2026-11-28']], [['2026-11-01', '2026-11-11'], ['2026-11-29', '2026-11-30']], 17) }));
      await addFiles([png('1.png'), png('2.png')]);
      expect(api.uploadStatementFiles).toHaveBeenCalledWith({ context: 'registration', token: 'a'.repeat(32) }, expect.any(Array), expect.any(Function));
      expect(line()).toContain('I can see 12 Nov to 28 Nov.');
      expect(line()).toContain('I still need 1 Nov to 11 Nov and 29 Nov to 30 Nov.');
      expect(container.textContent).toContain('Seen: 12 Nov to 28 Nov');
      expect($$('.cov u')).toHaveLength(1);
      expect(byText('Add more pages')?.hasAttribute('data-main')).toBe(true);
      expect(byText('That is all I have')).toBeTruthy();
      oneMain();
      api.readStatement.mockResolvedValueOnce(reply({ coverage: cov([['2026-11-01', '2026-11-30']], [], 30) }));
      await addFiles([png('3.png')]);
      expect(line()).toContain('I can see all 30 days. Thank you!');
      expect(byText('Send 3 pages')?.hasAttribute('data-main')).toBe(true);
      api.submitStatement.mockResolvedValueOnce({ status: 'complete', income_in_php: 11800, days_covered: 30, bet_total_php: 0, bet_name: null });
      await click(byText('Send 3 pages'));
      expect(api.submitStatement).toHaveBeenCalledWith('st-1');
      expect($('.ivx')?.getAttribute('data-card')).toBe('st-read');
      for (let i = 0; i < 5; i++) await settle(1400);
      expect(line()).toBe('I see about ₱11,800 came in this month.');
      await click(byText('Next'));
      await settle(1700);
      expect(line()).toBe('One last question: who uses this account?');
      expect(byText('Continue')).toBeFalsy();
      await click(byText('Only me'));
      await click($('[data-main]'));
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'used_by', 'me');
      await settle(1700);
      expect(line()).toBe('All set. Thank you!');
      await click(byText('Continue'));
      expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ status: 'complete', statementId: 'st-1', paths: expect.arrayContaining(['u/statement-0.png']) }));
   });
   it('"That is all I have": marked, then sent as partial', async () => {
      await mount(h(StatementStep, { context: 'registration', lang: 'en', state: STATE, token: 'a'.repeat(32), onDone: vi.fn() }));
      await settle();
      api.readStatement.mockResolvedValueOnce(reply({ coverage: cov([['2026-11-14', '2026-11-30']], [['2026-11-01', '2026-11-13']], 17) }));
      await addFiles([png()]);
      api.submitStatement.mockResolvedValueOnce({ status: 'partial', income_in_php: 0, days_covered: 17, bet_total_php: 0, bet_name: null });
      await click(byText('That is all I have'));
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'that_is_all');
      expect(api.submitStatement).toHaveBeenCalled();
      for (let i = 0; i < 5; i++) await settle(1400);
      expect(line()).toBe('One last question: who uses this account?');
      await click(byText('Me and someone else'));
      await click($('[data-main]'));
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'used_by', 'me_and_other');
      await settle(1700);
      expect(line()).toBe('Thank you. A teammate may ask for the rest.');
   });
});

describe('the how-to: only when asked', () => {
   it('the gold "Show me how" → Which one? → GCash → its FILE steps (no tabs, not marked as asked); the choice is remembered', async () => {
      await mount(h(StatementStep, { context: 'registration', lang: 'en', state: STATE, token: 't'.repeat(32), onDone: vi.fn() }));
      await settle();
      await click(byText('Show me how'));
      // The normal way in now: the howto column keeps meaning "asked for help".
      expect(api.markStatement).not.toHaveBeenCalledWith('st-1', 'howto', expect.anything());
      expect(line()).toBe('Which one do you use?');
      expect($$('.chip').map((c) => c.textContent)).toEqual(['GGCash', 'MMaya', 'BBPI', 'BBDO', 'UUnionBank', 'LLandbank', '+Other']);
      expect(($('[data-main]') as HTMLButtonElement).disabled).toBe(true);
      await click($('.chip[data-app=gcash]'));
      await click($('[data-main]'));
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'source_app', 'gcash');
      expect(line()).toBe('Here is how to get it from GCash.');
      // Screenshots are no longer an equal tab next to the file.
      expect($$('[role=tab]')).toHaveLength(0);
      expect($$('.stepc')).toHaveLength(5);
      for (const s of $$('.stepc p span')) expect((s.textContent ?? '').split(/\s+/).length).toBeLessThanOrEqual(10);
      expect($$('.stepc em')[0].textContent).toBe('Example');
      expect(container.textContent).toContain('Your GCash Transaction History');
      expect(container.textContent).not.toContain('Reviewer');
      expect(byText('Add the file')?.hasAttribute('data-main')).toBe(true);
      expect(byText('My file needs a password')).toBeTruthy();
      expect(byText('See it done')).toBeUndefined();
      oneMain();
      // "My app can't make a file": the screenshot steps, and plainly what they must show.
      await click(byText('My app can’t make a file'));
      expect($$('.stepc')).toHaveLength(3);
      expect(container.textContent).toContain('All of the last 30 days');
      expect(container.textContent).toContain('Amount and balance showing, nothing cut off');
      expect(byText('Add your pages')?.hasAttribute('data-main')).toBe(true);
      expect(byText('My phone won’t let me screenshot')).toBeTruthy();
      oneMain();
      // Recorded through the same route mark as before (the server allows only its known values).
      api.readStatement.mockResolvedValueOnce(reply({ coverage: cov([['2026-11-01', '2026-11-30']], [], 30) }));
      await click(byText('Add your pages'));
      await addFiles([png()]);
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'route', 'screenshots');
   });
   it('screenshots → "Get the GCash file instead" brings the file steps back; the file is marked as the file route', async () => {
      await mount(h(StatementStep, { context: 'registration', lang: 'en', state: { ...STATE, source_hint: 'gcash' }, token: 't'.repeat(32), onDone: vi.fn() }));
      await settle();
      await click(byText('Show me how'));
      expect(line()).toBe('Here is how to get it from GCash.');
      await click(byText('My app can’t make a file'));
      expect(byText('Add your pages')).toBeTruthy();
      await click(byText('Get the GCash file instead'));
      expect($$('.stepc')).toHaveLength(5);
      expect(container.textContent).not.toContain('All of the last 30 days');
      api.readStatement.mockResolvedValueOnce(reply({ coverage: cov([['2026-11-01', '2026-11-30']], [], 30) }));
      await click(byText('Add the file'));
      await addFiles([pdf()]);
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'route', 'file');
   });
   it('pictures added from the file steps are marked as screenshots (the files decide, as the server does)', async () => {
      await mount(h(StatementStep, { context: 'registration', lang: 'en', state: { ...STATE, source_hint: 'gcash' }, token: 't'.repeat(32), onDone: vi.fn() }));
      await settle();
      await click(byText('Show me how'));
      api.readStatement.mockResolvedValueOnce(reply({ coverage: cov([['2026-11-01', '2026-11-30']], [], 30) }));
      await click(byText('Add the file'));
      await addFiles([png()]);
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'route', 'screenshots');
      expect(api.markStatement).not.toHaveBeenCalledWith('st-1', 'route', 'file');
   });
   it('an app with no statement file (BDO, Maya): screenshots as the normal steps, with what they must show, no "can\'t make a file"', async () => {
      for (const [hint, appName] of [['bdo', 'BDO'], ['maya', 'Maya']] as const) {
         await mount(h(StatementStep, { context: 'registration', lang: 'en', state: { ...STATE, source_hint: hint }, token: 't'.repeat(32), onDone: vi.fn() }));
         await settle();
         await click(byText('Show me how'));
         expect(line()).toBe(`Here is how to get it from ${appName}.`);
         expect(container.textContent).toContain('All of the last 30 days');
         expect(container.textContent).toContain('Amount and balance showing, nothing cut off');
         expect(byText('Add your pages')?.hasAttribute('data-main')).toBe(true);
         expect(byText('My app can’t make a file')).toBeUndefined();
         expect(byText('My phone won’t let me screenshot')).toBeTruthy();
         await act(async () => root.unmount());
         root = createRoot(container);
      }
   });
   it('Taglish: the file steps and the way to screenshots', async () => {
      await mount(h(StatementStep, { context: 'registration', lang: 'fil', state: { ...STATE, source_hint: 'gcash' }, token: 't'.repeat(32), onDone: vi.fn() }));
      await settle();
      expect(container.textContent).toContain('Mas maganda: PDF. Okay ang last month');
      expect(byText('Meron na ako')).toBeTruthy();
      await click(byText('Ipakita kung paano'));
      expect(byText('Ilagay ang file')?.hasAttribute('data-main')).toBe(true);
      await click(byText('Walang file sa app ko'));
      expect(container.textContent).toContain('Buong huling 30 araw');
      expect(container.textContent).toContain('Kita ang halaga at balance, walang putol');
   });
   it('reviewer marker only in test mode, only on unchecked routes; her own video only when the file exists (tap to play, muted)', async () => {
      api.hasOwnVideo.mockResolvedValue(true);
      await mount(h(StatementStep, { context: 'registration', lang: 'en', state: { ...STATE, test: true, source_hint: 'gcash' }, token: 't'.repeat(32), onDone: vi.fn() }));
      await settle();
      await click(byText('Show me how'));
      expect(line()).toBe('Here is how to get it from GCash.');
      expect(container.textContent).not.toContain('Reviewer: not checked on a phone yet');
      await click(byText('My app can’t make a file'));
      expect(container.textContent).toContain('Reviewer: not checked on a phone yet');
      expect($('video')).toBeNull();
      await click(byText('See it done'));
      const v = $('video') as HTMLVideoElement;
      expect(v.muted).toBe(true);
      expect(v.autoplay).toBe(false);
   });
   it('after 60 s with nothing added she offers to show how', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      await mount(h(StatementStep, { context: 'registration', lang: 'en', state: STATE, token: 't'.repeat(32), onDone: vi.fn() }));
      await settle();
      expect(line()).not.toBe('Need help? I can show you how.');
      await act(async () => {
         vi.advanceTimersByTime(60_000);
      });
      await settle();
      expect(line()).toBe('Need help? I can show you how.');
      // Still one gold "Show me how" (now the first card's main button); after the nudge it is marked idle_60s.
      expect($$('button').filter((b) => b.textContent?.trim() === 'Show me how')).toHaveLength(1);
      await click(byText('Show me how'));
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'howto', 'idle_60s');
      expect(line()).toBe('Which one do you use?');
   });
   it('a wrong document (a payslip): its word, then "Show me how" opens the remembered app\'s steps', async () => {
      await mount(h(StatementStep, { context: 'registration', lang: 'en', state: { ...STATE, source_hint: 'maya' }, token: 't'.repeat(32), onDone: vi.fn() }));
      await settle();
      api.readStatement.mockResolvedValueOnce(reply({ problem: 'wrong_doc', doc_word: 'payslip', files: [{ path: 'u/statement-0.png', from: null, to: null, problem: 'wrong_doc' }], coverage: cov([], [['2026-11-01', '2026-11-30']], 0) }));
      await addFiles([png()]);
      expect(line()).toBe('This looks like a payslip. I need the list of money in and out.');
      expect(byText('I know how. Add the right one')).toBeTruthy();
      await click(byText('Show me how'));
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'howto', 'wrong_doc');
      expect(line()).toBe('Here is how to get it from Maya.');
   });
});

describe('problems, kindly', () => {
   it('a locked PDF the server could not open: asks for the FILE password (3 tries), sends it once with the read', async () => {
      await mount(h(StatementStep, { context: 'loan_request', lang: 'en', state: STATE, onDone: vi.fn() }));
      await settle();
      api.readStatement.mockResolvedValueOnce(reply({ problem: 'locked', locked_path: 'u/statement-0.pdf', files: [{ path: 'u/statement-0.pdf', from: null, to: null, problem: 'locked' }], coverage: cov([], [['2026-11-01', '2026-11-30']], 0) }));
      await addFiles([pdf()]);
      expect(line()).toBe('This file is locked. What is its password?');
      expect(container.textContent).toContain('I only use it to open this file. Never your MPIN or login.');
      const field = $('input.field') as HTMLInputElement;
      expect(field.type).toBe('text');
      expect(field.getAttribute('autocomplete')).toBe('off');
      expect(field.getAttribute('autocapitalize')).toBe('none');
      api.readStatement.mockResolvedValueOnce(reply({ problem: 'locked', locked_path: 'u/statement-0.pdf', coverage: cov([], [], 0) }));
      await typeInto(field, 'nope1234');
      await click($('[data-main]'));
      expect(api.readStatement).toHaveBeenLastCalledWith('st-1', ['u/statement-0.pdf'], { password: 'nope1234' });
      expect(line()).toBe('That did not open it. Try once more?');
      api.readStatement.mockResolvedValueOnce(reply({ coverage: cov([['2026-11-01', '2026-11-30']], [], 30) }));
      await typeInto($('input.field') as HTMLInputElement, 'delacruz1234');
      await click($('[data-main]'));
      expect(line()).toBe('I can see all 30 days. Thank you!');
      expect(container.textContent).not.toContain('delacruz1234');
   });
   it('a locked GCash PDF: asks which number the GCash is under, never for a "password"; after a miss the password is an option', async () => {
      await mount(h(StatementStep, { context: 'loan_request', lang: 'en', state: { ...STATE, source_hint: 'gcash' }, onDone: vi.fn() }));
      await settle();
      const locked = reply({ problem: 'locked', locked_path: 'u/statement-0.pdf', coverage: cov([], [], 0) });
      api.readStatement.mockResolvedValueOnce(locked);
      await addFiles([pdf()]);
      expect(line()).toBe('This file is locked. Which number is your GCash under?');
      expect(container.textContent).toContain('GCash locks this file with your name and number. That is why I ask.');
      expect(container.textContent).not.toMatch(/password/i);
      const field = $('input.field') as HTMLInputElement;
      expect(field.getAttribute('aria-label')).toBe('Your GCash number');
      expect(field.inputMode).toBe('tel');
      expect(field.closest('.ph-no-capture[data-clarity-mask]')).toBeTruthy();
      await typeInto(field, '0917');
      expect(($('[data-main]') as HTMLButtonElement).disabled).toBe(true);
      api.readStatement.mockResolvedValueOnce(locked);
      await typeInto(field, '0917 555 0134');
      await click($('[data-main]'));
      expect(api.readStatement).toHaveBeenLastCalledWith('st-1', ['u/statement-0.pdf'], { password: '0917 555 0134' });
      expect(line()).toBe('That did not open it. Try once more?');
      await click(byText('I know the file’s password'));
      const own = $('input.field') as HTMLInputElement;
      expect(own.getAttribute('aria-label')).toBe('File password');
      api.readStatement.mockResolvedValueOnce(reply({ coverage: cov([['2026-11-01', '2026-11-30']], [], 30) }));
      await typeInto(own, 'reyes0134');
      await click($('[data-main]'));
      expect(line()).toBe('I can see all 30 days. Thank you!');
   });
   it('a locked PDF: "Send screenshots instead" opens the picker right away, no try used', async () => {
      await mount(h(StatementStep, { context: 'loan_request', lang: 'en', state: { ...STATE, source_hint: 'gcash' }, onDone: vi.fn() }));
      await settle();
      api.readStatement.mockResolvedValueOnce(reply({ problem: 'locked', locked_path: 'u/statement-0.pdf', coverage: cov([], [], 0) }));
      await addFiles([pdf()]);
      const opened = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
      await click(byText('Send screenshots instead'));
      expect(opened).toHaveBeenCalled();
      opened.mockRestore();
      expect(api.readStatement).toHaveBeenCalledTimes(1);
      expect($('input.field')).toBeNull();
   });
   it('three wrong tries → the other ways (a copy without a password, screenshots, a photo)', async () => {
      await mount(h(StatementStep, { context: 'loan_request', lang: 'en', state: STATE, onDone: vi.fn() }));
      await settle();
      const locked = reply({ problem: 'locked', locked_path: 'u/statement-0.pdf', coverage: cov([], [], 0) });
      api.readStatement.mockResolvedValue(locked);
      await addFiles([pdf()]);
      for (let i = 0; i < 3; i++) {
         await typeInto($('input.field') as HTMLInputElement, `x${i}`);
         await click($('[data-main]'));
      }
      expect(line()).toBe('No problem. Let’s do it another way.');
      expect($$('.opt').map((o) => o.textContent)).toEqual(['Save a copy without a passwordOpen the PDF › Share or Print › Save as PDF', 'Screenshot every page', 'Photo with another phone']);
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'problem', 'password_failed');
   });
   it('a blank screenshot (screenshots blocked): not sent; other ways in order, the app\'s own file first', async () => {
      blank.isBlankImageFile.mockResolvedValueOnce(true);
      await mount(h(StatementStep, { context: 'registration', lang: 'en', state: { ...STATE, source_hint: 'gcash' }, token: 't'.repeat(32), onDone: vi.fn() }));
      await settle();
      await addFiles([png('black.png')]);
      expect(api.uploadStatementFiles).not.toHaveBeenCalled();
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'problem', 'blank');
      expect(line()).toBe('That came out blank. Your app may block screenshots.');
      await click(byText('See other ways'));
      expect(line()).toContain('Your app keeps its screen private. Not your fault!');
      expect($$('.opt').map((o) => o.querySelector('.tx')?.childNodes[0]?.textContent)).toEqual(['Get the GCash file instead', 'Photo with another phone', 'Use the website on a computer', 'Show other proof']);
      expect(byText('I can’t do any of these')).toBeTruthy();
   });
   it('someone else\'s name: "Add mine", or "It is mine" (marked for a person, counted)', async () => {
      await mount(h(StatementStep, { context: 'loan_request', lang: 'en', state: STATE, onDone: vi.fn() }));
      await settle();
      api.readStatement.mockResolvedValueOnce(reply({ problem: 'other_name', files: [{ path: 'u/statement-0.png', from: '2026-11-01', to: '2026-11-30', problem: 'other_name' }], coverage: cov([['2026-11-01', '2026-11-30']], [], 30) }));
      await addFiles([png()]);
      expect(line()).toBe('This one has another name on it. I need the one in your name.');
      await click(byText('It is mine. The name is different.'));
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'holder_mine', null);
      expect(byText('Send 1 page')).toBeTruthy();
   });
   it("an upload that fails (Messenger's browser) → Try again, or their send page (never the chat)", async () => {
      await mount(h(StatementStep, { context: 'loan_request', lang: 'en', state: STATE, onDone: vi.fn() }));
      await settle();
      api.uploadStatementFiles.mockResolvedValueOnce(null as never);
      await addFiles([png()]);
      expect(line()).toBe('Oh no, your pictures did not open here. Not your fault!');
      expect(byText('Try again')?.hasAttribute('data-main')).toBe(true);
      await click(byText('Send it another way'));
      expect(line()).toBe('You have your own send page. Use it here or on another phone. No sign-in needed.');
      expect(container.textContent).not.toMatch(/Messenger/);
   });
   it('"I can\'t do this" → "I don\'t have one" → a passbook photo → a teammate looks at it', async () => {
      const onDone = vi.fn();
      await mount(h(StatementStep, { context: 'loan_request', lang: 'en', state: STATE, onDone }));
      await settle();
      await click(byText('I can’t do this'));
      await click($('.opt[data-id=none]'));
      await click($('[data-main]'));
      expect(line()).toBe('No problem. Pick another way.');
      expect($$('.opt')).toHaveLength(4);
      await click($('.opt[data-id=passbook]'));
      await click($('[data-main]'));
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'alternative', 'passbook');
      api.readStatement.mockResolvedValueOnce(reply({ coverage: cov([], [], 0) }));
      api.submitStatement.mockResolvedValueOnce({ status: 'alternative', income_in_php: null, days_covered: null, bet_total_php: 0, bet_name: null });
      await addFiles([png('passbook.png')]);
      expect(api.readStatement).toHaveBeenCalledWith('st-1', expect.any(Array), { attach: true });
      await settle(1500);
      expect(line()).toBe('Thank you. A teammate will look at it.');
      await click(byText('Continue to your request'));
      expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ status: 'alternative' }));
   });
   it('"None of these": no statement, a person decides, the request goes on', async () => {
      const onDone = vi.fn();
      await mount(h(StatementStep, { context: 'loan_request', lang: 'en', state: STATE, onDone }));
      await settle();
      await click(byText('I can’t do this'));
      await click($('.opt[data-id=none]'));
      await click($('[data-main]'));
      await click(byText('None of these'));
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'no_statement');
      expect(line()).toBe('Thank you. A teammate will look at it.');
      await click(byText('Continue to your request'));
      expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ status: 'no_statement' }));
   });
});

describe('could not check (the read failed, not the file)', () => {
   it('a read error is not "I can\'t read this one": a kind line, Try again re-sends the same files, then on', async () => {
      await mount(h(StatementStep, { context: 'registration', lang: 'en', state: STATE, token: 'a'.repeat(32), onDone: vi.fn() }));
      await settle();
      api.readStatement.mockResolvedValueOnce(null);
      await addFiles([png('1.png'), png('2.png')]);
      expect(line()).toBe('I couldn’t check it just now. Not your fault.');
      expect(line()).not.toMatch(/clearer|can’t read/);
      expect(byText('Add it again')).toBeUndefined();
      expect(byText('Try again')?.hasAttribute('data-main')).toBe(true);
      expect(api.uploadStatementFiles).toHaveBeenCalledTimes(1);
      api.readStatement.mockResolvedValueOnce(reply({ coverage: cov([['2026-11-01', '2026-11-30']], [], 30) }));
      await click(byText('Try again'));
      await settle(60);
      // The same uploaded paths, read again: nothing picked or uploaded a second time.
      expect(api.uploadStatementFiles).toHaveBeenCalledTimes(1);
      expect(api.readStatement).toHaveBeenCalledTimes(2);
      expect(api.readStatement.mock.calls[1].slice(0, 2)).toEqual(api.readStatement.mock.calls[0].slice(0, 2));
      expect(line()).toContain('I can see all 30 days. Thank you!');
      expect(byText('Send 2 pages')?.hasAttribute('data-main')).toBe(true);
   });
   it('two failed retries → Continue: marked read_failed, then a person (no statement), nobody stuck', async () => {
      const onDone = vi.fn();
      await mount(h(StatementStep, { context: 'loan_request', lang: 'en', state: STATE, onDone }));
      await settle();
      api.readStatement.mockResolvedValue(null);
      await addFiles([png()]);
      expect(line()).toBe('I couldn’t check it just now. Not your fault.');
      await click(byText('Try again'));
      await settle(60);
      expect(line()).toBe('I couldn’t check it just now. Not your fault.');
      expect(byText('Continue')).toBeUndefined();
      await click(byText('Try again'));
      await settle(60);
      expect(api.readStatement).toHaveBeenCalledTimes(3);
      expect(line()).toBe('I still can’t check it. Not your fault. A teammate will look at it.');
      expect(byText('Continue')?.hasAttribute('data-main')).toBe(true);
      expect(byText('Try again')?.hasAttribute('data-main')).toBe(false);
      oneMain();
      await click(byText('Continue'));
      await settle(60);
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'problem', 'read_failed');
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'no_statement');
      const order = api.markStatement.mock.calls.map((c) => (c as unknown[])[1]);
      expect(order.indexOf('problem')).toBeLessThan(order.indexOf('no_statement'));
      expect(line()).toBe('Thank you. A teammate will look at it.');
      await click(byText('Continue to your request'));
      expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ status: 'no_statement' }));
   });
   it('even with every mark refused (backend down) the Continue still lets them on', async () => {
      const onDone = vi.fn();
      api.markStatement.mockImplementation(async () => false);
      await mount(h(StatementStep, { context: 'loan_request', lang: 'en', state: STATE, onDone }));
      await settle();
      api.readStatement.mockResolvedValue(null);
      await addFiles([png()]);
      await click(byText('Try again'));
      await settle(60);
      await click(byText('Try again'));
      await settle(60);
      await click(byText('Continue'));
      await settle(60);
      await click(byText('Continue to your request'));
      expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ status: 'no_statement' }));
   });
   it('a locked file whose password read fails: not counted as a wrong password, the same password tried again', async () => {
      await mount(h(StatementStep, { context: 'loan_request', lang: 'en', state: STATE, onDone: vi.fn() }));
      await settle();
      api.readStatement.mockResolvedValueOnce(reply({ problem: 'locked', locked_path: 'u/statement-0.pdf', files: [{ path: 'u/statement-0.pdf', from: null, to: null, problem: 'locked' }], coverage: cov([], [['2026-11-01', '2026-11-30']], 0) }));
      await addFiles([pdf()]);
      api.readStatement.mockResolvedValueOnce(null);
      await typeInto($('input.field') as HTMLInputElement, 'delacruz1234');
      await click($('[data-main]'));
      expect(line()).toBe('I couldn’t check it just now. Not your fault.');
      expect(line()).not.toContain('That did not open it');
      api.readStatement.mockResolvedValueOnce(reply({ coverage: cov([['2026-11-01', '2026-11-30']], [], 30) }));
      await click(byText('Try again'));
      await settle(60);
      expect(api.readStatement).toHaveBeenLastCalledWith('st-1', ['u/statement-0.pdf'], { password: 'delacruz1234' });
      expect(line()).toBe('I can see all 30 days. Thank you!');
      expect(container.textContent).not.toContain('delacruz1234');
   });
   it('the server saying the file is unreadable still asks for a clearer one', async () => {
      await mount(h(StatementStep, { context: 'registration', lang: 'en', state: STATE, token: 'a'.repeat(32), onDone: vi.fn() }));
      await settle();
      api.readStatement.mockResolvedValueOnce(reply({ problem: 'unreadable', files: [{ path: 'u/statement-0.png', from: null, to: null, problem: 'unreadable' }], coverage: cov([], [['2026-11-01', '2026-11-30']], 0) }));
      await addFiles([png()]);
      expect(line()).toBe('I can’t read this one. Can you send a clearer one?');
      expect(byText('Add it again')).toBeTruthy();
   });
   it('amounts cut off, GCash: the PDF how-to first, the whole page second', async () => {
      await mount(h(StatementStep, { context: 'loan_request', lang: 'en', state: { ...STATE, reason: 'older_than', last_at: '2026-10-14T03:00:00Z', source_hint: 'gcash' }, onDone: vi.fn() }));
      await settle();
      api.readStatement.mockResolvedValueOnce(reply({ problem: 'unreadable', cut: true, files: [{ path: 'u/statement-0.png', from: null, to: null, problem: 'unreadable' }], coverage: cov([], [['2026-11-01', '2026-11-30']], 0) }));
      await addFiles([png()]);
      expect(line()).toBe('The amounts are cut off on this one.');
      expect(container.textContent).toContain('The PDF file itself, not a screenshot of it');
      expect(container.textContent).not.toContain('clearer');
      expect(byText('Send the whole page instead')).toBeTruthy();
      await click(byText('Show me how to get the GCash PDF'));
      expect(container.textContent).toContain('Request transaction history');
   });
   it('amounts cut off, no app picked: the whole page, amount and balance', async () => {
      await mount(h(StatementStep, { context: 'registration', lang: 'en', state: STATE, token: 'a'.repeat(32), onDone: vi.fn() }));
      await settle();
      api.readStatement.mockResolvedValueOnce(reply({ problem: 'unreadable', cut: true, files: [{ path: 'u/statement-0.png', from: null, to: null, problem: 'unreadable' }], coverage: cov([], [['2026-11-01', '2026-11-30']], 0) }));
      await addFiles([png()]);
      expect(line()).toBe('The amounts are cut off on this one.');
      expect(container.textContent).toContain('Amount and balance on every line');
      expect(byText('Add it again')).toBeTruthy();
   });
});

describe('the loan request front', () => {
   it('stale: "Your last one is from 14 October", "GCash, like last time", a new one each time; then the follow-up once', async () => {
      const onDone = vi.fn();
      await mount(h(StatementStep, { context: 'loan_request', lang: 'en', state: { ...STATE, reason: 'older_than', last_at: '2026-10-14T03:00:00Z', source_hint: 'gcash' }, onDone }));
      await settle();
      expect(line()).toContain('Before your new loan, show me your last 30 days.');
      expect(line()).toContain('Your last one is from 14 October.');
      expect(container.textContent).toContain('GCash, like last time');
      expect(container.textContent).toContain('I need a new one each time. It only takes a minute.');
      expect(byText('Show me how')?.hasAttribute('data-main')).toBe(true);
      expect(byText('I already have it')).toBeTruthy();
      expect(api.openStatement).toHaveBeenCalledWith('loan_request', 'gcash');
      api.readStatement.mockResolvedValueOnce(reply({ coverage: cov([['2026-11-01', '2026-11-30']], [], 30) }));
      await addFiles([pdf()]);
      api.submitStatement.mockResolvedValueOnce({ status: 'complete', income_in_php: 9000, days_covered: 30, bet_total_php: 3200, bet_name: 'BingoPlus' });
      await click(byText('Send 1 page'));
      for (let i = 0; i < 5; i++) await settle(1400);
      await click(byText('Next'));
      await settle(1700);
      expect(line()).toBe('I see about ₱3,200 going out to apps and sites this month. Is that right?');
      expect($$('.opt').map((o) => o.dataset.id)).toEqual(['bet_yes', 'bet_less', 'bet_more']);
      await click($('.opt[data-id=bet_less]'));
      await click($('[data-main]'));
      expect(api.markStatement).toHaveBeenCalledWith('st-1', 'followup', 'bet_less');
      await settle(1700);
      await click(byText('Only me'));
      await click($('[data-main]'));
      await settle(1700);
      await click(byText('Continue to your request'));
      expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ status: 'complete' }));
   });
   it('first time ever at a request: names the history that is missing; Taglish', async () => {
      await mount(h(StatementStep, { context: 'loan_request', lang: 'fil', state: STATE, onDone: vi.fn() }));
      await settle();
      expect(line()).toContain('Bago ang bagong loan mo, ipakita ang huling 30 araw.');
      expect(line()).toContain('Hindi mo pa nase-send sa akin ang GCash o bank history mo.');
      expect(byText('Ipakita kung paano')?.hasAttribute('data-main')).toBe(true);
      expect(byText('Meron na ako')).toBeTruthy();
   });
   it('first time ever, their app is known: the line names that app', async () => {
      await mount(h(StatementStep, { context: 'loan_request', lang: 'en', state: { ...STATE, source_hint: 'gcash' }, onDone: vi.fn() }));
      await settle();
      expect(line()).toContain('You haven’t sent me your GCash history yet.');
   });
});
