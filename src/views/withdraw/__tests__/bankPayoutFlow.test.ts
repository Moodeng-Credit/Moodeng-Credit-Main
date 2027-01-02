// "Straight to your bank", the screens: every preview scene, and the real flow against a made-up server.
// Every number and name here is made up.
import { act, createElement as h } from 'react';

import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { screenCoverage } from '@/i18n/coverage/fil';
import { buildPhraseMap, getTranslation } from '@/i18n/phraseTranslation';
import { afterLook, type CashOutBody, type CashOutReply, readSavedAccount, type SavedAccount, writeSavedAccount } from '@/lib/pesoCashOut';
import BankPayoutFlow from '@/views/withdraw/BankPayoutFlow';
import { SCENES } from '@/views/withdraw/bankPayoutPreview';

const server = vi.hoisted(() => ({
   asked: [] as Record<string, unknown>[],
   answer: (() => ({})) as (body: Record<string, unknown>) => unknown,
   locale: 'en'
}));
vi.mock('@/lib/supabase/client', () => ({
   getSupabaseBrowserClient: () => ({
      auth: { getUser: async () => ({ data: { user: null } }) },
      functions: {
         invoke: async (_name: string, { body }: { body: Record<string, unknown> }) => {
            server.asked.push(body);
            return { data: server.answer(body), error: null };
         }
      }
   })
}));
vi.mock('@/lib/useUsdcRate', () => ({ useUsdcRate: () => ({ value: 58, live: true }) }));
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: server.locale }) }));
vi.mock('@/i18n/LocalizationProvider', () => ({ useLocalization: () => ({ locale: server.locale }) }));
const picture = vi.hoisted(() => ({ text: null as string | null }));
vi.mock('@/views/withdraw/qrReader', () => ({ readQrFromImage: async () => picture.text }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const USER = 'user-a';
const ACCOUNT = '001234567890';
const TX = `0x${'a'.repeat(64)}`;
let root: Root | null = null;
let box: HTMLDivElement;
const send = vi.fn();
const onDone = vi.fn();

const rest = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));
const show = async (props: Partial<Parameters<typeof BankPayoutFlow>[0]> = {}) => {
   box = document.createElement('div');
   document.body.append(box);
   root = createRoot(box);
   await act(async () => root?.render(h(BankPayoutFlow, { isPreview: false, userId: USER, spendable: 50, send, onDone, ...props })));
   await rest();
};
const close = async () => {
   await act(async () => root?.unmount());
   root = null;
   box.remove();
};
const screenName = () => box.querySelector('[data-screen]')?.getAttribute('data-screen');
const button = (label: string) => [...box.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
const tap = async (label: string) => {
   const found = button(label);
   expect(found, `no button "${label}" on: ${box.textContent}`).toBeTruthy();
   await act(async () => found?.click());
   await rest();
};
const type = async (id: string, value: string) => {
   const input = box.querySelector<HTMLInputElement>(`#${id}`);
   expect(input, id).toBeTruthy();
   await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
      input?.dispatchEvent(new Event('input', { bubbles: true }));
   });
};

