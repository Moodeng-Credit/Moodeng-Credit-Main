import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { buildInviteLink } from '@/views/dashboard-v2/dashboardV2Model';
import { RepayStreakCelebration } from '@/views/dashboard-v2/components/RepayStreak';
import ShareWinButton, { ShareWinSheet, ShareWinView } from '@/views/shareWins/ShareWinButton';
import {
   hasBareOla,
   SHARE_BANNED,
   SHARE_WIN_STRINGS,
   type ShareMoment,
   winCaption,
   winImageCopy,
   winSheetTexts,
   winText,
   type WinLang
} from '@/views/shareWins/strings';

// "Share my win" (share_wins). The owner's hard rule: a share never says or implies a loan, a debt, money owed
// or paid back, in any language. Every string a share can carry is scanned here, plus every literal in the
// share sources; and with the switch off nothing renders anywhere.

const box = vi.hoisted(() => ({ locale: 'en' }));
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: box.locale }) }));

const LANGS: WinLang[] = ['en', 'fil'];
const MOMENTS: ShareMoment[] = [
   ...Array.from({ length: 12 }, (_, i) => ({ kind: 'streak' as const, n: i })),
   { kind: 'grew' },
   ...['munch', 'bite', 'tug', 'bangka', 'unknown'].flatMap((game) => [0, 1, 2, 3, 4].map((place) => ({ kind: 'game' as const, game, place })))
];

/** Every string a share can put on the picture, in the caption or on the sheet. */
const everyShareString = (): string[] => {
   const out: string[] = [];
   for (const v of Object.values(SHARE_WIN_STRINGS)) out.push(v.en, v.fil);
   for (const lang of LANGS) {
      for (const m of MOMENTS) out.push(...Object.values(winImageCopy(lang, m)));
      // the caption as the app builds it (real invite link); the link itself is a code, not words
      out.push(winCaption(lang, buildInviteLink('MARIAC12345')).replace(buildInviteLink('MARIAC12345'), ''), winCaption(lang, null));
      out.push(...Object.values(winSheetTexts(lang)));
   }
   return out;
};

describe('share copy never mentions a loan, debt or money (both languages)', () => {
   it('the banned list catches what it must', () => {
      for (const bad of [
         'I repaid my loan',
         'Bayad na ang utang ko',
         'nagbayad on time',
         'Saya sudah bayar',
         'Humiram ako',
         'Paid back $10',
         '₱500 lang',
         'no more debt',
         'I owe nothing',
         'Moodeng Credit',
         'interest free',
         'repayment streak',
         'borrowed money',
         'cash prize',
         'Place your bet',
         'jackpot',
         'get cashback',
         'win money now',
         'walang 5-6',
         'fight the loan sharks',
         'paid before due',
         'not late',
         'pautang',
         'hutang',
         'pinjaman',
         'I paid on time',
         'pay day',
         'payment done',
         'hulog ko'
      ]) {
         expect(SHARE_BANNED.test(bad), bad).toBe(true);
      }
      expect(hasBareOla('Fight the OLAs')).toBe(true);
      expect(hasBareOla('Team Moodeng vs illegal OLAs')).toBe(false);
   });
   it('no share string carries a banned word or a bare "OLA"', () => {
      const all = everyShareString();
      expect(all.length).toBeGreaterThan(200);
      for (const s of all) {
         expect(SHARE_BANNED.test(s), s).toBe(false);
         expect(hasBareOla(s), s).toBe(false);
      }
   });
   it('no digit-with-currency and no Pandesal amount on the picture (no "money" of any kind)', () => {
      for (const lang of LANGS) {
         for (const m of MOMENTS) {
            for (const s of Object.values(winImageCopy(lang, m))) expect(s, s).not.toMatch(/pandesal|\d+\s*(php|pesos?|usd)/i);
         }
      }
   });
   it('every literal in the share sources passes too', () => {
      const dir = join(__dirname, '..', 'views', 'shareWins');
      for (const f of readdirSync(dir)) {
         const src = readFileSync(join(dir, f), 'utf8')
            .split('\n')
            .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
            .join('\n');
         const lits = (src.match(/'[^'\n]*'|`[^`\n]*`|>[^<>{}\n]+</g) ?? []).filter((l) => !/^'@\/|^'react|^'node:/.test(l));
         for (const s of lits) {
            // (code, not copy: template literals that build keys, and paths)
            if (s.includes('SHARE_BANNED') || s.startsWith("'/") || s.includes('${')) continue;
            expect(SHARE_BANNED.test(s) && !/[\\[\]|]/.test(s), `${f}: ${s}`).toBe(false);
         }
      }
   });
   it('both languages for every key, the same placeholders, and the native-check note', () => {
      const ph = (s: string) => (s.match(/\{[a-z]+\}/g) ?? []).sort().join();
      for (const [key, v] of Object.entries(SHARE_WIN_STRINGS)) {
         expect(v.en.trim(), key).not.toBe('');
         expect(v.fil.trim(), key).not.toBe('');
         expect(ph(v.fil), key).toBe(ph(v.en));
      }
      expect(readFileSync(join(__dirname, '..', 'views', 'shareWins', 'strings.ts'), 'utf8')).toMatch(/NATIVE CHECK NEEDED/);
   });
});

