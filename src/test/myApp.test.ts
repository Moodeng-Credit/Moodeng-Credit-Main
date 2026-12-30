import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { filRepay } from '@/i18n/coverage/byScreen/fil/repay';
import { idRepay } from '@/i18n/coverage/byScreen/id/repay';
import { thRepay } from '@/i18n/coverage/byScreen/th/repay';
import { viRepay } from '@/i18n/coverage/byScreen/vi/repay';
import {
   type CashoutApp,
   cashoutAppFromLabel,
   cashoutTwin,
   decideMyApp,
   myAppKey,
   myAppName,
   previewMyApps,
   readMyApps,
   rememberCashout,
   rememberRepayApp,
   type RepayApp,
   repayTwin,
   usedLastTime
} from '@/lib/myApp';

const REPAY_OFFERED: RepayApp[] = ['gcrypto', 'pdax'];
const CASHOUT_OFFERED: CashoutApp[] = ['gcash', 'pdax', 'maya', 'binance'];
const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.useRealTimers());

describe('the order: this phone, then the server, then nothing', () => {
   it('repay', () => {
      const decide = (phone: object, serverLabel: string | null | undefined) =>
         decideMyApp('repay', { phone, serverLabel, offered: REPAY_OFFERED });
      expect(decide({ repay: 'pdax', cashout: 'gcash' }, 'GCrypto')).toEqual({ app: 'pdax', from: 'phone' });
      expect(decide({ cashout: 'pdax' }, 'GCrypto')).toEqual({ app: 'pdax', from: 'phone' });
      expect(decide({}, 'GCrypto')).toEqual({ app: 'gcrypto', from: 'server' });
      expect(decide({}, null)).toBeNull();
   });

   it('cash out', () => {
      const decide = (phone: object, serverLabel: string | null | undefined) =>
         decideMyApp('cashout', { phone, serverLabel, offered: CASHOUT_OFFERED });
      expect(decide({ cashout: 'pdax' }, 'GCrypto')).toEqual({ app: 'pdax', from: 'phone' });
      expect(decide({}, 'GCrypto')).toEqual({ app: 'gcash', from: 'server' });
      expect(decide({}, null)).toBeNull();
   });

   it('cash out: an app they only repaid from never overrules the real last cash-out', () => {
      const phone = { repay: 'pdax' as const };
      expect(decideMyApp('cashout', { phone, serverLabel: 'GCrypto', offered: CASHOUT_OFFERED })).toEqual({ app: 'gcash', from: 'server' });
      expect(decideMyApp('cashout', { phone, serverLabel: null, offered: CASHOUT_OFFERED })).toEqual({ app: 'pdax', from: 'phone' });
   });

   it('waits for the server only when this phone does not know', () => {
      expect(decideMyApp('repay', { phone: {}, serverLabel: undefined, offered: REPAY_OFFERED })).toBe('wait');
      expect(decideMyApp('repay', { phone: { repay: 'pdax' }, serverLabel: undefined, offered: REPAY_OFFERED })).toEqual({
         app: 'pdax',
         from: 'phone'
      });
   });
});

describe('the map between cash out and repay', () => {
   it('goes both ways', () => {
      for (const [cashout, repay] of [
         ['gcash', 'gcrypto'],
         ['pdax', 'pdax'],
         ['binance', 'binance'],
         ['coinsph', 'coinsph']
      ] as [CashoutApp, RepayApp][]) {
         expect(repayTwin(cashout)).toBe(repay);
         expect(cashoutTwin(repay)).toBe(cashout);
      }
      for (const only of ['reku', 'tokocrypto', 'indodax', 'pintu', 'moneybees'] as const) expect(cashoutTwin(only)).toBeUndefined();
   });

   it('Maya, Walt, Kraken, Coinbase, banks and QR suggest nothing for repay', () => {
      const all = ['gcrypto', 'pdax', 'binance', 'coinsph', 'moneybees'] as const;
      for (const cashout of ['maya', 'walt', 'kraken', 'coinbase'] as const) {
         expect(decideMyApp('repay', { phone: { cashout }, serverLabel: null, offered: all })).toBeNull();
      }
      for (const serverLabel of ['Maya', 'Walt', 'Bank QR via Stableyard', 'GCash via Stableyard', 'Other', '', 'toString']) {
         expect(decideMyApp('repay', { phone: {}, serverLabel, offered: all })).toBeNull();
      }
   });

   it('knows the exact names the cash-out screens record', () => {
      const withdraw = readFileSync('src/views/withdraw/Withdraw.tsx', 'utf8');
      for (const label of ['GCrypto', 'PDAX', 'Coins.ph', 'Kraken', 'Coinbase']) {
         expect(withdraw).toContain(`   name: '${label}',\n   short:`);
         expect(cashoutAppFromLabel(label)).toBeTruthy();
      }
      expect(withdraw).toContain("send(address.trim(), amount.trim(), 'Binance',");
      expect(readFileSync('src/views/withdraw/MayaCashoutFlow.tsx', 'utf8')).toContain("'Maya', () =>");
      expect(readFileSync('src/views/indonesia/walt/WaltCashoutFlow.tsx', 'utf8')).toContain("'Walt', () =>");
      expect(cashoutAppFromLabel('GCrypto')).toBe('gcash');
   });

   it('says GCash for GCrypto in both flows', () => {
      expect(myAppName('gcrypto')).toBe('GCash');
      expect(myAppName('gcash')).toBe('GCash');
   });
});