const price = (body: CashOutBody, usdc = Number(body.amount) / 56.8): CashOutReply => ({
   ok: true,
   marketRate: 58.5,
   result: {
      payment: { id: 'payment_made_up', status: 'requires_action' },
      nextAction: {
         type: 'transaction',
         expiresAt: new Date(Date.now() + 600_000).toISOString(),
         depositInstructions: {
            address: `0x${'2'.repeat(40)}`,
            chainId: 8453,
            tokenAddress: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
            decimals: 6,
            amount: usdc.toFixed(6)
         }
      }
   }
});
/** A server where the one-time setup is behind them. `over` answers some actions differently. */
const ready = (over: Record<string, CashOutReply | ((body: CashOutBody) => CashOutReply)> = {}) => {
   server.answer = (raw) => {
      const body = raw as CashOutBody;
      const own = over[body.cashOut];
      if (own) return typeof own === 'function' ? own(body) : own;
      if (body.cashOut === 'setup')
         return { ok: true, emailVerified: true, kycApproved: true, ownPhones: ['639000000000'], verifiedName: 'TEST PERSON' };
      if (body.cashOut === 'bank_list')
         return {
            ok: true,
            banks: [
               { code: 'B1', name: 'BDO' },
               { code: 'B2', name: 'EXAMPLE BANK' }
            ]
         };
      if (body.cashOut === 'bank_create') return price(body);
      if (body.cashOut === 'get') return { ok: true, outcome: 'pending' };
      return { ok: true };
   };
};
const asked = (action: string) => server.asked.filter((b) => b.cashOut === action);
const saved = (over: Partial<SavedAccount> = {}): SavedAccount => ({
   bankCode: 'B1',
   accountNumber: ACCOUNT,
   accountName: 'TEST PERSON',
   paymentId: 'payment_made_up',
   proven: false,
   ...over
});
const toForm = async () => {
   await tap('Type my account number');
   await tap('I have my account number');
   await act(async () => [...box.querySelectorAll('button')].find((b) => b.textContent?.includes('BDO'))?.click());
};
const toAmount = async () => {
   await toForm();
   await type('bank-account-number', ACCOUNT);
   await tap('Continue');
   await tap("Yes, it's right");
};

beforeEach(() => {
   vi.useFakeTimers();
   window.localStorage.clear();
   server.asked = [];
   server.locale = 'en';
   send.mockReset().mockResolvedValue({ hash: TX, confirmed: false });
   onDone.mockReset();
   ready();
});
afterEach(async () => {
   if (root) await close();
   window.history.replaceState(null, '', '/');
   vi.useRealTimers();
});