describe('the three moments', () => {
   it('a promise kept: "PROMISE KEPT 🔥" and the count', () => {
      expect(winImageCopy('en', { kind: 'streak', n: 4 })).toMatchObject({ line1: 'PROMISE KEPT 🔥', streak: '🔥 4 IN A ROW' });
      expect(winImageCopy('en', { kind: 'streak', n: 1 }).streak).toBe('🔥 1 PROMISE KEPT');
      expect(winImageCopy('fil', { kind: 'streak', n: 3 }).streak).toBe('🔥 3 SUNOD-SUNOD');
   });
   it('Moodeng grew', () => {
      expect(winImageCopy('en', { kind: 'grew' }).line1).toBe('MY MOODENG GREW 🦛');
      expect(winImageCopy('fil', { kind: 'grew' }).line1).toBe('LUMAKI ANG MOODENG KO 🦛');
   });
   it('a game: place and game name only', () => {
      expect(winImageCopy('en', { kind: 'game', game: 'munch', place: 0 })).toMatchObject({ line1: 'FIESTA CHAMP 🏆', line2: 'BAMBOO MUNCH 🎋', streak: '🥇 1ST PLACE' });
      expect(winImageCopy('en', { kind: 'game', game: 'tug', place: 3 }).streak).toBe('⭐ I RACED TODAY');
   });
   it('the caption carries the invite link, never a loan word', () => {
      expect(winCaption('en', 'https://moodeng.app/r/X')).toBe('Team Moodeng 🦛 vs illegal OLAs. Join me: https://moodeng.app/r/X');
      expect(winText('fil', 'button')).toBe('I-share ang panalo ko 🎉');
   });
});

const store = configureStore({ reducer: { auth: () => ({ user: { id: 'u1', userRole: 'borrower' } }) } });
const html = (el: ReactElement) =>
   renderToStaticMarkup(
      createElement(Provider, { store }, createElement(QueryClientProvider, { client: new QueryClient() }, createElement(MemoryRouter, null, el)))
   );

describe('switch off (or unknown): nothing renders', () => {
   it('the button renders nothing while my_share_wins has not said yes', () => {
      for (const m of MOMENTS.slice(0, 3)) expect(html(createElement(ShareWinButton, { moment: m }))).toBe('');
      expect(html(createElement(ShareWinButton, { moment: { kind: 'grew' }, enabled: false }))).toBe('');
   });
   it('the paid-screen streak card has no share link in preview / off', () => {
      const markup = html(createElement(RepayStreakCelebration, { isPreview: true }));
      expect(markup).not.toContain('share-win');
      expect(markup).toBe(readFileSync('src/test/fixtures/invite-share-off/repay-streak-celebration.html', 'utf8'));
   });
});

describe('switch on: one quiet link, the sheet opens only on a tap', () => {
   it('the link is a plain text button (not a purple one) and no sheet is open', () => {
      const markup = html(createElement(ShareWinView, { moment: { kind: 'streak', n: 3 }, link: null }));
      expect(markup).toContain('data-testid="share-win"');
      expect(markup).toContain('Share my win 🎉');
      expect(markup).not.toContain('linear-gradient');
      expect(markup).not.toContain('role="dialog"');
   });
   it('the sheet: Filipino words, the photo stays on the phone, compact for small phones', () => {
      box.locale = 'fil';
      const markup = html(createElement(ShareWinSheet, { moment: { kind: 'grew' }, link: null, onClose: () => undefined }));
      box.locale = 'en';
      expect(markup).toContain('Ipakita ang saya mo 🦛');
      expect(markup).toContain('Sa phone mo lang ang photo mo.');
      expect(markup).toContain('data-testid="share-win-sheet"');
      expect(markup).toContain('overflow-y-auto');
      expect(SHARE_BANNED.test(markup.replace(/<[^>]+>/g, ' '))).toBe(false);
   });
});