describe('an app they cannot pick now is never suggested', () => {
   it('paused or not offered: the next thing we know, or nothing', () => {
      expect(decideMyApp('repay', { phone: { repay: 'coinsph' }, serverLabel: null, offered: REPAY_OFFERED })).toBeNull();
      expect(decideMyApp('repay', { phone: { repay: 'binance' }, serverLabel: null, offered: REPAY_OFFERED })).toBeNull();
      expect(decideMyApp('repay', { phone: { repay: 'gcrypto' }, serverLabel: null, offered: ['tokocrypto', 'reku'] })).toBeNull();
      expect(decideMyApp('repay', { phone: { repay: 'coinsph' }, serverLabel: 'PDAX', offered: REPAY_OFFERED })).toEqual({
         app: 'pdax',
         from: 'server'
      });
      expect(decideMyApp('cashout', { phone: { cashout: 'maya' }, serverLabel: null, offered: ['gcash', 'pdax'] })).toBeNull();
   });

   it('an app whose switch is still being read: wait', () => {
      expect(decideMyApp('cashout', { phone: { cashout: 'maya' }, serverLabel: null, offered: ['gcash'], maybe: ['maya'] })).toBe('wait');
   });
});

describe("this phone's memory", () => {
   it('keeps the last repay app and the last cash-out app side by side', () => {
      rememberRepayApp('user-a', 'pdax');
      rememberCashout('user-a', 'GCrypto');
      expect(readMyApps('user-a')).toEqual({ repay: 'pdax', cashout: 'gcash' });
      rememberRepayApp('user-a', 'gcrypto');
      expect(readMyApps('user-a')).toEqual({ repay: 'gcrypto', cashout: 'gcash' });
   });

   it('never uses what another account on this phone did', () => {
      rememberRepayApp('user-a', 'pdax');
      expect(readMyApps('user-b')).toEqual({});
      expect(readMyApps('')).toEqual({});
      expect(readMyApps(undefined)).toEqual({});
   });

   it('writes nothing without an account or for a label it does not know', () => {
      rememberRepayApp('', 'pdax');
      rememberCashout(undefined, 'PDAX');
      rememberCashout('user-a', 'Bank QR via Stableyard');
      expect(window.localStorage.length).toBe(0);
   });

   it('a broken value reads as nothing', () => {
      const at = Date.now();
      for (const raw of [
         'not json',
         'null',
         '"pdax"',
         JSON.stringify({ at, value: 'pdax' }),
         JSON.stringify({ at, value: ['pdax'] }),
         JSON.stringify({ at, value: { repay: 'gcash', cashout: 7 } }),
         JSON.stringify({ at, value: { repay: '__proto__' } }),
         JSON.stringify({ value: { repay: 'pdax' } })
      ]) {
         window.localStorage.setItem(myAppKey('user-a'), raw);
         expect(readMyApps('user-a')).toEqual({});
      }
   });

   it('blocked or full storage never throws: they are called in the middle of a send', () => {
      const blocked = vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
         throw new DOMException('blocked', 'SecurityError');
      });
      expect(() => rememberCashout('user-a', 'PDAX')).not.toThrow();
      expect(() => rememberRepayApp('user-a', 'pdax')).not.toThrow();
      expect(readMyApps('user-a')).toEqual({});
      expect(blocked).toHaveBeenCalled();
      blocked.mockRestore();
      const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
         throw new DOMException('full', 'QuotaExceededError');
      });
      expect(() => rememberCashout('user-a', 'PDAX')).not.toThrow();
      expect(() => rememberRepayApp('user-a', 'pdax')).not.toThrow();
      expect(full).toHaveBeenCalledTimes(2);
      full.mockRestore();
   });

   it('is kept 180 days, not one', () => {
      vi.useFakeTimers({ now: new Date('2030-01-01T00:00:00Z') });
      rememberRepayApp('user-a', 'pdax');
      vi.setSystemTime(Date.now() + 179 * DAY);
      expect(readMyApps('user-a')).toEqual({ repay: 'pdax' });
      vi.setSystemTime(Date.now() + 2 * DAY);
      expect(readMyApps('user-a')).toEqual({});
   });
});

describe('the three sentences', () => {
   it('are whole in all four languages for every app that can be offered', () => {
      const apps = [
         'gcrypto',
         'pdax',
         'coinsph',
         'binance',
         'reku',
         'tokocrypto',
         'indodax',
         'pintu',
         'maya',
         'walt',
         'kraken',
         'coinbase'
      ] as const;
      for (const [locale, words] of Object.entries({ fil: filRepay, id: idRepay, th: thRepay, vi: viRepay })) {
         expect(words['Use another app']).toBeTruthy();
         for (const app of apps) {
            for (const sentence of [usedLastTime(app), `Continue with ${myAppName(app)}`]) {
               expect(words[sentence], `${locale}: ${sentence}`).toContain(myAppName(app));
            }
         }
      }
   });
});

describe('the preview switch', () => {
   it('reads ?myapp=', () => {
      expect(previewMyApps('?country=PH')).toBeNull();
      expect(previewMyApps('?myapp=none')).toEqual({});
      expect(previewMyApps('?myapp=gcrypto')).toEqual({ repay: 'gcrypto', cashout: 'gcash' });
      expect(previewMyApps('?myapp=pdax')).toEqual({ repay: 'pdax', cashout: 'pdax' });
      expect(previewMyApps('?myapp=maya')).toEqual({ repay: undefined, cashout: 'maya' });
   });
});