describe('every preview scene', () => {
   const WORDS: Record<string, string[]> = {
      ways: [
         'Where should the pesos go?',
         'Use my bank QR',
         'Open your bank app, save your QR, and pick the picture here. No typing.',
         'Type my account number'
      ],
      'qr-fail': ['We could not read an account from this QR. Type it instead.', 'Use my bank QR'],
      'qr-read': ['Is this right?', 'Read from your bank QR', '001234567890'],
      tip: ['Use your account number'],
      type: [
         'Where should the pesos go?',
         'From your bank app. Not your phone number. Not the number on your card.',
         'Name on the account',
         'Exactly as your bank app shows it.'
      ],
      'own-phone': ['That is your phone number. Type the account number from your bank app.'],
      card: ["That's your card number. Use the account number from your bank app."],
      phone: [
         'This looks like a phone number',
         'Banks pay to an account number. Open your bank app and look for Account number.',
         'Let me fix it',
         'It really is my account number'
      ],
      check: [
         'Is this right?',
         'Compare it with your bank app, digit by digit. A wrong number sends your money back, and that takes about a day.',
         "Yes, it's right",
         'Change it'
      ],
      amount: ['How many pesos?', 'All of it', 'Use another account'],
      proven: ['BDO ••7890', 'Worked before', 'Use another account'],
      price: ['₱1,000', 'Cost: ₱28 ($0.48). The bank partner keeps it for changing and sending.', 'Confirm'],
      'price-no-rate': ['₱1,000', 'Confirm'],
      short: ['You have enough for ₱2,834', 'Send ₱2,834'],
      'too-small': ['The least for one cash-out is ₱50.'],
      tracking: ['Sending ₱1,000…', 'Usually a few minutes.'],
      sent: ['₱1,000 sent!', 'Done'],
      'came-back': [
         'Your last cash-out came back',
         'The bank did not accept account ••7890 at BDO. Your USDC is back in your wallet.',
         'Beneficiary account not found',
         'Check the account number'
      ],
      'coming-back': ['The bank did not accept account ••7890 at BDO. Your USDC is on its way back to your wallet. This can take a day.'],
      'still-open': ['One cash-out is still on its way', 'Wait until it arrives before you send another.'],
      'on-hold': ['We are looking at this one', 'Your cash-out is on hold. You do not need to do anything. We will message you.'],
      'other-id': [
         'The bank partner needs another ID',
         "The ID you used is not accepted for this. Use: passport, national ID, driver's license.",
         'Check my ID again'
      ],
      'id-missing': ['Something on your ID could not be read. Please check your ID again.', 'Check my ID again']
   };
   const open = async (name: string) => {
      window.history.replaceState(null, '', `/withdraw-preview?to=bank&sim=${name}`);
      await show({ isPreview: true, userId: 'preview' });
   };

   it('has its words here', () => expect(Object.keys(SCENES).sort()).toEqual(Object.keys(WORDS).sort()));

   it.each(Object.keys(WORDS))('%s: its words, one gold button at most, and nothing a borrower should not read', async (name) => {
      await open(name);
      for (const words of WORDS[name]) expect(box.textContent).toContain(words);
      expect(box.querySelectorAll('button[style*="gradient"]').length).toBe(name === 'tracking' ? 0 : 1);
      expect(box.innerHTML).not.toMatch(/stableyard/i);
      expect(box.textContent).not.toMatch(/—|our fee|Moodeng fee|we charge/i);
      expect(server.asked).toEqual([]);
   });

   it('no market rate: no cost line, never a guess', async () => {
      await open('price-no-rate');
      expect(box.querySelector('[data-testid="bank-cost"]')).toBeNull();
   });

   it('every word on them has its Filipino', async () => {
      const map = buildPhraseMap('fil', screenCoverage);
      const missing = new Set<string>();
      const names = [...Object.keys(WORDS), 'slow', 'paused', 'no-wallet', 'email', 'verify', 'compliance'];
      for (const name of names) {
         await open(name);
         // The scenes that ask the made-up preview server first.
         if (!WORDS[name]) await act(async () => void (await vi.advanceTimersByTimeAsync(name === 'slow' ? 23_000 : 1500)));
         const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
         while (walk.nextNode()) {
            const text = walk.currentNode.textContent?.trim() ?? '';
            if (!/[a-z]{2}/i.test(text) || walk.currentNode.parentElement?.closest('[data-i18n-skip], svg')) continue;
            if (getTranslation(map, text) === null) missing.add(text);
         }
         await close();
      }
      expect([...missing]).toEqual([]);
   });

   it('the sentences with a bank’s name are Filipino too', async () => {
      server.locale = 'fil';
      await open('came-back');
      expect(box.textContent).toContain('Hindi tinanggap ng bangko ang account ••7890 sa BDO.');
   });

   it('no text of the screens names the provider', () => {
      for (const file of [
         'BankPayoutFlow.tsx',
         'bankPayoutScreens.tsx',
         'bankPayoutUi.tsx',
         'bankPayoutStyle.ts',
         'AccountNumberCard.tsx'
      ]) {
         const code = readFileSync(`src/views/withdraw/${file}`, 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '')
            .replace(/^\s*\/\/.*$/gm, '')
            // The label a cash-out is recorded under; the app shows it without this part.
            .replace('via Stableyard`', '');
         expect(code.match(/.*stableyard.*/gi) ?? [], file).toEqual([]);
      }
   });
});

