import { act, createElement, type ReactElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type ReactActGlobal = typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
(globalThis as ReactActGlobal).IS_REACT_ACT_ENVIRONMENT = true;

// The data privacy consent card (switch privacy_consent ON): the explicit tick, the button that waits for it, both
// languages, and the gate on /sign-up. (Switch off = today's screens: privacyConsentOff.test.ts.) Made-up data.
const rpc = vi.hoisted(() => ({ answers: {} as Record<string, unknown>, calls: [] as { fn: string; args: unknown }[] }));
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }));
vi.mock('react-redux', () => ({ useDispatch: () => () => ({ unwrap: () => new Promise(() => {}) }) }));
vi.mock('@/store/slices/authSlice', () => ({
   registerUser: vi.fn(),
   requestOtpCode: vi.fn(),
   registerWithGoogle: vi.fn(),
   registerWithTelegram: vi.fn()
}));
vi.mock('@/components/ToastSystem/hooks/useToast', () => ({ useToast: () => ({ showToast: vi.fn(), showToastByConfig: vi.fn() }) }));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      auth: { signInWithOAuth: vi.fn() },
      rpc: (fn: string, args: unknown) => {
         rpc.calls.push({ fn, args });
         return Promise.resolve({ data: rpc.answers[fn] ?? null, error: null });
      }
   }),
   isSupabaseBrowserConfigured: () => true
}));
vi.mock('@/hooks/useSignedInRedirect', () => ({ useSignedInRedirect: () => false }));
vi.mock('@/components/LineLoginButton', () => ({ default: () => null }));
vi.mock('@/components/auth/TelegramLoginTile', () => ({ default: () => null }));
vi.mock('@/components/TikTokLoginButton', () => ({ default: () => null }));
vi.mock('@/lib/tiktokAuth', () => ({ isTikTokButtonVisible: () => false }));
vi.mock('@/hooks/usePageSeo', () => ({ usePageSeo: () => undefined }));

const { LocalizationProvider } = await import('@/i18n');
const { default: SignUpPage } = await import('@/views/signup/SignUpPage');
const { default: LegalPage } = await import('@/views/legal/LegalPage');
const { default: PrivacyConsentCard, PRIVACY_COPY } = await import('@/components/privacy/PrivacyConsentCard');
const { readConsentState } = await import('@/lib/privacyConsent');
const { PH_NOTICE_SECTIONS, PH_NOTICE_VERSION } = await import('@/views/legal/privacyNoticePh');

const NEEDED = { ok: true, on: true, version: '2026-12-01', needed: true, accepted_at: null };
let root: Root;
let host: HTMLDivElement;
const mount = async (el: ReactElement, path = '/') => {
   window.history.replaceState({}, '', path);
   await act(async () => {
      root.render(
         createElement(
            LocalizationProvider,
            null,
            createElement(QueryClientProvider, { client: new QueryClient() }, createElement(MemoryRouter, null, el))
         )
      );
   });
   await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
   });
   return host;
};
const $ = (id: string) => host.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const click = async (el: Element | null) => {
   await act(async () => {
      (el as HTMLElement).click();
      for (let i = 0; i < 5; i += 1) await new Promise((r) => setTimeout(r, 0));
   });
};
beforeEach(() => {
   window.localStorage.clear();
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
   rpc.calls = [];
   rpc.answers = {};
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   window.history.replaceState({}, '', '/');
});

// ("e-wallet" is the statement step's own word, required here; a bare "wallet" is banned)
const BANNED = /(?<!e-)\bwallet\b|\b(tiers?|score|rejected|bets?|gambl\w*|jackpot|cashback|win money)\b/i;

