// The fix cards: the words of every variant (@/lib/paperFaults), what they fall back to without `saw`, the card in the papers
// step and on /documents, and the GCash guide it opens (@/lib/papersHowTo). Made-up papers. "Today" is 30 Dec 2026.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readdirSync, statSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DocumentsPreview } from '@/app/documents/page';
import { MONTH_PICTURES } from '@/lib/monthPicture';
import { documentFault, FAULT_COPY, FAULT_PICTURES, type FaultPaper, faultPicture, paperApp, paperFault } from '@/lib/paperFaults';
import { howToId } from '@/lib/papersHowTo';
import { type PaperCode, paperFixLine, PAPERS_COPY, parseMyPapers, SAW_APPS, type SawApp } from '@/lib/papersStep';
import { HOWTO } from '@/lib/statement/howto';
import { FAULT_STATES } from '@/views/dashboard-v2/papersFaultStates';
import PapersStepPreview from '@/views/dashboard-v2/PapersStepPreview';
import { BEFORE_STATES } from '@/views/dashboard-v2/payslipsBeforeStates';

const NOW = new Date('2026-12-30T04:00:00Z');
const STATES = Object.entries(FAULT_STATES);
const CODES: PaperCode[] = [
   'short_history',
   'old_history',
   'half_month',
   'wrong_paper',
   'cut_off',
   'unreadable',
   'locked_pdf',
   'no_money',
   'garbled_print',
   'short_earnings'
];
const of = (key: string, lang: 'en' | 'fil' = 'en') => {
   const f = paperFault(FAULT_STATES[key].paper, lang, NOW);
   return f && `${f.title} | ${f.send} | ${f.action}`;
};
const row = (extra: Partial<FaultPaper> = {}): FaultPaper => ({
   id: 'papers_history',
   code: 'short_history',
   days: null,
   hint: '',
   ...extra
});
const text = (extra: Partial<FaultPaper>, lang: 'en' | 'fil' = 'en') => {
   const f = paperFault(row(extra), lang, NOW);
   return f && `${f.title} | ${f.send} | ${f.action}`;
};