describe('the account number is right before any price is asked', () => {
   it('typed: the read-back comes first, in fours, and only then a price', async () => {
      await show();
      expect(screenName()).toBe('ways');
      await toForm();
      // Filled in from their ID.
      expect(box.querySelector<HTMLInputElement>('#bank-account-name')?.value).toBe('TEST PERSON');
      await type('bank-account-number', '0012-3456 7890');
      await tap('Continue');
      expect(screenName()).toBe('read-back');
      expect([...box.querySelectorAll('[data-testid="read-back-number"] span')].map((s) => s.textContent)).toEqual([
         '0012',
         '3456',
         '7890'
      ]);
      await tap("Yes, it's right");
      await type('bank-amount', '1000');
      expect(asked('bank_create')).toEqual([]);
      await tap('Continue');
      expect(asked('bank_create')[0]).toMatchObject({
         bankCode: 'B1',
         accountNumber: ACCOUNT,
         beneficiaryName: 'TEST PERSON',
         amount: '1000'
      });
      expect(asked('bank_create')[0]).not.toHaveProperty('mobileConfirmed');
      expect(screenName()).toBe('price');
   });

   it('their own phone number: no way on', async () => {
      await show();
      await toForm();
      await type('bank-account-number', '0900 000 0000');
      expect(box.textContent).toContain('That is your phone number. Type the account number from your bank app.');
      await tap('Continue');
      expect(screenName()).toBe('type');
   });

   it('a mobile-looking number: only their own second choice lets it through, and the server is told', async () => {
      await show();
      await toForm();
      await type('bank-account-number', '09000000001');
      await tap('Continue');
      expect(screenName()).toBe('looks-like-phone');
      await tap('Let me fix it');
      expect(screenName()).toBe('type');
      await tap('Continue');
      await tap('It really is my account number');
      await tap("Yes, it's right");
      await type('bank-amount', '100');
      await tap('Continue');
      expect(asked('bank_create')[0]).toMatchObject({ accountNumber: '09000000001', mobileConfirmed: true });
   });

   const pickQr = async (text: string | null) => {
      picture.text = text;
      const input = box.querySelector<HTMLInputElement>('[data-testid="bank-qr-file"]');
      Object.defineProperty(input, 'files', { value: [new File(['x'], 'qr.png', { type: 'image/png' })], configurable: true });
      await act(async () => void input?.dispatchEvent(new Event('change', { bubbles: true })));
      await rest();
   };
   const qrAccount = (over = {}) => ({
      ok: true,
      account: { bankCode: 'B1', bankName: 'BDO', accountNumber: ACCOUNT, accountName: 'TEST PERSON', inBankList: true as const, ...over }
   });

   it('a bank QR fills it in and goes to the same read-back', async () => {
      ready({ qr_read: qrAccount() });
      await show();
      await pickQr('made-up-qr');
      expect(asked('qr_read')).toEqual([{ cashOut: 'qr_read', qrPayload: 'made-up-qr' }]);
      expect(screenName()).toBe('read-back');
      expect(box.textContent).toContain('Read from your bank QR');
      await tap('Change it');
      expect(screenName()).toBe('ways');
   });

   it('a QR goes through the same number rules', async () => {
      for (const [accountNumber, name] of [
         ['09000000001', 'looks-like-phone'],
         ['09000000000', 'type'],
         ['4111111111111111', 'type']
      ]) {
         ready({ qr_read: qrAccount({ accountNumber }) });
         await show();
         await pickQr('made-up-qr');
         expect([accountNumber, screenName()]).toEqual([accountNumber, name]);
         await close();
      }
   });

   it('no QR in the picture, or none the server can use: one plain sentence, and typing is still there', async () => {
      ready({ qr_read: { ok: false, code: 'qr_unreadable', error: 'raw words' } });
      await show();
      for (const text of [null, 'made-up-qr']) {
         await pickQr(text);
         expect(box.textContent).toContain('We could not read an account from this QR. Type it instead.');
         expect(box.textContent).not.toContain('raw words');
      }
      expect(asked('qr_read').length).toBe(1);
      expect(button('Type my account number')).toBeTruthy();
   });
});

