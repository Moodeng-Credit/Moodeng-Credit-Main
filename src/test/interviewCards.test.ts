// The interview cards' strings table and the design mapping (look.ts): every key in both languages, no banned
// word anywhere an applicant can read, the approved wording mapped onto the engine's option ids.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { almostLine, dateWords, linesOf, lookOf, optionsOf, replyOf, resumeItems, videoFallbacks } from '@/app/screen/intake/interviewCards/look';
import { CARD_STRINGS, MAX_ATTEMPTS, TAGLISH_STATUS } from '@/app/screen/intake/interviewCards/strings';
import { applicantStrings, emptyState, MAX_VIDEO_TRIES, nextQuestion, type Question } from '@/lib/intake/interview';
import { helpStrings } from '@/lib/intake/interviewHelp';
import { ev, proven } from '@/test/interviewSim';

type Ask = Extract<Question, { done: false }>;
const BANNED = /wallet|loan shark|\bscore\b|\btier\b|rejected|gambling problem|desperate|lying/i;

describe('cards strings table', () => {
   it('every key in English and Taglish, none empty; Taglish marked for a native check', () => {
      for (const [k, v] of Object.entries(CARD_STRINGS)) {
         expect(v.en.trim().length, k).toBeGreaterThan(0);
         expect(v.fil.trim().length, k).toBeGreaterThan(0);
      }
      expect(TAGLISH_STATUS).toBe('needs native check');
      expect(Object.keys(CARD_STRINGS).length).toBeGreaterThan(150);
   });
   it('no banned word on any card, in the help rounds, or in the engine copy an applicant sees', () => {
      const all = [...Object.values(CARD_STRINGS).flatMap((v) => [v.en, v.fil]), ...helpStrings(), ...applicantStrings()];
      // The server's passbook wording says "e-wallet": the card shows its own line instead (alQPassbook).
      const shown = all.filter((t) => !/e-wallet/.test(t));
      for (const t of shown) expect(t, t).not.toMatch(BANNED);
      expect(almostLine('history', 'passbook', 'No e-wallet history? That’s okay.', 'en')).not.toMatch(BANNED);
      expect(almostLine('history', 'passbook', 'x', 'fil')).not.toMatch(BANNED);
   });
   it('the approved wording from STRINGS.md, word for word, where it is used', () => {
      expect(CARD_STRINGS.think2.en).toBe('Hmm, let me ask that a simpler way…');
      expect(CARD_STRINGS.recMore.en).toBe('A little more. At least 15 seconds.');
      expect(CARD_STRINGS.vFail.en).toBe('Oh no, that did not record. Not your fault!');
      expect(CARD_STRINGS.ltMsg).toEqual({ en: 'One more thing would help.', fil: 'Isa pa sanang tulong.' });
      expect(CARD_STRINGS.hSend.en).toBe('Send {n} pages');
      const md = readFileSync('src/app/screen/intake/interviewCards/strings.ts', 'utf8');
      expect(md).toMatch(/needs native check/);
   });
   it('the retake limit is the engine’s constant (2 recordings per video question)', () => {
      expect(MAX_ATTEMPTS).toBe(MAX_VIDEO_TRIES);
      expect(MAX_ATTEMPTS).toBe(2);
   });
});

describe('the design mapping', () => {
   const tier2 = proven(12_000);
   const firstVideo = nextQuestion(emptyState(), tier2, 'en') as Ask;
   it('a video: the bay, Moodeng listening, "Now a short video" before the question', () => {
      expect(firstVideo.kind).toBe('video');
      expect(lookOf(firstVideo)).toEqual({ bg: 'bay', hip: 'h-listen' });
      expect(linesOf(firstVideo, firstVideo.text, 'en')[0].text).toBe('Now a short video. Just talk to me!');
   });
   it('the three wordings: level 2 thinks first ("a simpler way"), level 3 "just tap the closest one"', () => {
      const base = { ...firstVideo, kind: 'fact' as const, fact: 'payday' as const, video: null };
      expect(linesOf({ ...base, level: 1 }, 'Q', 'en')).toEqual([{ text: 'Q' }]);
      expect(linesOf({ ...base, level: 2 }, 'Q', 'en')).toEqual([{ text: 'Hmm, let me ask that a simpler way…', think: true }, { text: 'Q' }]);
      expect(linesOf({ ...base, level: 3 }, 'Q', 'fil')[0]).toEqual({ text: 'Okay lang! I-tap lang ang pinakamalapit.', think: true });
   });
   it('approved answer words on the engine’s ids (ids unchanged); the unit question keeps its own words', () => {
      const pay = { ...firstVideo, kind: 'fact' as const, fact: 'payday' as const };
      const shown = optionsOf(pay, [{ id: 'd1530', label: '15th and 30th' }, { id: 'day', label: 'Every day' }, { id: 'end', label: 'End of the month' }], 'fil');
      expect(shown).toEqual([
         { id: 'd1530', label: 'Kinsenas at katapusan' },
         { id: 'day', label: 'Araw-araw' },
         { id: 'end', label: 'End of the month' }
      ]);
      const unit = { ...firstVideo, kind: 'unit' as const, fact: null };
      expect(optionsOf(unit, [{ id: 'day', label: 'One day' }], 'en')).toEqual([{ id: 'day', label: 'One day' }]);
      const svs = { ...firstVideo, kind: 'follow' as const, contra: 'said_vs_shown' as const };
      expect(optionsOf(svs, [{ id: 'sales', label: 'x' }], 'en')[0].label).toBe('That was sales, not what I keep');
      expect(replyOf(svs, 'sales', 'en')).toBe('That happens a lot. Thank you!');
      expect(replyOf(svs, 'other_account', 'en')).toBe('Okay! Let’s add that one too.');
   });
   it('"Welcome back! 2 things left." follows what is still open', () => {
      const r = resumeItems(ev({ hasProof: true }), { history: true, bill: true }, true, 'en');
      expect(r.left).toBe(3);
      expect(r.line).toBe('Welcome back! **3** things left.');
      const one = resumeItems(ev({ hasProof: true, hasHistory: true, hasBill: true }), { history: true, bill: true }, true, 'en');
      expect([one.left, one.line]).toEqual([1, 'Welcome back! **1** thing left.']);
   });
   it('video fallbacks in the approved order: try again → Messenger → Chrome help → type', () => {
      expect(videoFallbacks({ attemptsLeft: 1, messenger: true, chromeHelp: true, typeAllowed: true })).toEqual(['again', 'messenger', 'chrome', 'type']);
      // Past the retake limit: no "Try again", the other ways stay.
      expect(videoFallbacks({ attemptsLeft: 0, messenger: true, chromeHelp: true, typeAllowed: true })).toEqual(['messenger', 'chrome', 'type']);
   });
   it('the try-again date in words', () => {
      expect(dateWords('2026-12-30', 'en')).toMatch(/December 30, 2026/);
      expect(dateWords('bad', 'en')).toBeNull();
   });
});
