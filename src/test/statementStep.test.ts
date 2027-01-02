// Statement step (spec 3.11 update): the pure rules (coverage and date sentences in Manila days, the locked-PDF
// password list, blank screenshots, the gate / card machine, the team line and the auto-approve input), the
// how-to table and every string in both languages. The cards themselves: statementCards.test.ts.
import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it, vi } from 'vitest';

import { repeatAutoEligible, type EligInput } from '../../supabase/functions/_shared/repeatAutoEligible';
import { addDays, ASK_GOOD_DAYS, coverageOf, fileRange, isFresh, isOld, lastMonthOf, manilaToday, monthShown, quietUntil, twoLongest } from '../../supabase/functions/_shared/statementCoverage';
import { candidatePasswords, lastFours, MAX_CANDIDATES, squash, surnameForms, typedMatchesSurname } from '../../supabase/functions/_shared/statementPasswords';
import { STATEMENT_COULD_NOT_CHECK, statementEligOf, statementForPreScreening, statementForRequest, statementReasons, statementTeamLine } from '../../supabase/functions/_shared/statementTeam';
import { isBlankPixels } from '@/lib/statement/blank';
import { FIRST_LIST, fileRouteOf, HOWTO, type HowToRoute, MORE_LIST, PROVIDER_IDS } from '@/lib/statement/howto';
import { askSecondAccount, canSubmit, doneKind, gateOf, howToShow, isFinished, routeMarkOf, MAX_READ_RETRIES, isQuiet, noCheckButtons, parseStatementState, QUIET_IN_PHP, QUIET_ROWS, uploadButtons, viewAfterRead, viewAfterWrongPassword } from '@/lib/statement/machine';
import { STATEMENT_STRINGS } from '@/lib/statement/strings';
import { barSegments, coverageLines, dayWord, longDayWord, seenLabel } from '@/lib/statement/words';

const TODAY = '2026-11-30';
export const BANNED = /\b(wallet|loan shark|tier|score|rejected|gambling|desperate|lying|lie|lies)\b/i;