describe('the card', () => {
   it('EN: the title, the three lines, ONE unticked box (link to the notice), the button waiting, the quiet link, Not now; no red, no banned word', async () => {
      await mount(createElement(PrivacyConsentCard, { version: 'v1', where: 'signup', onDone: () => undefined, accept: vi.fn() }));
      const text = $('privacy-consent')!.textContent!;
      expect(text).toContain('Your data stays safe with us');
      for (const line of PRIVACY_COPY.en.lines) expect(text).toContain(line);
      expect(text).toContain('We ask for your ID, proof of income, your last 30 days of bank or e-wallet history, and short videos.');
      const box = $('privacy-tick') as HTMLInputElement;
      expect(box.type).toBe('checkbox');
      expect(box.checked).toBe(false);
      expect($('privacy-tick-row')!.textContent).toBe(
         'I agree to Moodeng Credit processing my data and personal information as described in the Privacy Notice.'
      );
      expect($('privacy-tick-row')!.querySelector('a')?.getAttribute('href')).toBe('/privacy');
      expect($('privacy-tick-row')!.className).toContain('min-h-[44px]');
      expect($('privacy-start')!.getAttribute('aria-disabled')).toBe('true');
      expect($('privacy-start')!.textContent).toBe('Let’s start');
      expect($('privacy-full')!.getAttribute('href')).toBe('/privacy');
      expect($('privacy-not-now')!.textContent).toBe('Not now');
      expect(text).not.toContain('By continuing');
      expect(text).not.toMatch(BANNED);
      expect(host.innerHTML).not.toMatch(/#c2410c|#d51728|text-red|bg-red/);
      expect(host.querySelectorAll('button.bg-\\[\\#6b55f7\\], [data-testid="privacy-start"]').length).toBe(1);
   });
   it('FIL (?lang=fil): the Filipino words (draft)', async () => {
      await mount(
         createElement(PrivacyConsentCard, { version: 'v1', where: 'signup', onDone: () => undefined, accept: vi.fn() }),
         '/?lang=fil'
      );
      const text = $('privacy-consent')!.textContent!;
      expect(text).toContain(PRIVACY_COPY.fil.title);
      expect(text).toContain('bank o e-wallet history');
      expect($('privacy-start')!.textContent).toBe(PRIVACY_COPY.fil.start);
      expect(text).not.toMatch(BANNED);
   });
   it('the button waits for the tick: a tap without it says "Tick the box to continue" and records nothing; tick + tap records once and goes on', async () => {
      const accept = vi.fn(async () => ({ ok: true }) as const);
      const onDone = vi.fn();
      await mount(createElement(PrivacyConsentCard, { version: 'v1', where: 'screen_code', onDone, accept }));
      await click($('privacy-start'));
      expect($('privacy-hint')!.textContent).toBe('Tick the box to continue');
      expect(accept).not.toHaveBeenCalled();
      await click($('privacy-tick'));
      expect(($('privacy-tick') as HTMLInputElement).checked).toBe(true);
      expect($('privacy-start')!.getAttribute('aria-disabled')).toBe('false');
      expect($('privacy-hint')!.textContent).toBe('');
      await click($('privacy-start'));
      expect(accept).toHaveBeenCalledWith('v1', 'screen_code', 'en');
      expect(onDone).toHaveBeenCalledTimes(1);
   });
   it('tapping anywhere on the row ticks it (the label is the box); the notice link inside does not', async () => {
      await mount(createElement(PrivacyConsentCard, { version: 'v1', where: 'signup', onDone: () => undefined, accept: vi.fn() }));
      await click($('privacy-tick-row')!.querySelector('span'));
      expect(($('privacy-tick') as HTMLInputElement).checked).toBe(true);
   });
   it('a failed save is said once (no red); the second tap goes on anyway; Not now leaves', async () => {
      const accept = vi.fn(async () => ({ ok: false, reason: 'error' }) as const);
      const onDone = vi.fn();
      const onNotNow = vi.fn();
      await mount(createElement(PrivacyConsentCard, { version: 'v1', where: 'loan_request', onDone, onNotNow, accept, embedded: true }));
      await click($('privacy-tick'));
      await click($('privacy-start'));
      expect($('privacy-hint')!.textContent).toBe('Couldn’t save. Try again.');
      expect(onDone).not.toHaveBeenCalled();
      await click($('privacy-start'));
      expect(onDone).toHaveBeenCalledTimes(1);
      await click($('privacy-not-now'));
      expect(onNotNow).toHaveBeenCalledTimes(1);
   });
});

describe('the gate on /sign-up (switch on)', () => {
   it('asked: the card comes BEFORE making the account; the tick is recorded (where signup, this browser’s token) and the flow goes on', async () => {
      rpc.answers = { privacy_consent_state: NEEDED, privacy_consent_accept: { ok: true, version: '2026-12-01' } };
      await mount(createElement(SignUpPage));
      expect($('privacy-consent')).not.toBeNull();
      expect(host.textContent).not.toContain('Already have an account?');
      rpc.answers.privacy_consent_state = { ...NEEDED, needed: false };
      await click($('privacy-tick'));
      await click($('privacy-start'));
      const accept = rpc.calls.find((c) => c.fn === 'privacy_consent_accept');
      expect(accept?.args).toMatchObject({ p_version: '2026-12-01', p_where: 'signup', p_locale: 'en' });
      expect((accept?.args as { p_token: string }).p_token).toBe(window.localStorage.getItem('moodeng_privacy_token'));
      expect($('privacy-consent')).toBeNull();
      // Then she makes her account: no question before it ("Who invited you?" went on 2026-12-28, "About you" on 2027-01-01).
      expect(host.textContent).toContain('Already have an account?');
      expect(host.textContent).not.toContain('About you');
      expect(host.textContent).not.toContain('Who invited you?');
   });
   it('already ticked (needed false), switch off, or an odd answer: never the card', () => {
      expect(readConsentState({ ok: true, on: true, version: 'v', needed: false }).needed).toBe(false);
      expect(readConsentState({ ok: true, on: false, version: 'v', needed: true }).needed).toBe(false);
      expect(readConsentState({ ok: true, on: true, version: '', needed: true }).needed).toBe(false);
      expect(readConsentState(null).needed).toBe(false);
   });
   it('every entry point asks the same gate (sign-up, /screen and /screen/CODE, /partner, the loan request with its statement step)', () => {
      const has = (f: string, s: string) => expect(readFileSync(f, 'utf8')).toContain(s);
      has('src/views/signup/SignUpPage.tsx', '<PrivacyConsentCard version={privacy.version} where="signup"');
      has('src/app/screen/page.tsx', "where={signedIn ? 'prescreen' : code ? 'screen_code' : 'screen'}");
      has('src/app/partner/page.tsx', 'where="partner"');
      has('src/components/aboutYou/FirstQuestions.tsx', "where={where === 'loan_form' ? 'loan_request' : 'prescreen'}");
      has('src/views/dashboard/components/LoanRequestModal.tsx', 'where="loan_request"');
   });
});

describe('the full notice', () => {
   it('switch on: /privacy leads with the Philippine notice (who we are, what, why, who receives it, how long, rights, how to ask)', async () => {
      rpc.answers = { privacy_consent_state: { ...NEEDED, needed: false } };
      await mount(createElement(LegalPage, { type: 'privacy' }));
      const text = host.textContent!;
      for (const s of PH_NOTICE_SECTIONS) expect(text).toContain(s.title);
      expect(text).toContain('National Privacy Commission');
      expect(text).toContain('support@moodeng.app');
      expect(text).toContain('Didit');
      // the daily Claude batch reads borrowers' papers (claude_reads)
      expect(text).toContain('DeepSeek, Google Gemini and Claude (made by Anthropic) read your income proof');
      // the owner's answers are in; nothing a visitor sees is a blank
      expect(text).not.toContain('TO CONFIRM');
      expect(text).toContain('Our Data Protection Officer is our founder.');
      expect(text).toContain('for 1 year after your last loan is closed or your application is turned down');
      expect(text).toContain('Loan and repayment records: 5 years after the loan is closed.');
      expect(text).toContain('as long as your account exists, and 5 years after');
      expect(text).toContain('standard data processing terms');
      expect(text).toContain('We reply within 15 working days.');
      expect(text).not.toMatch(/NPC registration/);
      // Some approvals and some refusals are automatic (loan_flow open, the auto decline): never promise a person decides.
      expect(text).toContain('Some decisions, both yes and no, are made automatically, without a person looking first.');
      expect(text).toContain('Some decisions about your account, both yes and no, are made automatically');
      expect(text).toContain('ask for a person to review it');
      expect(text).not.toMatch(/reviews account approvals|makes the decisions about your account/);
      expect(text).toContain('Last updated: December 27, 2026');
   });
   it('the source carries the DRAFT banner; its version is the server’s default', () => {
      const src = readFileSync('src/views/legal/privacyNoticePh.ts', 'utf8');
      expect(src.split('\n').slice(0, 3).join('\n')).toContain(
         'DRAFT — needs review by a Philippine privacy lawyer before it is switched on'
      );
      expect(readFileSync('supabase/migrations/20261201100000_privacy_consent.sql', 'utf8')).toContain(
         `('privacy_notice_version', '${PH_NOTICE_VERSION}')`
      );
   });
});