describe('every variant', () => {
   it.each([
      ['short_history-dates', 'Your history shows 3 Dec to 14 Dec | Send 15 Dec to today too. Same GCash. | add'],
      [
         'short_history-dates-in-one-go',
         'Your history shows 3 Dec to 14 Dec | Send the last 30 days in one go, or all of last month. | again'
      ],
      ['short_history-gap', 'Your history is missing some days | Send 11 Dec to 19 Dec too. Same GCash. | add'],
      ['short_history-so_far', 'Your history shows 34 days so far | Send it from 30 Oct to today. | again'],
      [
         'short_history-one_screen',
         'This is one screen of your history | Scroll down and screenshot every screen, or send the PDF. | again'
      ],
      ['short_history-no_dates', 'Your history misses the dates we need | Send it from 30 Oct to today. | again'],
      ['short_history-plain', 'Your history shows 12 days | Send the last 30 days, or all of last month. | again'],
      ['old_history-ends', 'Your history ends on 12 Oct | Send the last 30 days, up to today. | again'],
      ['old_history-quiet', 'Your history shows nothing after 12 Oct | Send the history of the account you use now. | again'],
      ['old_history-payslip', 'This payslip is from September | Send your latest payslips. | again'],
      ['old_history-earnings', 'These earnings are from September | Send this month’s earnings. | again'],
      ['old_history-lands', 'Your pay history stops on 28 Nov | Send it from 30 Nov to today, so your pay shows. | again'],
      ['old_history-plain', 'Your history is too old | Send the last 30 days, or all of last month. | again'],
      ['half_month-first_half', 'This payslip is for 1 to 15 Dec | Send 16 to 31 Dec too. | add'],
      ['half_month-second_half', 'This payslip is for 16 to 30 Nov | Send 1 to 15 Nov too. | add'],
      ['half_month-weekly', 'Your payslip covers 1 week of December | Send the other weeks too. | add'],
      ['half_month-same', 'These two payslips are the same | Send the other one for December. | add'],
      ['half_month-plain', 'This payslip is half a month | Send the other payslip too. | add'],
      ['wrong_paper-payslip', 'This is a payslip | Here we need your GCash or bank history. | again'],
      ['wrong_paper-receipt', 'This is one receipt | Send the list of all your transactions. | again'],
      ['wrong_paper-home_screen', 'This is the app’s home screen | Open Transactions and send that list. | again'],
      ['wrong_paper-history', 'This is a GCash history | Here we need your payslip: the paper that says your pay. | again'],
      ['wrong_paper-other_name', 'Another name is on this payslip | Send the one in your name. | again'],
      ['wrong_paper-lands', 'Your pay isn’t on this account | Send the account it goes into. | again'],
      ['cut_off-top', 'The top of your history is missing | Send the whole screen, with the dates. | again'],
      ['cut_off-corners', 'Your payslip doesn’t fit in the photo | Take it again with all four corners in. | again'],
      ['cut_off-pages', 'Your history is missing page 2 | Send all 3 pages. | again'],
      ['cut_off-plain', 'The amounts on your history are cut off | Send it again, amounts showing. Screenshots are fine. | again'],
      ['unreadable-blur', 'Your payslip is blurry | Hold the phone still and take it again. | again'],
      ['unreadable-dark', 'Your payslip is too dark | Take it near a window or a light. | again'],
      ['unreadable-glare', 'There’s a glare on your history | Take a screenshot, not a photo of the screen. | again'],
      ['unreadable-small', 'The words on your payslip are too small | Come closer. One page a photo. | again'],
      ['unreadable-file', 'We can’t open your history file | Send screenshots, or the PDF from the app. | again'],
      ['unreadable-plain', 'We can’t read your history | Send a clearer one. | again'],
      ['locked_pdf-gcash', 'Your history PDF is locked | Type your GCash number to open it. | password'],
      ['locked_pdf-bank', 'Your history PDF is locked | Type the file’s password. It came in the same email or text. | password'],
      ['locked_pdf-tried', 'That didn’t open your history PDF | Check for spaces and try once more. | password'],
      ['locked_pdf-give_up', 'Can’t open your history PDF? | Send screenshots of every page instead. | again'],
      ['locked_pdf-many', '3 payslip PDFs are locked | One password, we try it on all of them. | password'],
      ['locked_pdf-plain', 'Your history PDF is locked | From GCash? Type your GCash number. If not, type the file’s password. | password'],
      ['no_money-out_only', 'Money only goes out on your history | Send the account your pay or sales go into. | again'],
      ['no_money-small_in', 'Only small cash-ins on your history | Send the account you use most. | again'],
      ['no_money-empty', 'Nothing happened on this account | Send the account you use most. | again'],
      ['no_money-cash', 'Paid in cash? | Tap “I’m paid in cash”. | again'],
      ['no_money-plain', 'No money comes in on your history | Send the account you use most. | again'],
      ['garbled_print-file', 'We can’t use your payslip file | Message us on Facebook to continue. | message'],
      ['garbled_print-plain', 'We can’t use your payslip photo | Message us on Facebook to continue. | message'],
      ['short_earnings-months', 'These earnings are for December | Send October and November too. | add'],
      ['short_earnings-one_day', 'This is one day of earnings | Send the month view, 2 to 3 months. | again'],
      ['short_earnings-orders', 'These are orders, not earnings | Send the payouts or earnings page. | again'],
      ['short_earnings-plain', 'We need 2–3 months of payments | Send the older ones too. | add']
   ])('%s', (key, words) => expect(of(key)).toBe(words));

   it.each(STATES)('%s: its variant, in Filipino too, short enough for a small phone', (_key, state) => {
      const en = paperFault(state.paper, 'en', NOW);
      const fil = paperFault(state.paper, 'fil', NOW);
      expect([en?.code, en?.variant]).toEqual([state.code, state.variant]);
      expect([fil?.variant, fil?.action]).toEqual([en?.variant, en?.action]);
      expect(fil?.title).not.toBe(en?.title);
      expect(fil?.send).not.toBe(en?.send);
      for (const f of [en, fil]) {
         expect(f?.title.length).toBeLessThanOrEqual(44);
         expect(f?.send).toMatch(/[.]$/);
         expect(f?.title).not.toMatch(/[.]$/);
      }
   });

   it('nothing blames, nothing says what we look for, no reason on a paper we cannot use', () => {
      const all = STATES.flatMap(([, s]) => (['en', 'fil'] as const).map((l) => paperFault(s.paper, l, NOW)));
      for (const f of all) {
         const said = `${f?.title} ${f?.send}`;
         expect(said).not.toMatch(/you sent|wrong|\bmali\b|fake|edited|\bAI\b|betting|gambl|sugal|approv|limit|safe/i);
         if (f?.code === 'garbled_print') expect(said).not.toMatch(/print|word|letter|came out|salita/i);
      }
   });

   it('the bill, medical, electric and GScore rows keep today’s four sentences', () => {
      for (const id of ['bill', 'medical', 'electric', 'gscore'])
         for (const lang of ['en', 'fil'] as const) {
            const { paper } = FAULT_STATES[`wrong_paper-${id}`];
            const f = paperFault(paper, lang, NOW);
            expect(`${f?.title}. ${f?.send}`).toBe(paperFixLine(paper, lang));
         }
   });

   it('the pictures: the list is the folder, 15 KB at most, and every one of them is shown by some card', () => {
      const files = readdirSync('public/papers-faults').sort();
      expect(files).toEqual(
         [...CODES, 'web_pay', ...FAULT_PICTURES, ...[...MONTH_PICTURES].map((m) => `month-${String(m).padStart(2, '0')}`)]
            .map((name) => `${name}.webp`)
            .sort()
      );
      for (const file of files) expect(statSync(`public/papers-faults/${file}`).size, file).toBeLessThanOrEqual(15_000);
      const shown = new Set(STATES.map(([, s]) => paperFault(s.paper, 'en', NOW)).map((f) => `${f?.code}-${f?.picture}`));
      // Which payslips to send, before the first one goes: payslipsBefore.test.ts.
      for (const { card } of Object.values(BEFORE_STATES)) shown.add(`payslips_before-${card}`);
      expect([...FAULT_PICTURES].filter((name) => !shown.has(name))).toEqual([]);
      // One that has none: the fault's plain picture.
      expect(faultPicture({ code: 'cut_off', picture: 'plain' })).toBe('/papers-faults/cut_off.webp');
      expect(faultPicture({ code: 'cut_off', picture: 'something_new' })).toBe('/papers-faults/cut_off.webp');
   });
});

