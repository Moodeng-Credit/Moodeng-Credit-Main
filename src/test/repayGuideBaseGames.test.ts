// Repay step 3 (owner 2026-12-05): the Base games stand in for the address card only, right before the address,
// never at the start of the guide. The cards before it render untouched, and a card without `wrap` (every
// cash-out guide) renders exactly as it did.
import { createElement as h, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import GuideCards from '@/components/guide/GuideCards';
import { writeStep } from '@/lib/stepMemory';
import { BaseLessonGateView } from '@/views/baseLessons/BaseLessonGate';
import type { BaseLessonsServerState, QueryStatus } from '@/views/baseLessons/placement';
import AppGuideSteps, { guideCardTotal } from '@/views/repay/AppGuideSteps';

vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: 'en' }) }));

const firstTimer: BaseLessonsServerState = {
   enabled: true,
   lesson_passed_at: null,
   pinball_done_at: null,
   basket_done_at: null,
   history_cashout: false,
   history_repay: false
};

const KEY = 'test-repay-guide';
const addressCard = h('button', { type: 'button', className: 'addr' }, '0x12…ab');

const guideAt = (index: number, status: QueryStatus = 'success', appId: 'gcrypto' | 'pdax' = 'gcrypto', openAppNote: string | null = null) => {
   writeStep(KEY, index);
   return renderToStaticMarkup(
      h(AppGuideSteps, {
         appId,
         appName: appId === 'gcrypto' ? 'GCrypto' : 'PDAX',
         appLogo: null,
         path: '',
         buyTip: 'Buy $124.70 USDC',
         money: 'pesos',
         openApp: () => {},
         openAppNote,
         addressCard,
         finalStep: h('p', null, 'waiting'),
         howMuch: h('div', { 'data-testid': 'how-much' }, '124.70'),
         buyField: h('div', { 'data-testid': 'copy-amount' }, 'Copy amount'),
         memoryKey: KEY,
         renderCopyCard: (card: ReactNode) =>
            h(BaseLessonGateView, { where: 'repay', app: appId === 'gcrypto' ? 'GCrypto' : 'PDAX', status, state: firstTimer, children: card })
      })
   );
};

afterEach(() => {
   window.localStorage.clear();
   window.sessionStorage.clear();
});

describe('Repay guide: Base games right before the address', () => {
   it('GCrypto has 7 steps: top up, how much, buy, address, send, processing, waiting', () => {
      expect(guideCardTotal('gcrypto')).toBe(7);
      expect(guideCardTotal('pdax')).toBe(8);
   });

   it('the cards before the address show as normal for a first-timer (no games at the start)', () => {
      expect(guideAt(0)).toContain('Open GCrypto, top up pesos');
      const howMuch = guideAt(1);
      expect(howMuch).toContain('How much USDC to buy');
      expect(howMuch).toContain('data-testid="how-much"');
      expect(howMuch).toContain('Got it');
      const buy = guideAt(2);
      expect(buy).toContain('Buy USDC (Base)');
      expect(buy).toContain('data-testid="copy-amount"');
      // One number per card: the yellow "Buy $X" tip is gone when the copy field is there.
      expect(buy).not.toContain('Buy $124.70 USDC');
   });

   it('at the address card a first-timer gets the games in its place: no address, no tick box', () => {
      const out = guideAt(3);
      expect(out).not.toContain('0x12…ab');
      expect(out).not.toContain('Copy your Moodeng address');
      // The steps already done still show above.
      expect(out).toContain('3 steps done');
   });

   it('PDAX: same spot (after the pesos buy card), and the pesos card carries the copy field', () => {
      expect(guideAt(3, 'success', 'pdax')).toContain('data-testid="copy-amount"');
      expect(guideAt(4, 'success', 'pdax')).not.toContain('0x12…ab');
   });

   it('lessons not loaded / error: the address card shows untouched', () => {
      const out = guideAt(3, 'error');
      expect(out).toContain('0x12…ab');
      expect(out).toContain('Copy your Moodeng address');
   });
});

describe('Repay guide inside Messenger on Android: no app button, one line instead', () => {
   const note = 'Open the GCash app on your phone, then come back here.';

   it('swaps the button for the line on the card that opens the app, and only there', () => {
      const out = guideAt(0, 'success', 'gcrypto', note);
      expect(out).toContain(note);
      expect(out).not.toContain('lucide-external-link');
      expect(out).toContain('I topped up');
      expect(guideAt(1, 'success', 'gcrypto', note)).not.toContain(note);
   });

   it('keeps the button everywhere else', () => {
      const out = guideAt(0);
      expect(out).toContain('lucide-external-link');
      expect(out).not.toContain(note);
   });
});

describe('GuideCards wrap (cash-out never passes one)', () => {
   const cards = [
      { key: 'a', title: 'First' },
      { key: 'b', title: 'Second', wrap: (card: ReactNode) => h('div', { 'data-wrapped': 'yes' }, card) }
   ];
   const plain = [{ key: 'a', title: 'First' }, { key: 'b', title: 'Second' }];
   const at = (index: number, list: typeof plain) => {
      writeStep(KEY, index);
      return renderToStaticMarkup(h(GuideCards, { appName: 'X', cards: list, memoryKey: KEY }));
   };

   it('a card without wrap renders exactly as before', () => {
      expect(at(0, cards)).toBe(at(0, plain));
   });
   it('wrap is applied only while its card shows, around the whole card', () => {
      const out = at(1, cards);
      expect(out.startsWith('<div class="flex scroll-mt-24')).toBe(true);
      expect(out).toMatch(/<div data-wrapped="yes"><div[^>]*>.*Second/);
      expect(out.replace('<div data-wrapped="yes">', '').replace(/<\/div><\/div>$/, '</div>')).toBe(at(1, plain));
   });
});
