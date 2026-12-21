import { describe, expect, it } from 'vitest';

import {
   appLinksUnreliable,
   buildChromeUrl,
   buildSafariUrl,
   detectInAppBrowser,
   isFacebookInApp,
   shouldBlockRepayForInAppBrowser
} from '@/lib/inAppBrowser';

const UA = {
   fbIos:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 16_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/420.0.0;FBBV/1;FBDV/iPhone14,2]',
   fbAndroid:
      'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/420.0.0;]',
   messengerIos:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 16_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 [FBAN/MessengerForiOS;FBAV/420.0.0;]',
   instagramIos:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 16_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 300.0.0 (iPhone14,2; iOS 16_5)',
   chromeAndroid:
      'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36',
   safariIos:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 16_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.5 Mobile/15E148 Safari/604.1'
};

const REPAY = 'https://moodeng.app/repay';

describe('detectInAppBrowser', () => {
   it('flags Facebook on iOS and Android', () => {
      expect(detectInAppBrowser(UA.fbIos)).toMatchObject({ isInApp: true, os: 'ios', appName: 'Facebook' });
      expect(detectInAppBrowser(UA.fbAndroid)).toMatchObject({ isInApp: true, os: 'android', appName: 'Facebook', canBreakOut: true });
   });

   it('does not flag a normal mobile browser', () => {
      expect(detectInAppBrowser(UA.chromeAndroid).isInApp).toBe(false);
      expect(detectInAppBrowser(UA.safariIos).isInApp).toBe(false);
   });
});

describe('appLinksUnreliable', () => {
   // The phone that got "Web page not available … gcash://" on the repay guide, 2026-12-17.
   const messengerAndroid =
      'Mozilla/5.0 (Linux; Android 16; SM-A566B Build/BP4A.251205.006; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/159.0.8154.58 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/591.0.0.45.94;]';
   const plainWebView =
      'Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Mobile Safari/537.36';

   it('is true in Android in-app browsers, named or not', () => {
      expect(appLinksUnreliable(detectInAppBrowser(messengerAndroid))).toBe(true);
      expect(appLinksUnreliable(detectInAppBrowser(UA.fbAndroid))).toBe(true);
      expect(appLinksUnreliable(detectInAppBrowser(plainWebView))).toBe(true);
   });

   it('is true in iPhone in-app browsers too', () => {
      for (const ua of [UA.fbIos, UA.messengerIos, UA.instagramIos]) {
         expect(appLinksUnreliable(detectInAppBrowser(ua, { standalone: false }))).toBe(true);
      }
   });

   it('leaves the app button alone in normal browsers', () => {
      for (const ua of [UA.chromeAndroid, UA.safariIos]) {
         expect(appLinksUnreliable(detectInAppBrowser(ua))).toBe(false);
      }
   });
});

describe('isFacebookInApp', () => {
   it('is true for Facebook and Messenger, false for Instagram / normal browsers', () => {
      expect(isFacebookInApp(detectInAppBrowser(UA.fbIos))).toBe(true);
      expect(isFacebookInApp(detectInAppBrowser(UA.messengerIos))).toBe(true);
      expect(isFacebookInApp(detectInAppBrowser(UA.instagramIos))).toBe(false);
      expect(isFacebookInApp(detectInAppBrowser(UA.chromeAndroid))).toBe(false);
   });
});

describe('buildChromeUrl', () => {
   it('builds an Android Chrome intent', () => {
      const url = buildChromeUrl(REPAY, detectInAppBrowser(UA.fbAndroid));
      expect(url).toMatch(/^intent:\/\/moodeng\.app\/repay#Intent;/);
      expect(url).toContain('package=com.android.chrome');
   });

   it('builds an iOS googlechromes scheme', () => {
      expect(buildChromeUrl(REPAY, detectInAppBrowser(UA.fbIos))).toBe('googlechromes://moodeng.app/repay');
   });
});

describe('buildSafariUrl', () => {
   it('builds an iOS x-safari link and nothing on Android', () => {
      expect(buildSafariUrl(REPAY, detectInAppBrowser(UA.fbIos))).toBe('x-safari-https://moodeng.app/repay');
      expect(buildSafariUrl(REPAY, detectInAppBrowser(UA.fbAndroid))).toBeNull();
   });
});

describe('shouldBlockRepayForInAppBrowser', () => {
   const block = (ua: string, isBaseWallet: boolean, isPreview = false) =>
      shouldBlockRepayForInAppBrowser({ info: detectInAppBrowser(ua), isBaseWallet, isPreview });

   it('blocks a Base-wallet borrower inside a named in-app browser (FB / Messenger / Instagram)', () => {
      expect(block(UA.fbIos, true)).toBe(true);
      expect(block(UA.fbAndroid, true)).toBe(true);
      expect(block(UA.messengerIos, true)).toBe(true);
      expect(block(UA.instagramIos, true)).toBe(true);
   });

   it('does NOT block embedded-wallet users (they work inside in-app browsers)', () => {
      expect(block(UA.fbIos, false)).toBe(false);
      expect(block(UA.instagramIos, false)).toBe(false);
   });

   it('does NOT block normal browsers', () => {
      expect(block(UA.chromeAndroid, true)).toBe(false);
      expect(block(UA.safariIos, true)).toBe(false);
   });

   it('never blocks in preview/demo mode', () => {
      expect(block(UA.fbIos, true, true)).toBe(false);
   });
});