describe('without `saw`: only what the row tells today', () => {
   it('every code on every paper has words, and never a date or an app it does not know', () => {
      for (const code of CODES)
         for (const id of [
            'papers_history',
            'papers_payslips',
            'papers_bill',
            'papers_electric',
            'papers_gscore',
            'papers_pay_lands'
         ] as const)
            for (const lang of ['en', 'fil'] as const) {
               const f = paperFault(row({ id, code }), lang, NOW);
               // A payslip is never GCash's own file, so its password is always the file's.
               expect(f?.variant).toBe(code === 'locked_pdf' && id === 'papers_payslips' ? 'bank' : 'plain');
               expect(`${f?.title} ${f?.send}`).not.toMatch(/undefined|null|NaN|Invalid|\d{1,2} [A-Z][a-z]{2}\b|Maya/);
            }
      expect(paperFault(row({ code: null }), 'en', NOW)).toBeNull();
   });

   it('only the missing days are asked where files are added together: two months, or when the server says so', () => {
      const dates = { from: '2026-12-03', to: '2026-12-14' };
      expect(text({ days: 12, saw: dates })).toBe(
         'Your history shows 3 Dec to 14 Dec | Send the last 30 days in one go, or all of last month. | again'
      );
      expect(text({ days: 12, saw: { ...dates, adds_up: false } })).toContain('in one go');
      expect(text({ days: 12, saw: { ...dates, adds_up: true } })).toBe(
         'Your history shows 3 Dec to 14 Dec | Send 15 Dec to today too. | add'
      );
      // The older days are the missing ones.
      expect(text({ saw: { from: '2026-12-19', to: '2026-12-30', adds_up: true } })).toContain('Send 1 Dec to 18 Dec too.');
      // Two months, the newest one here: nothing is missing in the middle.
      const window = { from: '2026-10-30', to: '2026-12-30', seen: [{ from: '2026-12-01', to: '2026-12-30' }] };
      expect(text({ days: 30, from: '2026-10-30', window })).toBe('Your history shows 30 days so far | Send 30 Oct to 30 Nov too. | add');
   });

   it('half, turned-around or far-off values fall back', () => {
      const plain = 'Your history shows 12 days | Send the last 30 days, or all of last month. | again';
      expect(text({ days: 12, saw: {} })).toBe(plain);
      expect(text({ days: 12, saw: { from: '2026-12-03' } })).toBe(plain);
      expect(text({ days: 12, saw: { from: '2026-12-14', to: '2026-12-03', adds_up: true } })).toBe(plain);
      expect(text({ days: 12, saw: { from: '2026-09-03', to: '2026-09-14', adds_up: true } })).toContain('in one go');
      expect(text({ days: 1 })).toContain('shows 1 day |');
      const slips = (...list: Array<[string, string]>) =>
         paperFault(row({ id: 'papers_payslips', code: 'half_month', saw: { slips: list.map(([from, to]) => ({ from, to })) } }), 'en', NOW)
            ?.variant;
      // A cut-off of 26 to 10, and both halves: we do not guess which days are missing.
      expect(slips(['2026-11-26', '2026-12-10'])).toBe('plain');
      expect(slips(['2026-12-01', '2026-12-15'], ['2026-12-16', '2026-12-31'])).toBe('plain');
      expect(slips(['2026-12-01', '2026-12-07'], ['2026-12-08', '2026-12-14'])).toBe('weekly');
      expect(slips(['2027-02-16', '2027-02-28'])).toBe('second_half');
      const pages = (missing: number[], all: number) => text({ code: 'cut_off', saw: { pages: { missing, of: all } } });
      expect(pages([], 3)).toContain('amounts');
      expect(pages([5], 3)).toContain('amounts');
      expect(pages([2, 3], 4)).toContain('missing pages 2 and 3');
      expect(pages([2, 3, 4], 6)).toContain('missing 3 pages');
      const months = (from: string, to: string) => text({ id: 'papers_payslips', code: 'short_earnings', saw: { from, to } });
      expect(months('2027-01-01', '2027-01-31')).toContain('for January | Send November and December too.');
      expect(months('2026-11-01', '2026-12-31')).toContain('for November and December | Send October too.');
      expect(months('2026-08-01', '2026-12-31')).toContain('We need 2–3 months');
   });

   it('too old, but two months are asked: from that day, not the last 30 days', () => {
      expect(text({ code: 'old_history', from: '2026-10-30' })).toBe('Your history is too old | Send it from 30 Oct to today. | again');
   });

   it('one month over several files: the days of all of them, and only the missing ones are asked', () => {
      const window = (...seen: Array<[string, string]>) => ({
         from: '2026-12-01',
         to: '2026-12-30',
         seen: seen.map(([from, to]) => ({ from, to }))
      });
      const saw = { provider: 'gcash', from: '2026-12-10', to: '2026-12-14', adds_up: true } as const;
      expect(text({ days: 5, saw, window: window(['2026-12-01', '2026-12-14']) })).toBe(
         'Your history shows 1 Dec to 14 Dec | Send 15 Dec to today too. Same GCash. | add'
      );
      expect(text({ days: 5, saw, window: window(['2026-12-01', '2026-12-05'], ['2026-12-20', '2026-12-30']) })).toBe(
         'Your history is missing some days | Send 6 Dec to 19 Dec too. Same GCash. | add'
      );
      // Not the days of the newest file alone.
      expect(text({ days: 5, saw, window: window(['2026-12-01', '2026-12-07'], ['2026-12-10', '2026-12-14']) })).toContain(
         'shows 12 days so far | Send 15 Dec to today too.'
      );
      // Only small holes left, but four days in all: one of them is asked, and then it is enough.
      expect(text({ days: 5, window: window(['2026-12-03', '2026-12-14'], ['2026-12-17', '2026-12-30']) })).toBe(
         'Your history is missing some days | Send 15 Dec to 16 Dec too. | add'
      );
   });

   it('names the app only when we know it', () => {
      expect(paperApp({ hint: 'From the same Maya as last time, from 30 Oct to today' })).toBe('maya');
      expect(paperApp({ hint: 'The last 30 days' })).toBeNull();
      for (const id of Object.keys(SAW_APPS) as SawApp[]) expect(HOWTO[howToId(id)].name).toContain(SAW_APPS[id]);
   });

   it('the server’s answer: what we saw, and only the values we know', () => {
      const sawOf = (saw: unknown, state = 'not_enough', code = 'short_history') => {
         const parsed = parseMyPapers({ on: true, papers: [{ id: 'papers_history', state, code, days: 12, saw }] });
         return parsed?.on ? parsed.papers[0].saw : null;
      };
      const all = {
         provider: 'maribank',
         kind: 'receipt',
         from: '2026-12-03',
         to: '2026-12-14',
         adds_up: true,
         slips: [{ from: '2026-12-01', to: '2026-12-15' }],
         same: true,
         shape: 'one_day',
         cut: 'amounts',
         pages: { missing: [2], of: 3 },
         why: 'blur',
         flow: 'empty',
         other_name: true,
         is_file: true,
         files: 2,
         tries: 1
      };
      expect(sawOf(all)).toEqual(all);
      expect(sawOf(all, 'done')).toBeUndefined();
      // What the made-up test papers found (20261231150000): pages missing, a page without its list, two accounts in one send.
      const [mine, other] = [
         { last4: '1111', from: '2026-12-01', to: '2026-12-15', days: 15 },
         { from: '2026-12-16', to: '2026-12-30', days: 15 }
      ];
      expect(sawOf({ cut: 'pages' })).toEqual({ cut: 'pages' });
      expect(sawOf({ why: 'no_rows' }, 'not_enough', 'no_money')).toEqual({ why: 'no_rows' });
      expect(sawOf({ accounts: 2, account_days: [mine, other] })).toEqual({ accounts: 2, account_days: [mine, other] });
      expect(sawOf({ accounts: 2, account_days: [{ ...mine, last4: 'x 12' }, other] })).toEqual({
         accounts: 2,
         account_days: [{ from: mine.from, to: mine.to, days: 15 }, other]
      });
      expect(sawOf({ accounts: 2, account_days: [mine, { ...other, days: 0 }] })).toEqual({ accounts: 2 });
      expect(sawOf({ accounts: 1, account_days: [mine] })).toBeUndefined();
      // The second set (20261231160000): two employers, a covered net pay, a tiny copy of a screenshot.
      const jobs = [
         { from: '2026-11-16', to: '2026-11-30', n: 1 },
         { from: '2026-11-01', to: '2026-11-15', n: 1 }
      ];
      expect(
         sawOf({ employers: 2, employer_slips: jobs.map((j) => ({ ...j, name: 'Sample Foods' })) }, 'not_enough', 'half_month')
      ).toEqual({ employers: 2, employer_slips: jobs });
      expect(sawOf({ employers: 2, employer_slips: jobs.slice(1) }, 'not_enough', 'half_month')).toEqual({ employers: 2 });
      for (const kind of ['id_card', 'credit_card', 'loan_schedule', 'chat'])
         expect(sawOf({ kind }, 'not_enough', 'wrong_paper')).toEqual({ kind });
      expect([sawOf({ why: 'covered' }), sawOf({ why: 'low_res' })]).toEqual([{ why: 'covered' }, { why: 'low_res' }]);
      for (const bad of [
         undefined,
         null,
         'blur',
         [],
         {},
         { name: 'Juana Sample', provider: 'Juana Sample', kind: 'x', why: 'too blurry', cut: 1, flow: null, shape: 'toString' },
         { from: '2026-12-14', to: '2026-12-03' },
         { same: 'true', adds_up: 1, other_name: {}, is_file: 'yes', files: 0, tries: 1.5 },
         {
            slips: [
               { from: '2026-12-01', to: '2026-12-15' },
               { from: null, to: '2026-12-31' }
            ]
         },
         { pages: { missing: [4], of: 3 } },
         { pages: { missing: [], of: 3 } }
      ])
         expect(sawOf(bad)).toBeUndefined();
      expect(sawOf({ why: 'dark', note: 'Juana Sample' })).toEqual({ why: 'dark' });
   });

   it('the cards read what the database sends', () => {
      const card = (id: string, code: string, saw: unknown) => {
         const parsed = parseMyPapers({ on: true, papers: [{ id, state: 'not_enough', code, saw }] });
         const f = parsed?.on ? paperFault(parsed.papers[0], 'en', NOW) : null;
         return f && `${f.variant} | ${f.title}`;
      };
      expect(
         card('papers_history', 'short_history', { provider: 'maribank', from: '2026-12-03', to: '2026-12-14', adds_up: true })
      ).toContain('dates |');
      expect(card('papers_history', 'wrong_paper', { kind: 'home_screen' })).toBe('home_screen | This is the app’s home screen');
      expect(card('papers_payslips', 'wrong_paper', { kind: 'history', provider: 'maya' })).toBe('history | This is a Maya history');
      expect(card('papers_payslips', 'half_month', { slips: [{ from: '2026-12-01', to: '2026-12-15' }] })).toContain('first_half |');
      expect(card('papers_payslips', 'half_month', { slips: [{ from: '2026-12-01', to: '2026-12-15' }], same: true })).toContain('same |');
      expect(card('papers_payslips', 'unreadable', { why: 'glare' })).toContain('glare |');
      expect(card('papers_history', 'unreadable', { why: 'file' })).toContain('file |');
      expect(card('papers_history', 'locked_pdf', { files: 2 })).toContain('many |');
      expect(card('papers_history', 'locked_pdf', { tries: 1, files: 2 })).toContain('tried |');
      expect(card('papers_history', 'cut_off', { cut: 'amounts', provider: 'gcash' })).toContain('plain |');
      expect(card('papers_history', 'garbled_print', { is_file: true })).toContain('file |');
      expect(card('papers_payslips', 'old_history', { from: '2026-08-01', to: '2026-08-31' })).toBe('ends | This payslip is from August');
      expect(card('papers_payslips', 'short_earnings', { from: '2026-12-01', to: '2026-12-28', adds_up: true })).toContain('months |');
   });
});

