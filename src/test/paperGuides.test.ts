// The guides (@/lib/papersHowTo): which one a mistake opens, at which step, with which words; what is asked, and only once; an
// app we could not confirm gets the plain steps. The card itself: paperFault.test.ts.
import { existsSync, statSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';

import { type FaultPaper, paperFault } from '@/lib/paperFaults';
import { OTHER_GUIDE_IDS, OTHER_GUIDES, type OtherGuide, phoneKind } from '@/lib/paperGuides';
import {
   type AppGuideSpec,
   appLogo,
   GUIDE_APPS,
   guidePicks,
   guidePicture,
   type GuideStep,
   monthsBefore,
   openGuide,
   otherHalf,
   type PickGroup,
   type PickId,
   saveGuidePick,
   stepWithDays
} from '@/lib/papersHowTo';
import type { PapersLanguage, SawApp } from '@/lib/papersStep';
import { FAULT_STATES } from '@/views/dashboard-v2/papersFaultStates';

const NOW = new Date('2026-12-30T04:00:00Z');
type Picks = Partial<Record<PickGroup, PickId>>;
const from = (paper: FaultPaper, picks: Picks = {}, lang: PapersLanguage = 'en', way?: 'pdf' | 'shots' | 'easier') => {
   const fault = paperFault(paper, lang, NOW);
   if (!fault) throw new Error('no fault');
   return openGuide(paper, fault, lang, picks, NOW, way);
};
const open = (state: string, picks: Picks = {}, lang: PapersLanguage = 'en') => from(FAULT_STATES[state].paper, picks, lang);
const guide = (...args: Parameters<typeof open>): AppGuideSpec => {
   const got = open(...args);
   if (!got?.guide) throw new Error(`${args[0]}: no guide`);
   return got.guide;
};
const shots = (state: string, picks: Picks = {}) => from(FAULT_STATES[state].paper, picks, 'en', 'shots')?.guide as AppGuideSpec;
const fix = (g: AppGuideSpec): GuideStep | undefined => g.steps.find((s) => s.fix);
/** Too few days, from this app, the last 30 days all missing. */
const short = (provider: SawApp): FaultPaper => ({ ...FAULT_STATES['short_history-plain'].paper, saw: { provider } });
const shortGuide = (provider: SawApp, lang: PapersLanguage = 'en') => from(short(provider), {}, lang)?.guide as AppGuideSpec;

describe('money histories: the step that fixes it, with the days', () => {
   it('GCash: too few days opens at the dates', () => {
      const g = guide('short_history-dates');
      expect(g.steps).toHaveLength(5);
      expect(fix(g)).toEqual({ pic: 'range', first: 'Check your email address', text: 'Pick 15 Dec to today', fix: true });
      expect(g.steps[3].note).toContain('Spam');
      expect(fix(guide('short_history-dates-in-one-go'))?.text).toBe('Pick 1 Dec to today');
   });
   it('one screen of a long list: the screenshots way, to the end, one tap from the PDF', () => {
      expect(shots('short_history-one_screen').steps.map((s) => s.text)).toEqual([
         'Open GCash. Tap Transactions, not Inbox',
         'Tap Load More until you see 1 Dec',
         'Screenshot every page from 1 Dec to today'
      ]);
      const mari = from({ ...short('maribank'), saw: { provider: 'maribank', shape: 'one_screen' } }, {}, 'en', 'shots')
         ?.guide as AppGuideSpec;
      expect(fix(mari)).toMatchObject({ pic: 'shot', first: 'Scroll down to the end of the list' });
   });
   it('cut off = the file; glare = a screenshot; the wrong paper = the list', () => {
      expect(fix(guide('cut_off-plain', { app: 'gcash' }))?.pic).toBe('file');
      expect(fix(shots('unreadable-glare', { app: 'maribank' }))).toMatchObject({ pic: 'shot', first: 'Not a photo of the screen' });
      expect(fix(guide('wrong_paper-receipt', { app: 'gcash' }))?.pic).toBe('menu');
   });
   it('an app with whole-month files: last month when all is asked, screenshots when it is about days of this month', () => {
      expect(fix(shortGuide('maribank'))?.text).toBe('Pick November');
      expect(fix(shortGuide('cimb'))).toMatchObject({ first: 'Tap Continue', text: 'Pick November', lines: ['Tap Generate'] });
      const rest = {
         ...short('maribank'),
         saw: { provider: 'maribank', from: '2026-12-01', to: '2026-12-14', adds_up: true }
      } as FaultPaper;
      const g = from(rest)?.guide as AppGuideSpec;
      expect(fix(g)).toMatchObject({ pic: 'shot', text: 'Screenshot every page from 15 Dec to today' });
      // Two months asked.
      const two = { ...FAULT_STATES['short_history-no_dates'].paper, saw: { provider: 'maribank' } } as FaultPaper;
      expect(fix(from(two)?.guide as AppGuideSpec)?.text).toBe('Pick October and November');
      // Where the pay arrives must reach today: never last month's file.
      const lands = { ...FAULT_STATES['old_history-lands'].paper, saw: { provider: 'maribank', to: '2026-11-28' } } as FaultPaper;
      expect(fix(from(lands)?.guide as AppGuideSpec)?.pic).toBe('shot');
   });
   it('Metrobank names no dates: said as "if it asks"', () => {
      expect(fix(shortGuide('metrobank'))).toMatchObject({ pic: 'file', lines: ['If it asks for dates: 1 Dec to today'] });
   });
   it('not confirmed = the plain steps and a person; confirmed = its own', () => {
      expect(GUIDE_APPS.filter((app) => shortGuide(app).plain)).toEqual(['maya', 'landbank']);
      expect(shortGuide('landbank').steps[0].text).toBe('Open Landbank');
   });
   it('every app, both languages: at most five steps for a PDF and four else, one open, no "30 days" left, a logo', () => {
      for (const app of GUIDE_APPS)
         for (const lang of ['en', 'fil'] as const) {
            const g = shortGuide(app, lang);
            expect(g.steps.length, app).toBeLessThanOrEqual(g.way === 'pdf' ? 5 : 4);
            expect(
               g.steps.filter((s) => s.fix),
               app
            ).toHaveLength(1);
            expect(JSON.stringify(g.steps), app).not.toMatch(/30 days|30 araw/);
            expect(existsSync(`public${appLogo(app)}`), app).toBe(true);
         }
      expect(stepWithDays('I-tap ang Submit Request', { from: '2026-12-01', to: '2026-12-30' }, '2026-12-30', 'fil')).toBe(
         'I-tap ang Submit Request'
      );
   });
});

describe('what is asked', () => {
   it('never when the paper said it; once when not, and it can be changed', () => {
      expect(open('short_history-dates', { app: 'maya' })).toMatchObject({ guide: { id: 'gcash' }, asked: null });
      expect(open('short_history-plain')).toEqual({ pick: 'app' });
      expect(open('short_history-plain', { app: 'bpi' })).toMatchObject({ guide: { id: 'bpi' }, asked: 'app' });
   });
   it('no money on that account: another one is asked for, not a guide to the same one', () => {
      const paper = { ...FAULT_STATES['no_money-empty'].paper, saw: { provider: 'gcash', flow: 'empty' } } as FaultPaper;
      expect(from(paper)).toEqual({ pick: 'app' });
      expect(from(paper, { app: 'gcash' })).toEqual({ pick: 'app' });
      expect(from(paper, { app: 'bdo' })).toMatchObject({ guide: { id: 'bdo' }, asked: 'app' });
   });
   it('a pick of another kind is not an app; a paper we cannot use has no guide', () => {
      expect(open('short_history-plain', { app: 'earn_own' })).toEqual({ pick: 'app' });
      expect(open('garbled_print-plain')).toBeNull();
      expect(open('garbled_print-file')).toBeNull();
   });
});

describe('payslips, earnings, bills, passwords', () => {
   it('half a month: which half, by its days', () => {
      expect(fix(guide('half_month-first_half'))?.text).toBe('Find your payslip for 16 to 31 Dec');
      expect(fix(guide('half_month-second_half'))?.text).toBe('Find your payslip for 1 to 15 Nov');
      expect(fix(guide('half_month-weekly'))?.text).toBe('Find your payslip for the other weeks of December');
      expect(fix(guide('half_month-plain'))?.text).toBe('Find the other payslip of the same month');
      expect(otherHalf({ saw: {} }, 'first_half', 'en')).toBeNull();
   });
   it('a photo of a paper: how to take it; a photo of a screen: a screenshot; else how it came is asked', () => {
      expect(fix(guide('unreadable-dark'))?.text).toContain('window');
      expect(fix(guide('unreadable-blur'))?.text).toContain('still');
      expect(fix(guide('unreadable-small'))?.text).toContain('close');
      expect(fix(guide('cut_off-corners'))?.text).toContain('four corners');
      expect(open('old_history-payslip')).toEqual({ pick: 'payslip' });
      expect(fix(guide('old_history-payslip', { payslip: 'payslip_site' }))?.text).toBe('Pick your latest one');
   });
   it('no payslip at all: three papers to choose from, none marked', () => {
      const g = guide('wrong_paper-not-payslip', { payslip: 'payslip_none' });
      expect(g.loose).toBe(true);
      expect(fix(g)).toBeUndefined();
   });
   it('earnings: the older months by name; orders = the payouts', () => {
      expect(open('short_earnings-months')).toEqual({ pick: 'earnings' });
      expect(fix(guide('short_earnings-months', { earnings: 'earn_seller' }))?.text).toBe('Pick October and November');
      expect(fix(guide('short_earnings-orders', { earnings: 'earn_seller' }))?.text).toContain('not the orders');
      expect(fix(guide('old_history-earnings', { earnings: 'earn_freelance' }))?.text).toBe('Pick this month');
      expect(monthsBefore({ saw: { from: '2026-01-02', to: '2026-01-30' } }, 'en')).toBe('November and December');
      expect(monthsBefore({ saw: {} }, 'en')).toBeNull();
   });
   it('bills and GScore: their own guide, nothing asked', () => {
      const ids = ['electric', 'medical', 'bill', 'gscore'].map((k) => guide(`wrong_paper-${k}`).id);
      expect(ids).toEqual(['bill_electric', 'bill_medical', 'bill_other', 'gscore']);
   });
   it('a locked PDF: the rule of the app it came from; two tries = screenshots', () => {
      expect(guide('locked_pdf-gcash')).toMatchObject({ id: 'pdf_gcash', button: 'password' });
      expect(guide('locked_pdf-bank')).toMatchObject({ id: 'pdf_bank', logo: '/bank-logos/bpi.webp' });
      expect(guide('locked_pdf-plain', { app: 'metrobank' }).id).toBe('pdf_metrobank');
      expect(guide('locked_pdf-many')).toMatchObject({ id: 'pdf_bank', button: 'password' });
      expect(guide('locked_pdf-give_up')).toMatchObject({ id: 'gcash', button: 'send' });
   });
});

describe('how to take a screenshot: only in an app we do not know', () => {
   it('the general guides that ask for one, and the plain steps; never an app whose taps we know', () => {
      const has = OTHER_GUIDE_IDS.filter((id) => (OTHER_GUIDES[id] as OtherGuide).steps.some((x) => x.press));
      expect(has).toEqual(['payslip_site', 'earn_rider', 'earn_seller', 'earn_freelance', 'bill_electric', 'gscore']);
      // Every line of a guide that says "screenshot" shows how.
      for (const id of OTHER_GUIDE_IDS)
         for (const x of (OTHER_GUIDES[id] as OtherGuide).steps) expect(x.press === true, id).toBe(/screenshot/i.test(x.en));
      expect(GUIDE_APPS.filter((app) => shortGuide(app).steps.some((x) => x.press))).toEqual(['maya', 'landbank']);
      expect(guide('short_history-plain', { app: 'other' }).steps.filter((x) => x.press)).toHaveLength(1);
      expect(guide('short_history-one_screen').steps.some((x) => x.press)).toBe(false);
   });
   it('which buttons: the phone they are on', () => {
      expect(phoneKind({ userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-A057F) [FBAN/EMA]' })).toBe('android');
      expect(phoneKind({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) [FBAN/FBIOS]' })).toBe('iphone');
      expect(phoneKind({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 5 })).toBe('iphone');
      expect(phoneKind({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 0 })).toBe('unknown');
      expect(phoneKind(undefined)).toBe('unknown');
   });
});

describe('the table', () => {
   it('at most four steps, both languages, a source where a menu is named, every picture there and small', () => {
      const pics = new Set<string>([
         'open',
         'menu',
         'range',
         'shot',
         'file',
         'mail',
         'history',
         'payslip',
         'earnings',
         'bill',
         'gscore',
         'press_android',
         'press_iphone'
      ]);
      for (const id of OTHER_GUIDE_IDS) {
         const g: OtherGuide = OTHER_GUIDES[id];
         expect(g.steps.length, id).toBeLessThanOrEqual(4);
         if (g.menus)
            expect(
               g.sources.some((x) => x.kind === 'official'),
               id
            ).toBe(true);
         for (const s of g.steps) {
            pics.add(s.pic);
            expect(s.en && s.fil, id).toBeTruthy();
            if (s.known)
               expect(
                  [s.known.en, s.known.fil].every((t) => t.includes('{what}')),
                  id
               ).toBe(true);
         }
      }
      for (const name of pics) {
         const file = `public${guidePicture(name as never)}`;
         expect(existsSync(file), file).toBe(true);
         expect(statSync(file).size, file).toBeLessThanOrEqual(15_000);
      }
   });
   it('never says why we check: no betting, no AI', () => {
      expect(JSON.stringify(OTHER_GUIDE_IDS.map((id) => ({ ...OTHER_GUIDES[id], sources: [] })))).not.toMatch(
         /\bbet|gambl|sugal|\bAI\b|fake|edited/i
      );
   });
});

describe('what they picked is kept for that person on this phone', () => {
   beforeEach(() => window.localStorage.clear());
   it('per person; nothing without a person; junk is ignored', () => {
      saveGuidePick('person-a', 'app', 'bpi');
      saveGuidePick('person-a', 'payslip', 'payslip_email');
      expect(guidePicks('person-a')).toEqual({ app: 'bpi', payslip: 'payslip_email' });
      expect(guidePicks('person-b')).toEqual({});
      saveGuidePick(undefined, 'app', 'bdo');
      expect(guidePicks(undefined)).toEqual({});
      window.localStorage.setItem('papers_guide_pick:app:person-b', 'nonsense');
      expect(guidePicks('person-b')).toEqual({});
   });
});