describe('the price', () => {
   it('not enough in the wallet: the most that fits, one tap away', async () => {
      await show({ spendable: 10 });
      await toAmount();
      await type('bank-amount', '1000');
      await tap('Continue');
      // ₱1,000 needs 17.605634 USDC: 1000 × 10 ÷ 17.605634 = 567.99 → 567, less 1 = 566.
      expect(screenName()).toBe('not-enough');
      expect(button('Confirm')).toBeFalsy();
      await tap('Send ₱566');
      expect(asked('bank_create')[1]).toMatchObject({ amount: '566' });
      expect(screenName()).toBe('price');
      expect(button('Confirm')?.disabled).toBe(false);
   });

   it('"All of it": a first price, one correction, then Confirm', async () => {
      await show({ spendable: 20 });
      await toAmount();
      await tap('All of it');
      const amounts = asked('bank_create').map((b) => Number(b.amount));
      expect(amounts[0]).toBe(1126);
      expect(amounts.length).toBeLessThanOrEqual(2);
      expect(screenName()).toBe('price');
      expect(button('Confirm')?.disabled).toBe(false);
   });

   it('"All of it" is corrected once at most, also when the price keeps moving', async () => {
      ready({ bank_create: (body) => price(body, 25) });
      await show({ spendable: 20 });
      await toAmount();
      await tap('All of it');
      expect(asked('bank_create').length).toBe(2);
      expect(screenName()).toBe('not-enough');
   });

   it('another ID: its own card, and no way to just try again', async () => {
      ready({
         bank_create: { ok: false, code: 'reverify_identity', idRefusal: { reason: 'unsupported_document_type', accepted: ['passport'] } },
         kyc_start: { ok: true, sessionId: 'kyc_new', verificationUrl: 'https://example.test/check' },
         kyc_status: { ok: true, sessionId: 'kyc_new', kycStatus: 'approved' }
      });
      const tab = vi.spyOn(window, 'open').mockReturnValue({ opener: null } as Window);
      await show();
      await toAmount();
      await type('bank-amount', '1000');
      await tap('Continue');
      expect(screenName()).toBe('another-id');
      expect(box.querySelectorAll('button').length).toBe(1);
      await tap('Check my ID again');
      expect(tab.mock.calls[0][0]).toBe('https://example.test/check');
      // The new check is approved: back to the amount, with what they typed.
      await act(async () => void (await vi.advanceTimersByTimeAsync(8000)));
      expect(screenName()).toBe('amount');
      expect(box.querySelector<HTMLInputElement>('#bank-amount')?.value).toBe('1000');
      tab.mockRestore();
   });

   it('one at a time: the server’s refusal becomes the card, on hold has its own', async () => {
      for (const [outcome, name] of [
         ['pending', 'still-on-its-way'],
         ['on_hold', 'on-hold']
      ] as const) {
         ready({
            bank_create: {
               ok: false,
               code: 'payout_open',
               outcome,
               payout: {
                  paymentId: 'payment_old',
                  amount: 500,
                  bank: 'BDO',
                  last4: '7890',
                  startedAt: new Date().toISOString(),
                  sent: true
               }
            }
         });
         await show();
         await toAmount();
         await type('bank-amount', '1000');
         await tap('Continue');
         expect(screenName()).toBe(name);
         await close();
      }
   });
});