describe('coverage: the days the documents span (Manila days)', () => {
   it('one file covering 12–28 Nov: seen once, two missing runs, 17 days, not enough', () => {
      const c = coverageOf([{ from: '2026-11-12', to: '2026-11-28' }], TODAY);
      // Nothing after the 28th: the month ends there, and only days a list can show are asked for.
      expect(c).toMatchObject({ days: 17, complete: false, all: false, window: { from: '2026-10-30', to: '2026-11-28' } });
      expect(c.seen).toEqual([{ from: '2026-11-12', to: '2026-11-28' }]);
      expect(c.need).toEqual([{ from: '2026-10-30', to: '2026-11-11' }]);
   });
   it('two files with a gap; a third fills it; overlapping files count each day once', () => {
      const two = coverageOf([{ from: '2026-11-12', to: '2026-11-30' }, { from: '2026-11-01', to: '2026-11-05' }], TODAY);
      expect(two.need).toEqual([{ from: '2026-11-06', to: '2026-11-11' }]);
      expect(two.days).toBe(24);
      const three = coverageOf([{ from: '2026-11-12', to: '2026-11-30' }, { from: '2026-11-01', to: '2026-11-05' }, { from: '2026-11-04', to: '2026-11-13' }], TODAY);
      expect(three).toMatchObject({ days: 30, complete: true, all: true, need: [] });
   });
   it('calendar months: last month + this month is fine; last month alone is "old"', () => {
      const oct = { from: '2026-10-01', to: '2026-10-31' };
      expect(isOld(oct, TODAY)).toBe(true);
      expect(coverageOf([oct], TODAY)).toMatchObject({ complete: false, seen: [] });
      expect(coverageOf([oct, { from: '2026-11-01', to: '2026-11-30' }], TODAY)).toMatchObject({ days: 30, all: true });
   });
   it('26 of the last 35 days is enough (the setting), up to the newest day shown', () => {
      const c = coverageOf([{ from: '2026-10-26', to: '2026-11-24' }], TODAY);
      expect(c.days).toBe(29);
      expect(c.complete).toBe(true);
      expect(c.need).toEqual([]);
      // Last covered day 23 Nov, and nothing after it: a month up to that day (until 2026-12-31 the last week was asked for).
      const stale = coverageOf([{ from: '2026-10-27', to: '2026-11-23' }], TODAY);
      expect(stale.days).toBe(28);
      expect(stale.complete).toBe(true);
      // Enough is enough: the two days before it are not asked for.
      expect(coverageLines(stale, 'en').map((l) => l.text)).toEqual(['I can see **27 Oct** to **23 Nov**.']);
      expect(uploadButtons(1, stale).main).toBe('send');
      // The setting (staging, 2027-01-02): a month may miss 4 of its 30 days.
      expect(coverageOf([{ from: '2026-11-05', to: '2026-11-30' }], TODAY).complete).toBe(true);
      expect(coverageOf([{ from: '2026-11-06', to: '2026-11-30' }], TODAY).complete).toBe(false);
      expect(coverageOf([{ from: '2026-11-06', to: '2026-11-30' }], TODAY, { minDays: 25 }).complete).toBe(true);
   });
   it('quiet days (Jed, BPI): a short gap between two pages counts; the month ends on the last page, or she says what to do', () => {
      const today = '2026-12-14';
      const pages = [
         { from: '2026-11-17', to: '2026-11-23' },
         { from: '2026-11-25', to: '2026-11-30' },
         { from: '2026-12-03', to: '2026-12-03' }
      ];
      const c = coverageOf(pages, today);
      // 24 Nov and 1–2 Dec had no transactions: covered. Before the first page: still missing. After the last one: not asked for.
      expect(c.seen).toEqual([{ from: '2026-11-17', to: '2026-12-03' }]);
      expect(c.need).toEqual([{ from: '2026-11-04', to: '2026-11-16' }]);
      expect(c).toMatchObject({ days: 17, complete: false });
      expect(coverageOf(pages, today, { quietGapDays: 0 }).days).toBe(14);
      // A 4-day gap is not a quiet weekend: still asked for.
      expect(coverageOf([{ from: '2026-11-20', to: '2026-11-25' }, { from: '2026-11-30', to: '2026-12-14' }], today).need).toContainEqual({ from: '2026-11-26', to: '2026-11-29' });
      expect(coverageLines(c, 'en').map((l) => l.text)).toEqual([
         'I can see **17 Nov** to **3 Dec**.',
         'I still need **4 Nov** to **16 Nov**.'
      ]);
      // Too long ago to end the month (19 days): the newer days are asked for, as before.
      const long = coverageOf([{ from: '2026-12-07', to: '2026-12-17' }], '2027-01-05');
      expect(coverageLines(long, 'en').map((l) => l.text)).toEqual([
         'I can see **7 Dec** to **17 Dec**.',
         'I still need **18 Dec** to **5 Jan**.',
         'Nothing after **17 Dec**? Then tap **That is all I have**.'
      ]);
      expect(coverageLines(long, 'fil')[2].text).toBe('Wala nang transaction pagkatapos ng **17 Dec**? I-tap ang **Ito lang ang meron ako**.');
      // Enough days already: the last few days are not asked for at all.
      const enough = coverageOf([{ from: '2026-11-10', to: '2026-12-10' }], today);
      expect(enough.complete).toBe(true);
      expect(coverageLines(enough, 'en').map((l) => l.text)).toEqual(['I can see all **30** days. Thank you!']);
      // Nothing seen yet: no "nothing after" line.
      expect(coverageLines(coverageOf([], today), 'en')).toHaveLength(1);
   });
   it('last month’s full statement (a PDF) is enough on its own, any day of this month (SeaBank, 2026-12-23)', () => {
      const nov = { from: '2026-11-01', to: '2026-11-30' };
      const pdf = (range: { from: string; to: string }) => [{ mime: 'application/pdf', range }];
      const read = (today: string) => coverageOf([nov], today, { month: monthShown(pdf(nov), today) });
      for (const today of ['2026-12-01', '2026-12-08', '2026-12-23', '2026-12-31']) expect(read(today)).toMatchObject({ days: 30, complete: true });
      // Early in the month the usual rule already takes it: nothing is said about the month.
      expect(read('2026-12-01').month).toBeUndefined();
      const c = read('2026-12-23');
      expect(c).toMatchObject({ all: false, month: nov });
      expect(coverageLines(c, 'en').map((l) => l.text)).toEqual(['I can see all of **November**. Thank you!']);
      expect(coverageLines(c, 'fil').map((l) => l.text)).toEqual(['Kita ko na ang buong **November**. Salamat!']);
      expect(seenLabel(c, 'en')).toBe('All of November');
      expect(barSegments(c, c.window.from)).toEqual([{ left: 0, width: 100 }]);
      expect(uploadButtons(1, c)).toEqual({ main: 'send', another: true, thatIsAll: false });
      // The month before last, half a month, or screenshots of last month: still asked for the last 30 days.
      expect(monthShown(pdf(nov), '2027-01-02')).toBeNull();
      expect(monthShown(pdf({ from: '2026-11-02', to: '2026-11-30' }), '2026-12-23')).toBeNull();
      expect(monthShown(pdf({ from: '2026-11-01', to: '2026-11-29' }), '2026-12-23')).toBeNull();
      expect(monthShown([{ mime: 'image/png', range: nov }], '2026-12-23')).toBeNull();
      expect(coverageOf([nov], '2026-12-23')).toMatchObject({ days: 12, complete: false });
      // January looks at December; February's 28 days are enough in March.
      expect(lastMonthOf('2027-01-05')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
      const feb = { from: '2027-02-01', to: '2027-02-28' };
      expect(coverageOf([feb], '2027-03-31', { month: monthShown(pdf(feb), '2027-03-31') })).toMatchObject({ days: 28, complete: true, month: feb });
   });
   it('the month ends on the day the database says (app_private.history_quiet_until), and an ask stays good as long', () => {
      // The numbers are the database's own: the newest migration that writes each function.
      const dir = 'supabase/migrations';
      const newest = (fn: string) =>
         readdirSync(dir)
            .sort()
            .map((f) => new RegExp(`function app_private\\.${fn}\\([\\s\\S]*?\\$\\$([\\s\\S]*?)\\$\\$`).exec(readFileSync(`${dir}/${f}`, 'utf8'))?.[1])
            .filter(Boolean)
            .pop() as string;
      const days = Number(/p_shown >= p_sent - (\d+) /.exec(newest('history_quiet_until'))?.[1]);
      expect(Number(/select (\d+)/.exec(newest('history_ask_good_days'))?.[1])).toBe(ASK_GOOD_DAYS);
      expect(quietUntil(addDays('2027-01-05', -days), '2027-01-05')).toBe(addDays('2027-01-05', -days));
      expect(quietUntil(addDays('2027-01-05', -days - 1), '2027-01-05')).toBe('2027-01-05');
      // The end of last month is not enough here: only a PDF of all of it (monthShown).
      expect(quietUntil('2026-12-31', '2027-01-31')).toBe('2027-01-31');
   });
   // The same people as in history_ask_follows_rule.sh. "asks" = the days, then what sending exactly those brings.
   const NOV = ['12-02..12-31 enough', '12-03..01-01 enough', '12-07..01-05 enough', '12-22..01-20 enough'];
   it.each([
      ['A and B, nothing since 23 Dec', '2026-12-02..2026-12-23', ['11-24..12-01 enough', '11-24..12-01 enough', '11-24..12-01 enough', '12-24..01-20 enough'], null],
      // C as screenshots, F as a PDF: only the PDF is enough, and only in December (George, 2026-12-23).
      ['C and F, all of November', '2026-11-01..2026-11-30', NOV, ['enough', ...NOV.slice(1)]],
      ['D, two stretches', '2026-12-05..2026-12-12 2026-12-20..2026-12-31', ['12-02..12-04 12-13..12-19 enough', '12-02..12-04 12-13..12-19 enough', '12-02..12-04 12-13..12-19 enough', '01-01..01-20 enough'], null],
      ['E, nothing since 10 Dec', '2026-11-20..2026-12-10', ['12-11..12-31 enough', '12-11..01-01 enough', '12-11..01-05 enough', '12-22..01-20 enough'], null]
   ])('%s: on 31 December, 1, 5 and 20 January, as screenshots and as a PDF', (_who, shown, photos, pdf) => {
      const files = shown.split(' ').map((r) => ({ from: r.slice(0, 10), to: r.slice(12) }));
      const got = (mime: string) => ['2026-12-31', '2027-01-01', '2027-01-05', '2027-01-20'].map((today) => {
         const month = monthShown(files.map((range) => ({ mime, range })), today);
         const c = coverageOf(files, today, { month });
         if (c.complete) return 'enough';
         const after = coverageOf([...files, ...c.need], today).complete ? 'enough' : 'NOT ENOUGH';
         return `${c.need.map((n) => `${n.from.slice(5)}..${n.to.slice(5)}`).join(' ')} ${after}`;
      });
      expect(got('image/png')).toEqual(photos);
      expect(got('application/pdf')).toEqual(pdf ?? photos);
   });
   it('days we asked for stay good for 3 days, only for files we had then', () => {
      // Rows to 22 December: on 5 January 23 to 30 November is asked for, on the 6th the newer days.
      const had = { from: '2026-12-01', to: '2026-12-22', on: '2027-01-05' };
      const asked = coverageOf([had], '2027-01-05').need;
      expect(asked).toEqual([{ from: '2026-11-23', to: '2026-11-30' }]);
      const sent = (today: string, on: { on?: string } = { on: had.on }) => coverageOf([{ from: had.from, to: had.to, ...on }, ...asked.map((r) => ({ ...r, on: today }))], today).complete;
      expect(['2027-01-05', '2027-01-06', '2027-01-08', '2027-01-09'].map((d) => sent(d))).toEqual([true, true, true, false]);
      expect(sent('2027-01-06', { on: '2027-01-06' })).toBe(false);
      expect(sent('2027-01-06', {})).toBe(false);
   });
   it('the last pages were not sent: the month does not end before them', () => {
      const cut = coverageOf([{ from: '2026-11-01', to: '2026-11-14', prints: TODAY }], TODAY);
      expect(cut).toMatchObject({ complete: false, need: [{ from: '2026-11-15', to: TODAY }] });
   });
   it('the team line says nothing is shown after last month', () => {
      const row = { status: 'complete', income_in_php: 9000, days_covered: 30, date_to: '2026-11-30', submitted_at: '2026-12-23T03:00:00Z' };
      expect(statementTeamLine(row, true)).toContain('last month’s statement, nothing after 2026-11-30');
      expect(statementTeamLine({ ...row, submitted_at: '2026-12-02T03:00:00Z' }, true)).not.toContain('nothing after');
      expect(statementTeamLine({ ...row, date_to: '2026-12-10' }, true)).toContain('a month up to that day, nothing after 2026-12-10');
   });
   it('Manila midnight: 16:30 UTC on 30 Nov is already 1 Dec in Manila', () => {
      expect(manilaToday(new Date('2026-11-30T15:59:00Z'))).toBe('2026-11-30');
      expect(manilaToday(new Date('2026-11-30T16:30:00Z'))).toBe('2026-12-01');
      expect(coverageOf([], manilaToday(new Date('2026-11-30T16:30:00Z'))).window.to).toBe('2026-12-01');
   });
   it('a file range: the printed period first, else its rows; a misread future date is cut to today', () => {
      expect(fileRange({ start: '2026-11-01', end: '2026-11-30' }, ['2026-11-05'], TODAY)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
      expect(fileRange({}, ['2026-11-20', 'x', '2026-11-03'], TODAY)).toEqual({ from: '2026-11-03', to: '2026-11-20' });
      expect(fileRange({ start: null, end: '2027-11-30' }, ['2026-11-25'], TODAY)).toEqual({ from: '2026-11-25', to: TODAY });
      expect(fileRange({}, [], TODAY)).toBeNull();
   });
   it('a misread year in the past: on a photo, stray early dates never make it a whole month', () => {
      const photo = { photo: true };
      // 2026-12-02: a screenshot of 28 Nov to 2 Dec read as 28 Nov 2025 (one row, several rows, or the printed start).
      expect(fileRange({}, ['2025-11-28', '2026-12-01', '2026-12-02'], '2026-12-02', photo)).toEqual({ from: '2026-12-01', to: '2026-12-02' });
      expect(fileRange({}, ['2025-11-28', '2025-11-29', '2026-12-01', '2026-12-02'], '2026-12-02', photo)).toEqual({ from: '2026-12-01', to: '2026-12-02' });
      expect(fileRange({ start: '2025-11-28', end: '2026-12-02' }, ['2026-11-28', '2026-12-02'], '2026-12-02', photo)).toEqual({ from: '2026-11-28', to: '2026-12-02' });
      expect(coverageOf([fileRange({ start: '2025-11-28', end: '2026-12-02' }, ['2026-12-01', '2026-12-02'], '2026-12-02', photo)], '2026-12-02').days).toBe(2);
      // A quiet photo with rows a month apart keeps them; one date alone is kept.
      expect(fileRange({}, ['2026-09-20', '2026-10-25', '2026-11-28'], TODAY, photo)).toEqual({ from: '2026-09-20', to: '2026-11-28' });
      expect(fileRange({}, ['2026-11-20'], TODAY, photo)).toEqual({ from: '2026-11-20', to: '2026-11-20' });
      // A printed period of a year and no rows on a photo: only its last day.
      expect(fileRange({ start: '2025-11-28', end: '2026-11-28' }, [], TODAY, photo)).toEqual({ from: '2026-11-28', to: '2026-11-28' });
   });
   it('a PDF keeps its printed period and all its rows (a quiet account is real)', () => {
      // A three-month statement of a quiet account whose only row is last week: the whole period counts.
      expect(fileRange({ start: '2026-09-01', end: '2026-11-30' }, ['2026-11-25'], TODAY)).toEqual({ from: '2026-09-01', to: '2026-11-30' });
      // A six-month bank statement (first row three weeks in) and a long row gap.
      expect(fileRange({ start: '2026-04-27', end: '2026-10-27' }, ['2026-05-18', '2026-07-01', '2026-10-02'], TODAY)).toEqual({ from: '2026-04-27', to: '2026-10-27' });
      expect(fileRange({}, ['2026-06-01', '2026-11-20'], TODAY)).toEqual({ from: '2026-06-01', to: '2026-11-20' });
   });
   it('3+ runs: the sentence names the two longest, in date order', () => {
      const runs = [
         { from: '2026-11-01', to: '2026-11-02' },
         { from: '2026-11-05', to: '2026-11-15' },
         { from: '2026-11-20', to: '2026-11-21' },
         { from: '2026-11-24', to: '2026-11-30' }
      ];
      expect(twoLongest(runs)).toEqual([runs[1], runs[3]]);
   });
   it('fresh means fewer than history_refresh_days days old', () => {
      const now = Date.parse('2026-11-30T03:00:00Z');
      expect(isFresh('2026-11-01T03:00:00Z', now, 30)).toBe(true);
      expect(isFresh('2026-10-31T03:00:00Z', now, 30)).toBe(false);
      expect(isFresh(null, now)).toBe(false);
   });
});

describe('the date sentences (EN + Taglish)', () => {
   const c = (seen: Array<[string, string]>, need: Array<[string, string]>, extra: Partial<{ all: boolean; complete: boolean; days: number }> = {}) => ({
      days: 0,
      complete: false,
      all: false,
      seen: seen.map(([from, to]) => ({ from, to })),
      need: need.map(([from, to]) => ({ from, to })),
      ...extra
   });
   it('"I can see 12 Nov to 28 Nov." then "I still need 1 Nov to 11 Nov."', () => {
      const one = c([['2026-11-12', '2026-11-30']], [['2026-11-01', '2026-11-11']]);
      expect(coverageLines(one, 'en').map((l) => l.text)).toEqual(['I can see **12 Nov** to **30 Nov**.', 'I still need **1 Nov** to **11 Nov**.']);
      expect(coverageLines(one, 'fil').map((l) => l.text)).toEqual(['Kita ko ang **12 Nov** hanggang **30 Nov**.', 'Kailangan ko pa ang **1 Nov** hanggang **11 Nov**.']);
   });
   it('one missing day, two missing runs, two seen runs, all 30, last month only', () => {
      expect(coverageLines(c([['2026-11-02', '2026-11-30']], [['2026-11-01', '2026-11-01']]), 'en')[1].text).toBe('I still need **1 Nov**.');
      const gap = c(
         [
            ['2026-11-01', '2026-11-05'],
            ['2026-11-12', '2026-11-28']
         ],
         [
            ['2026-11-06', '2026-11-11'],
            ['2026-11-29', '2026-11-30']
         ]
      );
      expect(coverageLines(gap, 'en').map((l) => l.text)).toEqual(['I can see **1 Nov** to **5 Nov** and **12 Nov** to **28 Nov**.', 'I still need **6 Nov** to **11 Nov** and **29 Nov** to **30 Nov**.', 'Nothing after **28 Nov**? Then tap **That is all I have**.']);
      expect(coverageLines(c([], [], { all: true, days: 30 }), 'en')[0].text).toBe('I can see all **30** days. Thank you!');
      expect(coverageLines(c([], [['2026-11-01', '2026-11-30']]), 'en', { old: true })[0].text).toBe('This one is from before. I still need **1 Nov** to **30 Nov**.');
   });
   it('the label under the pages and the bar segments (a gap stays visible)', () => {
      const gap = c(
         [
            ['2026-11-01', '2026-11-05'],
            ['2026-11-12', '2026-11-28']
         ],
         []
      );
      expect(seenLabel(gap, 'en')).toBe('Seen: 1 Nov–5 Nov, 12 Nov–28 Nov');
      expect(seenLabel(null, 'en')).toBe('No pages yet');
      // A one-day gap or run reads as that day, never "29 Nov to 29 Nov" (EN + FIL, every sentence).
      const oneDay = c([['2026-11-01', '2026-11-01'], ['2026-11-12', '2026-11-28']], [['2026-10-31', '2026-11-11'], ['2026-11-29', '2026-11-29']]);
      expect(coverageLines(oneDay, 'en').map((l) => l.text)).toEqual(['I can see **1 Nov** and **12 Nov** to **28 Nov**.', 'I still need **31 Oct** to **11 Nov** and **29 Nov**.']);
      expect(coverageLines(oneDay, 'fil').map((l) => l.text)).toEqual(['Kita ko ang **1 Nov** at **12 Nov**–**28 Nov**.', 'Kailangan ko pa ang **31 Oct**–**11 Nov** at **29 Nov**.']);
      expect(seenLabel(oneDay, 'en')).toBe('Seen: 1 Nov, 12 Nov–28 Nov');
      expect(seenLabel(oneDay, 'fil')).toBe('Kita: 1 Nov, 12 Nov–28 Nov');
      expect(seenLabel(c([['2026-11-05', '2026-11-05']], []), 'en')).toBe('Seen: 5 Nov');
      expect(seenLabel(c([['2026-11-05', '2026-11-05']], []), 'fil')).toBe('Kita: 5 Nov');
      expect(coverageLines(c([['2026-11-05', '2026-11-05']], []), 'fil')[0].text).toBe('Kita ko ang **5 Nov**.');
      expect(coverageLines(c([], [['2026-11-30', '2026-11-30']]), 'en', { old: true })[0].text).toBe('This one is from before. I still need **30 Nov**.');
      const segs = barSegments(gap, '2026-11-01');
      expect(segs).toHaveLength(2);
      expect(segs[0]).toEqual({ left: 0, width: (5 / 30) * 100 });
      expect(segs[1].left).toBeCloseTo((11 / 30) * 100);
   });
   it('"Your last one is from 14 October" is the Manila day', () => {
      expect(dayWord('2026-11-12')).toBe('12 Nov');
      expect(longDayWord('2026-10-14T03:00:00Z')).toBe('14 October');
      expect(longDayWord('2026-10-14T17:00:00Z')).toBe('15 October');
      expect(longDayWord(null)).toBe('');
   });
});

describe('locked statement PDFs: the short list from the account\'s own data', () => {
   it('GCash: lowercase surname (ñ → n, spaces and hyphens out, each part of a compound one) + last 4 of each number', () => {
      expect(squash('Peñaflor')).toBe('penaflor');
      expect(surnameForms('Juan Dela Cruz')).toEqual(['delacruz', 'cruz']);
      expect(surnameForms('DELA CRUZ, JUAN')).toEqual(['delacruz', 'cruz']);
      expect(surnameForms('Ana Santos-Reyes Jr.')).toEqual(['santosreyes', 'santos', 'reyes']);
      expect(surnameForms('Maria de los Santos')).toEqual(['delossantos', 'santos']);
      expect(surnameForms('Mark Peñaflor')).toEqual(['penaflor']);
      expect(surnameForms('Madonna')).toEqual([]);
      expect(lastFours(['+63 917 123 4567', '09171234567', '0918-765-4321', '12'])).toEqual(['4567', '4321']);
      expect(candidatePasswords('gcash_surname_last4', { names: ['Juan Dela Cruz'], phones: ['+639171234567', '09987654321'] })).toEqual(['delacruz4567', 'delacruz4321', 'cruz4567', 'cruz4321']);
   });
   it('at most 10, no duplicates, nothing for providers without a published rule, never logged', () => {
      const spy = vi.spyOn(console, 'log');
      const warn = vi.spyOn(console, 'warn');
      const many = candidatePasswords('gcash_surname_last4', { names: ['Ana Santos-Reyes', 'Ana Santos Reyes'], phones: ['09170000001', '09170000002', '09170000003', '09170000004'] });
      expect(many.length).toBeLessThanOrEqual(MAX_CANDIDATES);
      expect(new Set(many).size).toBe(many.length);
      expect(candidatePasswords(null, { names: ['Juan Dela Cruz'], phones: ['09171234567'] })).toEqual([]);
      expect(spy).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
      spy.mockRestore();
      warn.mockRestore();
   });
   it('a typed password: only the fact that it starts with their surname is kept', () => {
      expect(typedMatchesSurname('delacruz9999', ['Juan Dela Cruz'])).toBe(true);
      expect(typedMatchesSurname('reyes4567', ['Juan Dela Cruz'])).toBe(false);
   });
});

describe('blank screenshots (the app blocks them)', () => {
   const fill = (n: number, f: (i: number) => [number, number, number]) => {
      const a = new Uint8ClampedArray(n * 4);
      for (let i = 0; i < n; i++) {
         const [r, g, b] = f(i);
         a.set([r, g, b, 255], i * 4);
      }
      return a;
   };
   it('all black, almost black with noise: blank; a plain white picture is never refused', () => {
      expect(isBlankPixels(fill(2304, () => [0, 0, 0]))).toBe(true);
      expect(isBlankPixels(fill(2304, (i) => [i % 7, i % 5, i % 3]))).toBe(true);
      expect(isBlankPixels(fill(2304, () => [250, 250, 250]))).toBe(false);
   });
   it('a history screen (white with dark text rows), a dark-mode screen with text: not blank', () => {
      expect(isBlankPixels(fill(2304, (i) => (Math.floor(i / 48) % 6 === 0 ? [30, 30, 30] : [255, 255, 255])))).toBe(false);
      expect(isBlankPixels(fill(2304, (i) => (Math.floor(i / 48) % 5 === 0 ? [220, 220, 220] : [8, 8, 8])))).toBe(false);
      expect(isBlankPixels([])).toBe(false);
   });
});

describe('the gate and the cards\' rules', () => {
   const st = (o: Record<string, unknown>) => parseStatementState({ required: true, stale: true, last_at: null, reason: 'never', source_hint: null, min_days: 28, refresh_days: 30, open_id: null, test: false, ...o });
   it('fails open: anything unclear is "not required"', () => {
      expect(parseStatementState(null)).toBeNull();
      expect(parseStatementState({ required: 'yes' })).toBeNull();
      expect(gateOf(null, 'loan_request')).toBe('none');
      expect(gateOf(undefined, 'registration')).toBe('none');
   });
   it('required + never / older → the step; fresh or partial-and-fresh → nothing; off → nothing', () => {
      expect(gateOf(st({}), 'registration')).toBe('ask');
      expect(gateOf(st({ reason: 'older_than', last_at: '2026-10-14T03:00:00Z' }), 'loan_request')).toBe('loan');
      expect(gateOf(st({ stale: false, reason: null }), 'loan_request')).toBe('none');
      expect(gateOf(st({ stale: false, reason: 'partial' }), 'loan_request')).toBe('none');
      expect(gateOf(st({ required: false, stale: false }), 'loan_request')).toBe('none');
   });
   it('after a read: each problem has its card; nothing wrong → the coverage sentence', () => {
      expect(viewAfterRead({ problem: null })).toBe('upload');
      expect(viewAfterRead({ problem: 'old' })).toBe('upload');
      expect(viewAfterRead({ problem: 'locked' })).toBe('lock');
      expect(viewAfterRead({ problem: 'wrong_doc' })).toBe('wrong');
      expect(viewAfterRead({ problem: 'unreadable' })).toBe('blur');
      expect(viewAfterRead({ problem: 'other_name' })).toBe('name');
      // null = the read failed (error / timeout): could not check, never "send a clearer one".
      expect(viewAfterRead(null)).toBe('nocheck');
      expect([1, 2, 3].map(viewAfterWrongPassword)).toEqual(['lock', 'lock', 'lock3']);
   });
   it('could not check: Try again until two retries failed, then Continue (Try again stays as a quiet link)', () => {
      expect(MAX_READ_RETRIES).toBe(2);
      expect(noCheckButtons(0)).toEqual({ main: 'retry', retryLink: false });
      expect(noCheckButtons(1)).toEqual({ main: 'retry', retryLink: false });
      expect(noCheckButtons(2)).toEqual({ main: 'continue', retryLink: true });
      expect(noCheckButtons(5)).toEqual({ main: 'continue', retryLink: true });
   });
   it('team line: gave files but our read kept failing → "could not check", not "no statement"', () => {
      expect(statementTeamLine({ status: 'no_statement', alternative: 'none', problems: ['read_failed'] }, true)).toBe(STATEMENT_COULD_NOT_CHECK);
      expect(statementTeamLine({ status: 'no_statement', alternative: 'none', problems: ['blank'] }, true)).toBe('🧾 no statement — none');
      expect(statementTeamLine({ status: 'no_statement', alternative: 'none' }, true)).toBe('🧾 no statement — none');
   });
   it('buttons: Add → Add more + "That is all I have" → Send (+ add another while days are missing)', () => {
      expect(uploadButtons(0, null)).toEqual({ main: 'add', another: false, thatIsAll: false });
      expect(uploadButtons(2, { complete: false, all: false })).toEqual({ main: 'more', another: false, thatIsAll: true });
      expect(uploadButtons(3, { complete: true, all: false })).toEqual({ main: 'send', another: true, thatIsAll: false });
      expect(uploadButtons(3, { complete: true, all: true })).toEqual({ main: 'send', another: false, thatIsAll: false });
      expect(canSubmit({ complete: false }, false, 2)).toBe(false);
      expect(canSubmit({ complete: false }, true, 2)).toBe(true);
      expect(canSubmit({ complete: true }, false, 0)).toBe(false);
   });
   it('end states: complete / partial / a person (no statement, other proof)', () => {
      expect(['complete', 'partial', 'alternative', 'no_statement', 'open'].map(doneKind)).toEqual(['all', 'part', 'person', 'person', 'person']);
      expect(['complete', 'partial', 'alternative', 'no_statement', 'open'].map(isFinished)).toEqual([true, true, true, true, false]);
   });
});

// Fix round 2026-11-30 (review s13): when the database cannot answer and the switch is on, the card says so.
const fakeSvc = (opts: { link?: { data?: unknown; error?: { message: string } | null } | 'throw'; settings?: Array<{ key: string; value: string }> | 'error'; stmtError?: boolean }) => ({
   rpc: async () => {
      if (opts.link === 'throw') throw new Error('network down');
      return { data: opts.link?.data ?? null, error: opts.link?.error ?? null };
   },
   from: (table: string) => {
      const q = {
         select: () => q,
         eq: () => q,
         neq: () => q,
         in: () => q,
         order: () => q,
         limit: () => q,
         maybeSingle: async () =>
            table === 'telegram_bot_settings'
               ? { data: Array.isArray(opts.settings) ? (opts.settings.find((r) => r.key === 'statement_required') ?? null) : null, error: null }
               : { data: null, error: opts.stmtError ? { message: 'boom' } : null },
         then: (resolve: (v: unknown) => unknown) =>
            resolve(opts.settings === 'error' ? { data: null, error: { message: 'boom' } } : { data: opts.settings ?? [], error: null })
      };
      return q;
   }
});

describe('a quiet account: still useful, and we ask once for the one they use most', () => {
   it('little money in, or only a few rows, is quiet', () => {
      expect(isQuiet({ money_in: 0, rows: 40 })).toBe(true);
      expect(isQuiet({ money_in: QUIET_IN_PHP - 1, rows: 40 })).toBe(true);
      expect(isQuiet({ money_in: 60000, rows: QUIET_ROWS - 1 })).toBe(true);
      expect(isQuiet({ money_in: QUIET_IN_PHP, rows: QUIET_ROWS })).toBe(false);
   });
   it('unknown (an older reader, a long PDF) never asks', () => {
      expect(isQuiet(undefined)).toBe(false);
      expect(isQuiet(null)).toBe(false);
      expect(isQuiet({ money_in: Number.NaN, rows: 3 })).toBe(false);
   });
   it('asked once per statement, never again after the second account or "the only one I use"', () => {
      // Another currency (Wise, PayPal): where pay lands, not where it is spent. Asked however much comes in, once.
      expect(isQuiet({ money_in: 60000, rows: 40, foreign: true })).toBe(true);
      expect(isQuiet({ money_in: 60000, rows: 40, foreign: false })).toBe(false);
      expect(askSecondAccount({ money_in: 60000, rows: 40, foreign: true }, true)).toBe(false);
      expect(askSecondAccount({ money_in: 120, rows: 3 }, false)).toBe(true);
      expect(askSecondAccount({ money_in: 120, rows: 3 }, true)).toBe(false);
      expect(askSecondAccount({ money_in: 45000, rows: 60 }, false)).toBe(false);
   });
   it('the words say it still helps, in both languages', () => {
      for (const k of ['a_n4', 'q_thanks', 'q_thanks_app', 'q_ask', 'q_add', 'q_only', 'q_which', 'q_fx', 'q_fx_ask', 'q_fx_n1', 'q_fx_n2', 'q_fx_which'] as const) {
         expect(STATEMENT_STRINGS[k].en.length).toBeGreaterThan(0);
         expect(STATEMENT_STRINGS[k].fil.length).toBeGreaterThan(0);
      }
      expect(STATEMENT_STRINGS.q_thanks.en).toContain('still helps us');
   });
});

describe('the team card when the statement cannot be read', () => {
   const on = [{ key: 'statement_required', value: 'on' }];
   it('an error from statement_link_loan with the switch on: "🧾 could not check" (never a missing line), and the auto-approve input says no fresh history', async () => {
      const r = await statementForRequest(fakeSvc({ link: { error: { message: 'timeout' } }, settings: on }), 'u1', 'l1');
      expect(r.line).toBe(STATEMENT_COULD_NOT_CHECK);
      expect(r.line).toBe('🧾 could not check');
      expect(statementReasons(r.elig)).toEqual(['no fresh 30-day history']);
   });
   it('a thrown call or an answer of the wrong shape: the same', async () => {
      expect((await statementForRequest(fakeSvc({ link: 'throw', settings: on }), 'u1', 'l1')).line).toBe('🧾 could not check');
      expect((await statementForRequest(fakeSvc({ link: { data: { nope: 1 } }, settings: on }), 'u1', 'l1')).line).toBe('🧾 could not check');
   });
   it('switch off (or test without them): no line, exactly as before; a switch that cannot be read counts as on', async () => {
      expect((await statementForRequest(fakeSvc({ link: { error: { message: 'x' } }, settings: [{ key: 'statement_required', value: 'off' }] }), 'u1', 'l1')).line).toBeNull();
      expect(
         (await statementForRequest(fakeSvc({ link: { error: { message: 'x' } }, settings: [{ key: 'statement_required', value: 'test' }, { key: 'statement_test_users', value: '["u2"]' }] }), 'u1', 'l1')).line
      ).toBeNull();
      expect(
         (await statementForRequest(fakeSvc({ link: { error: { message: 'x' } }, settings: [{ key: 'statement_required', value: 'test' }, { key: 'statement_test_users', value: '["u1"]' }] }), 'u1', 'l1')).line
      ).toBe('🧾 could not check');
      expect((await statementForRequest(fakeSvc({ link: { error: { message: 'x' } }, settings: 'error' }), 'u1', 'l1')).line).toBe('🧾 could not check');
   });
   it('a normal answer is unchanged: not required = no line; no fresh statement = the old-app line; a no_statement mark = "marked for a person"', async () => {
      expect((await statementForRequest(fakeSvc({ link: { data: { required: false, fresh: false, statement: null } }, settings: on }), 'u1', 'l1')).line).toBeNull();
      expect((await statementForRequest(fakeSvc({ link: { data: { required: true, fresh: false, statement: null } }, settings: on }), 'u1', 'l1')).line).toBe('🧾 no fresh statement (old app)');
      expect(
         (await statementForRequest(fakeSvc({ link: { data: { required: true, fresh: true, statement: { status: 'no_statement', alternative: 'none' } } }, settings: on }), 'u1', 'l1')).line
      ).toBe('🧾 no statement — none');
   });
   it('the pre-screening card: a read error with the switch on says "could not check"', async () => {
      expect(await statementForPreScreening(fakeSvc({ settings: on, stmtError: true }), 'p1')).toBe('🧾 could not check');
      expect(await statementForPreScreening(fakeSvc({ settings: on }), 'p1')).toBeNull();
   });
});

describe('the team line and the auto-approve input', () => {
   it('two histories that contradict each other: red on its own line, the money in is not said, and no automatic yes', () => {
      const clash = 'Two SunnyBank histories for the same days can’t both be true for one account.';
      const row = { status: 'complete', income_in_php: 0, days_covered: 30, bet_total_php: 0, lender_out_php: 0, files: [{ path: 'a', clash }, { path: 'b' }] };
      expect(statementTeamLine(row, true)).toBe(`🔴 ${clash}\n🧾 30 days: money in not counted · 30/30 days · betting ₱0 · other lenders ₱0`);
      expect(statementReasons(statementEligOf(row, true))).toEqual(['two histories of one bank that can’t both be true']);
      expect(statementReasons(statementEligOf({ ...row, files: [{ path: 'b' }] }, true))).toEqual([]);
   });
   it('an AI stamp on one page: said, and no automatic yes', () => {
      const row = { status: 'complete', income_in_php: 9000, days_covered: 30, bet_total_php: 0, lender_out_php: 0, files: [{ path: 'a' }, { path: 'b', problem: 'unreadable', ai_stamp: true }] };
      expect(statementTeamLine(row, true).split('\n')).toEqual([
         '🔴 AI stamp on a file, maybe a photo enhancer: ask for the original photo',
         '🧾 30 days: ₱9,000 in · 30/30 days · betting ₱0 · other lenders ₱0'
      ]);
      expect(statementReasons(statementEligOf(row, true))).toEqual(['an AI stamp on a file of their history']);
   });
   it('the line in each case, with the lock and name suffixes', () => {
      expect(statementTeamLine({ status: 'complete', income_in_php: 11800, days_covered: 29, bet_total_php: 0, lender_out_php: 1200 }, true)).toBe(
         '🧾 30 days: ₱11,800 in · 29/30 days · betting ₱0 · other lenders ₱1,200'
      );
      expect(statementTeamLine({ status: 'partial', income_in_php: 6200, days_covered: 17, bet_total_php: 3200, bet_days: 9, lender_out_php: 0, unlock: 'standard' }, true)).toBe(
         '🧾 partial: ₱6,200 in · 17/30 days · betting ₱3,200 on 9 days · other lenders ₱0 · 🔒 opened with the standard password'
      );
      expect(statementTeamLine({ status: 'alternative', alternative: 'passbook' }, true)).toBe('🧾 no statement — passbook photo');
      expect(statementTeamLine({ status: 'no_statement', alternative: 'none' }, true)).toBe('🧾 no statement — none');
      expect(statementTeamLine(null, false)).toBe('🧾 no fresh statement (old app)');
      expect(statementTeamLine({ status: 'complete', days_covered: 30, unlock: 'typed', unlock_surname_match: false, holder_match: false, route: 'photo' }, true)).toBe(
         '🧾 30 days: ₱0 in · 30/30 days · betting ₱0 · other lenders ₱0 · 🔒 password typed by borrower (not their surname) · ⚠️ other name on it · photo of a screen'
      );
      expect(statementTeamLine({ status: 'complete', unlock: 'failed' }, true)).toContain('🔒 could not open');
   });
   it('reasons: no fresh one / partial / betting / other lenders; switch off adds nothing', () => {
      expect(statementReasons(null)).toEqual([]);
      expect(statementReasons(statementEligOf(null, false))).toEqual(['no fresh 30-day history']);
      expect(statementReasons(statementEligOf({ status: 'partial' }, true))).toEqual(['only a partial 30-day history']);
      expect(statementReasons(statementEligOf({ status: 'complete', bet_total_php: 500, lender_out_php: 0 }, true))).toEqual(['betting in their history']);
      expect(statementReasons(statementEligOf({ status: 'complete', bet_hold: true, bet_total_php: 4000, lender_out_php: 900 }, true))).toEqual(['betting over the line in their history', 'repays other lenders']);
      expect(statementReasons(statementEligOf({ status: 'complete', bet_total_php: 0, lender_out_php: 0 }, true))).toEqual([]);
   });
   it('photos: never "betting ₱0" when one was not checked for gambling, and it is a reason not to auto-approve', () => {
      const row = (gambling: { ok: boolean; ai?: string[] } | undefined, over = {}) => ({
         status: 'complete',
         days_covered: 30,
         bet_total_php: 0,
         lender_out_php: 0,
         files: [{ path: 'u/a.jpg', mime: 'image/jpeg', gambling }],
         ...over
      });
      expect(statementTeamLine(row({ ok: true }), true)).toContain('betting ₱0');
      expect(statementReasons(statementEligOf(row({ ok: true }), true))).toEqual([]);
      for (const mark of [{ ok: false }, undefined]) {
         expect(statementTeamLine(row(mark), true)).toContain('the photo couldn’t be checked for gambling');
         expect(statementTeamLine(row(mark), true)).not.toContain('betting ₱0');
         expect(statementReasons(statementEligOf(row(mark), true))).toEqual(['photos not checked for gambling']);
      }
      expect(statementTeamLine(row({ ok: true }, { bet_names: ['ArionPlay'] }), true)).toContain('betting found: ArionPlay (amount not read)');
      expect(statementReasons(statementEligOf(row({ ok: true }, { bet_names: ['ArionPlay'] }), true))).toEqual(['betting in their history']);
      expect(statementReasons(statementEligOf(row({ ok: true, ai: ['New Site'] }), true))).toEqual(['maybe betting in their history']);
      // They gave other proof in the end, but the photos they sent still say what is on them. Read and clean = nothing extra.
      const other = { status: 'alternative', alternative: null };
      expect(statementTeamLine(row({ ok: true, ai: ['New Site'] }, other), true)).toContain('may be betting, please look: New Site');
      expect(statementTeamLine(row({ ok: false }, other), true)).toContain('the photo couldn’t be checked for gambling');
      expect(statementTeamLine(row({ ok: true }, other), true)).toBe('🧾 no statement — none');
   });
   it('repeatAutoEligible: without the statement input the verdict is exactly as before; with one it adds its reason', () => {
      const now = Date.parse('2026-11-30T03:00:00Z');
      const base: EligInput = {
         now,
         request: { id: 'r', loan_amount: 20, created_at: '2026-11-30T02:00:00Z' },
         loans: [
            { id: 'a', loan_amount: 20, loan_status: 'Lent', repayment_status: 'Paid', funded_at: '2026-10-20T00:00:00Z', due_date: '2026-11-20T00:00:00Z', repaid_at: '2026-11-15T00:00:00Z' }
         ],
         cap: { capped: false, soft: false, over: false, cap: null },
         linkedBad: 0,
         lastRead: null,
         timingFlagsAt: [],
         context: {}
      };
      const before = repeatAutoEligible(base);
      expect(repeatAutoEligible({ ...base, statement: null })).toEqual(before);
      expect(repeatAutoEligible({ ...base, statement: undefined })).toEqual(before);
      const without = repeatAutoEligible({ ...base, statement: statementEligOf(null, false) });
      expect(without.eligible).toBe(false);
      expect(without.reasons).toContain('no fresh 30-day history');
   });
});

describe('the how-to table (data, not code)', () => {
   it('every provider: ≤ 5 steps a route, ≤ 10 words a step, both languages, no placeholder, no video link but https', () => {
      for (const id of PROVIDER_IDS) {
         const p = HOWTO[id];
         expect(p.routes.length).toBeGreaterThan(0);
         const video = p.video as { url: string } | null;
         expect(video === null || /^https:\/\//.test(video.url)).toBe(true);
         for (const r of p.routes) {
            expect(r.steps.length).toBeGreaterThan(0);
            expect(r.steps.length).toBeLessThanOrEqual(5);
            for (const s of r.steps) {
               for (const t of [s.en, s.fil]) {
                  expect(t.trim().length, `${id} ${r.id}`).toBeGreaterThan(0);
                  expect(t.split(/\s+/).length, `${id} ${r.id}: ${t}`).toBeLessThanOrEqual(10);
                  expect(t).not.toMatch(/PLACEHOLDER/);
                  expect(t).not.toMatch(BANNED);
               }
            }
            for (const n of [r.note, r.password_note]) if (n) for (const t of [n.en, n.fil]) expect(t).not.toMatch(BANNED);
         }
         // The file route comes first where there is one (the screenshot route is the fallback tab).
         const file = fileRouteOf(id);
         if (file) expect(p.routes[0]).toBe(file);
      }
   });
   it('only the GCash emailed PDF is checked on a phone; the rest of the verified list comes from official pages; the GCash rule drives the unlock', () => {
      const routes = PROVIDER_IDS.flatMap((id) =>
         HOWTO[id].routes.map((r) => ({ key: `${id}:${r.id}`, r: r as HowToRoute, sources: HOWTO[id].sources }))
      );
      expect(routes.filter((x) => x.r.confidence === 'phone').map((x) => x.key)).toEqual(['gcash:pdf']);
      expect(routes.filter((x) => x.r.verified).map((x) => x.key)).toEqual([
         'gcash:pdf',
         'gcash:shots',
         'bpi:pdf',
         'bdo:shots',
         'unionbank:pdf',
         'unionbank:shots',
         'gotyme:pdf',
         'gotyme:shots',
         'cimb:pdf',
         'shopeepay:pdf',
         'shopeepay:shots',
         'tonik:shots',
         'coins:shots',
         'metrobank:pdf',
         'securitybank:shots',
         'seabank:pdf',
         'seabank:shots',
         'palawanpay:shots'
      ]);
      for (const x of routes) {
         if (x.r.verified) expect(['phone', 'official', 'two_sources'], x.key).toContain(x.r.confidence);
         else expect(['weak', 'not_found'], x.key).toContain(x.r.confidence);
         if (x.r.verified && x.r.confidence !== 'phone') expect(x.sources.length, x.key).toBeGreaterThan(0);
      }
      expect(HOWTO.gcash.routes[0].password_rule).toBe('gcash_surname_last4');
      // The only video is GoTyme's own channel (no creator videos).
      expect(PROVIDER_IDS.filter((id) => HOWTO[id].video !== null)).toEqual(['gotyme']);
      for (const id of PROVIDER_IDS) for (const s of HOWTO[id].sources) expect(s.url).toMatch(/^https:\/\//);
   });
   it('file first (2026-12-21): the steps lead with the file for every app that makes one; screenshots only after "My app can\'t make a file"', () => {
      const fileLead = PROVIDER_IDS.filter((id) => howToShow(HOWTO[id].routes, false).fileLead);
      // Maya is NOT here: howto.ts has no on-demand Maya file (only last month's statement, emailed on the 1st).
      expect(fileLead).toEqual(['gcash', 'bpi', 'unionbank', 'gotyme', 'cimb', 'shopeepay', 'metrobank', 'seabank', 'chinabank']);
      for (const id of PROVIDER_IDS) {
         const routes = HOWTO[id].routes as HowToRoute[];
         const first = howToShow(routes, false);
         const later = howToShow(routes, true);
         if (first.fileLead) {
            // The file's steps, gold "Add the file"; one tap away from the screenshot steps, and one tap back.
            expect(first.route, id).toBe(fileRouteOf(id));
            expect(first.shots, id).toBe(false);
            expect(first.switchTo, id).toBe('shots');
            expect(later.route.output, id).toBe('screenshots');
            expect(later.shots, id).toBe(true);
            expect(later.switchTo, id).toBe('file');
         } else {
            // No file in this app: the screenshot steps are the normal way, nothing to swap to.
            for (const x of [first, later]) {
               expect(x.route.output, id).toBe('screenshots');
               expect(x.shots, id).toBe(true);
               expect(x.switchTo, id).toBeNull();
            }
         }
      }
      // Not by the order in the table: a file listed second still leads.
      const [file, shots] = HOWTO.gcash.routes as HowToRoute[];
      expect(howToShow([shots, file], false).route).toBe(file);
      expect(howToShow([shots, file], true).route).toBe(shots);
   });
   it('the route mark follows what was picked, not the button: images from "Add the file" are screenshots', () => {
      expect(routeMarkOf('file', ['image/png', 'image/jpeg'])).toBe('screenshots');
      expect(routeMarkOf('file', ['image/png', 'application/pdf'])).toBe('file');
      expect(routeMarkOf('screenshots', ['application/pdf'])).toBe('file');
      expect(routeMarkOf('screenshots', ['image/png'])).toBe('screenshots');
      expect(routeMarkOf('photo', ['image/png'])).toBe('photo');
      expect(routeMarkOf('website', ['application/pdf'])).toBe('website');
      expect(routeMarkOf(null, ['application/pdf'])).toBeNull();
   });
   it('lists: GCash, Maya, BPI, BDO, UnionBank, Landbank, Other first; the rest behind Other', () => {
      expect(FIRST_LIST).toEqual(['gcash', 'maya', 'bpi', 'bdo', 'unionbank', 'landbank', 'other']);
      expect(MORE_LIST).toContain('gotyme');
      expect(MORE_LIST).not.toContain('gcash');
   });
});

describe('every string, in both languages', () => {
   it('289 keys (1 while the photos open + 214 + 32 for proof required + 10 for a quiet account + 3 for the list / receipt picture + 5 for the file first + 6 for the cut-off card + 1 for originals only + 2 for last month’s statement + 1 for the wait + 5 for a locked GCash file + 1 for the missing history by name + 5 for an account in another currency + 3 net for who uses the account), English and Taglish both filled, the same {blanks}, no banned word', () => {
      const keys = Object.keys(STATEMENT_STRINGS) as Array<keyof typeof STATEMENT_STRINGS>;
      expect(keys).toHaveLength(289);
      for (const k of keys) {
         const { en, fil } = STATEMENT_STRINGS[k];
         expect(en.trim(), k).not.toBe('');
         expect(fil.trim(), k).not.toBe('');
         const blanks = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
         expect(blanks(fil), k).toEqual(blanks(en));
         expect(en, k).not.toMatch(BANNED);
         expect(fil, k).not.toMatch(BANNED);
      }
   });
   it('the file-password card never asks for a login: "Never your MPIN or login."', () => {
      expect(STATEMENT_STRINGS.p_lock_cap.en).toBe('I only use it to open this file. Never your MPIN or login.');
      expect(STATEMENT_STRINGS.p_lock_ph.en).toBe('File password');
   });
});