describe('/documents: a card for every reason the checks give', () => {
   it('both languages, the right picture; garbled print and an unknown reason too', () => {
      const code = (reason: string | null) => documentFault(reason, 'en').code;
      expect(code('password_protected')).toBe('locked_pdf');
      expect(code('scanned_pdf')).toBe('unreadable');
      expect(code('unsupported_file')).toBe('unreadable');
      expect(code('cut_off')).toBe('cut_off');
      expect(code('garbled_print')).toBe('garbled_print');
      expect(code('not_financial')).toBe('wrong_paper');
      expect(code('old_document')).toBe('old_history');
      expect(code('short_history')).toBe('short_history');
      expect(code('no_income')).toBe('no_money');
      expect(code('something_new')).toBe('unreadable');
      expect(code(null)).toBe('unreadable');
      expect(documentFault('garbled_print', 'fil').action).toBe('message');
      expect(documentFault('old_document', 'fil').title).not.toBe(documentFault('old_document', 'en').title);
   });
});

describe('the card on the page', () => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   let host: HTMLDivElement;
   let root: Root;
   const open = (path: string, page: () => React.JSX.Element) =>
      act(async () =>
         root.render(h(QueryClientProvider, { client: new QueryClient() }, h(MemoryRouter, { initialEntries: [path], key: path }, h(page))))
      );
   const show = (state: string, lang = 'en') => open(`/papers-step-preview?state=${state}&lang=${lang}`, PapersStepPreview);
   const at = (id: string) => host.querySelector<HTMLElement>(`[data-testid=${id}]`);
   const said = (id: string) => at(id)?.textContent?.replaceAll('\u00a0', ' ').replaceAll('\u2060', '');
   const filled = () =>
      host.querySelectorAll(
         '[data-testid^="paper-papers_"]:not([data-state=done]) :is(a, button)[class*="bg-[#6b55f7]"], [data-testid^="paper-papers_"] button[class*="bg-[#e8e3ef]"]'
      );
   beforeEach(() => {
      vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
      window.localStorage.clear();
      host = document.createElement('div');
      document.body.append(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
      vi.useRealTimers();
   });

   it('every variant, both languages: its words, only its own picture, and one button', async () => {
      for (const [key, { paper }] of STATES)
         for (const lang of ['en', 'fil'] as const) {
            await show(key, lang);
            const f = paperFault(paper, lang, NOW);
            expect(said('paper-fault'), key).toContain(f?.title);
            expect(said('paper-fault'), key).toContain(f?.send);
            const pictures = [...host.querySelectorAll('img')]
               .map((i) => i.getAttribute('src'))
               .filter((src) => src?.startsWith('/papers-faults/'));
            expect(pictures, key).toEqual([f && faultPicture(f)]);
            expect(filled().length, `${key} ${lang}`).toBe(1);
         }
   }, 60_000);

   it('straight to the files; the link swaps the card for the guide and back', async () => {
      await show('short_history-dates');
      expect(said('paper-fault-send')).toBe('Add the missing days');
      const clicks = vi.spyOn(at('paper-input-papers_history') as HTMLInputElement, 'click').mockImplementation(() => undefined);
      await act(async () => at('paper-fault-send')?.click());
      expect(clicks).toHaveBeenCalledTimes(1);
      expect(document.querySelector('[data-testid=guide-sheet]')).toBeNull();
      expect(said('paper-how')).toBe('How to get it from GCash');
      await act(async () => at('paper-how')?.click());
      expect(said('app-guide-fix')).toContain('Pick 15 Dec to today');
      expect(at('paper-fault')).toBeNull();
      await act(async () => at('app-guide-send')?.click());
      expect(clicks).toHaveBeenCalledTimes(2);
      await act(async () => at('app-guide-back')?.click());
      expect(at('paper-fault')).not.toBeNull();
   });

   it('app not known: they pick it once, then the guide; the example sheet stays one tap away', async () => {
      await show('short_history-plain');
      expect(said('paper-how')).toBe('How to get it');
      await act(async () => at('paper-how')?.click());
      expect(at('guide-pick')).not.toBeNull();
      await act(async () => at('guide-pick-maribank')?.click());
      expect(at('app-guide')?.dataset.guide).toBe('maribank');
      await act(async () => at('app-guide-change')?.click());
      expect(at('guide-pick')).not.toBeNull();
      // Back from "Change" = the guide they had; back from there = the card.
      await act(async () => at('app-guide-back')?.click());
      expect(at('app-guide')?.dataset.guide).toBe('maribank');
      await act(async () => at('app-guide-back')?.click());
      expect(at('paper-fault')).not.toBeNull();
      await act(async () => at('guide-strip')?.click());
      expect(document.querySelector('[data-testid=guide-sheet]')).not.toBeNull();
   });

   it('every card but "write to us" has a guide: one button, its own pictures only, no picture twice', async () => {
      for (const [key, { code }] of STATES) {
         await show(key, 'fil');
         if (code === 'garbled_print') {
            expect(at('paper-how'), key).toBeNull();
            continue;
         }
         await act(async () => at('paper-how')?.click());
         const pick = host.querySelector<HTMLElement>('[data-testid^="guide-pick-"]');
         if (pick) await act(async () => pick.click());
         expect(at('app-guide'), key).not.toBeNull();
         expect(at('paper-fault'), key).toBeNull();
         expect(filled().length, key).toBe(1);
         const pictures = [...host.querySelectorAll<HTMLElement>('[data-testid=app-guide] [data-pic]')].map((i) => i.dataset.pic);
         expect(pictures.length, key).toBeGreaterThan(0);
         expect(new Set(pictures).size, key).toBe(pictures.length);
      }
   }, 60_000);

   it('an account with nothing newer: the button is about the other one, not "again"', async () => {
      await show('old_history-quiet');
      expect(said('paper-fault-send')).toBe('Send that history');
      await show('old_history-ends');
      expect(said('paper-fault-send')).toBe('Send it again');
   });

   it('"Where is the password?" goes back into the box', async () => {
      await show('locked_pdf-gcash');
      expect(said('paper-how')).toBe('Where is the password?');
      await act(async () => at('paper-how')?.click());
      expect(at('app-guide')?.dataset.guide).toBe('pdf_gcash');
      expect(host.querySelector('input[name=income-file-code]')).toBeNull();
      await act(async () => at('app-guide-send')?.click());
      expect(document.activeElement).toBe(host.querySelector('input[name=income-file-code]'));
   });

   it('the locked PDF: the box stays out of recordings, its button is the one button, screenshots are a link', async () => {
      await show('locked_pdf-gcash');
      const box = host.querySelector<HTMLInputElement>('input[name=income-file-code]');
      expect(box?.closest('.ph-no-capture')?.getAttribute('data-clarity-mask')).toBe('true');
      expect(at('paper-fault-open')).not.toBeNull();
      expect(at('paper-fault-send')).toBeNull();
      expect(said('paper-fault-shots')).toBe(FAULT_COPY.en.shots);
      // Two did not open it: screenshots first; the box is one tap away.
      await show('locked_pdf-give_up');
      expect(host.querySelector('input[name=income-file-code]')).toBeNull();
      expect(at('paper-fault-send')).not.toBeNull();
      await act(async () => at('paper-fault-password')?.click());
      expect(host.querySelector('input[name=income-file-code]')?.closest('.ph-no-capture')).not.toBeNull();
      expect(at('paper-fault-send')).toBeNull();
   });

   it('a paper we cannot use: write to us, nothing else to press', async () => {
      await show('garbled_print-plain');
      expect(at('paper-fault-message')?.getAttribute('href')).toMatch(/m\.me|messenger|fb/);
      expect(at('paper-fault-send')).toBeNull();
      expect(at('paper-how')).toBeNull();
   });

   it('what the row already offers stays: paid in cash, no electric bill, Deel or Upwork, the days still missing', async () => {
      for (const key of ['no_money-cash', 'wrong_paper-lands', 'old_history-lands']) {
         await show(key);
         expect(said('paper-paid-cash'), key).toBe(PAPERS_COPY.en.paidCash);
      }
      await show('wrong_paper-electric');
      expect(at('paper-no-bill')).not.toBeNull();
      await act(async () => at('paper-no-bill')?.click());
      expect(said('paper-fault-send')).toBe(PAPERS_COPY.en.lastBillAdd);
      await show('wrong_paper-not-payslip');
      expect(said('paper-fault')).toContain(PAPERS_COPY.en.platformPay);
   });

   it('/documents shows the same card, with one button; garbled print asks them to write to us', async () => {
      await open('/documents-preview?phase=resend&reason=cut_off', DocumentsPreview);
      expect(said('documents-fault')).toContain('The amounts are cut off');
      expect(host.querySelectorAll('[data-testid=documents-fault] :is(a, button)[class*="bg-[#6b55f7]"]')).toHaveLength(1);
      await open('/documents-preview?phase=resend&reason=garbled_print', DocumentsPreview);
      expect(said('documents-fault')).toContain('We can’t use this photo');
      expect(host.textContent).not.toMatch(/came out wrong|Why:/);
   });
});