describe('the account is remembered only after a payout arrived', () => {
   it('afterLook: arrived proves it, came back deletes it, anything else keeps it as it was', () => {
      const account = saved();
      expect(afterLook(account, 'succeeded')).toEqual({ account: { ...account, proven: true }, show: 'worked' });
      for (const outcome of ['failed', 'refunded'] as const)
         expect(afterLook(account, outcome)).toEqual({ account: null, show: 'came_back' });
      expect(afterLook(account, 'on_hold')).toEqual({ account, show: 'on_hold' });
      for (const outcome of ['pending', 'expired', undefined] as const)
         expect(afterLook(account, outcome)).toEqual({ account, show: 'tracking' });
   });

   it('sent = kept as not proven; arrived = proven', async () => {
      let outcome: CashOutReply['outcome'] = 'pending';
      ready({ get: () => ({ ok: true, outcome }) });
      await show();
      await toAmount();
      await type('bank-amount', '1000');
      await tap('Continue');
      expect(readSavedAccount(USER)).toBeNull();
      await tap('Confirm');
      expect(send).toHaveBeenCalledWith(`0x${'2'.repeat(40)}`, '17.605634', 'BDO via Stableyard');
      expect(asked('sent')).toEqual([{ cashOut: 'sent', paymentId: 'payment_made_up', txHash: TX }]);
      expect(readSavedAccount(USER)).toEqual(saved({ txHash: TX }));
      expect(screenName()).toBe('tracking');
      outcome = 'succeeded';
      await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
      expect(screenName()).toBe('sent');
      expect(readSavedAccount(USER)?.proven).toBe(true);
   });

   it('a send that did not happen keeps nothing', async () => {
      send.mockResolvedValue(null);
      await show();
      await toAmount();
      await type('bank-amount', '1000');
      await tap('Continue');
      await tap('Confirm');
      expect(screenName()).toBe('price');
      expect(readSavedAccount(USER)).toBeNull();
      expect(asked('sent')).toEqual([]);
   });

   it('opened again, arrived meanwhile: proven, filled in, and the read-back is skipped', async () => {
      writeSavedAccount(USER, saved());
      ready({ get: { ok: true, outcome: 'succeeded' } });
      await show();
      expect(screenName()).toBe('amount');
      expect(box.textContent).toContain('BDO ••7890');
      expect(box.textContent).toContain('Worked before');
      expect(readSavedAccount(USER)?.proven).toBe(true);
      await tap('Use another account');
      expect(screenName()).toBe('ways');
   });

   it('opened again, still on its way: the tracking, not the form', async () => {
      writeSavedAccount(USER, saved({ txHash: TX }));
      await show();
      expect(screenName()).toBe('tracking');
      expect(asked('sent').length).toBe(1);
      expect(asked('setup')).toEqual([]);
   });

   it('opened again, came back: forgotten, said why, and the number is not filled in again', async () => {
      writeSavedAccount(USER, saved());
      ready({
         get: {
            ok: true,
            outcome: 'refunded',
            reason: 'Account not found',
            payout: {
               paymentId: 'payment_made_up',
               amount: 500,
               bank: 'BDO',
               last4: '7890',
               startedAt: new Date().toISOString(),
               sent: true
            }
         }
      });
      await show();
      expect(screenName()).toBe('came-back');
      expect(box.textContent).toContain('Account not found');
      expect(readSavedAccount(USER)).toBeNull();
      await tap('Check the account number');
      expect(screenName()).toBe('ways');
      await tap('Type my account number');
      await tap('I have my account number');
      expect(box.querySelector<HTMLInputElement>('#bank-account-number')?.value).toBe('');
   });

   it('not known whether the last one arrived: no form over it, only Try again', async () => {
      writeSavedAccount(USER, saved());
      ready({ get: { ok: false, code: 'no_answer', error: 'Cash-out did not answer. Try again in a minute.' } });
      await show();
      expect(asked('setup')).toEqual([]);
      expect(readSavedAccount(USER)).toEqual(saved());
      ready({ get: { ok: true, outcome: 'pending' } });
      await tap('Try again');
      expect(screenName()).toBe('tracking');
   });

   it('another account on this phone never sees it, and a broken note is no note', async () => {
      writeSavedAccount(USER, saved({ proven: true }));
      expect(readSavedAccount('user-b')).toBeNull();
      window.localStorage.setItem(`moodeng.pesoCashOut.account.${USER}`, '{"bankCode":"B1"}');
      expect(readSavedAccount(USER)).toBeNull();
      window.localStorage.setItem(`moodeng.pesoCashOut.account.${USER}`, 'not json');
      expect(readSavedAccount(USER)).toBeNull();
   });
});

describe('the row on the cash-out list', () => {
   const source = readFileSync('src/views/withdraw/Withdraw.tsx', 'utf8');
   it('comes after GCrypto and PDAX, before Maya, and is never the recommended one', () => {
      const list = source.slice(source.indexOf('{showList && !isIndo && ('));
      const at = (row: string) => list.indexOf(row);
      expect(at("{row('gcash')}")).toBeLessThan(at("gcryptoFirst) && row('pdax')}"));
      expect(at("gcryptoFirst) && row('pdax')}")).toBeLessThan(at("{bankOn ? row('bank') : null}"));
      expect(at("{bankOn ? row('bank') : null}")).toBeLessThan(at("{mayaOn && row('maya')}"));
      const row = source.slice(source.indexOf('      bank: {\n'), source.indexOf("name: 'Binance',"));
      expect(row).toContain("name: 'Straight to your bank'");
      expect(row).not.toContain('recommended');
   });
});
