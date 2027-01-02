// The evidence card's rows: is each thing covered, and how good is it. Every person, employer and amount is invented.
import { describe, expect, it } from 'vitest';

import type { BillPhoto } from '@/app/admin/scorecard/billPhoto';
import type { ChecklistItem, EmmaChecklist } from '@/app/admin/scorecard/emmaChecklist';
import { buildEvidenceCard, dayMonth, type EvidenceKey, paydayFits } from '@/app/admin/scorecard/evidenceRows';
import { buildHouseholdBudget } from '@/app/admin/scorecard/householdBudget';
import type { IncomePicture } from '@/app/admin/scorecard/incomePicture';
import { GAMBLING_UNREAD, type Scorecard } from '@/app/admin/scorecard/scorecardModel';
import type { LandedPay } from '@/app/admin/user/proofOfIncome/proofOfIncomeModel';
import type { DossierUser } from '@/app/admin/user/userDossierModel';

const income = (over: Partial<IncomePicture> = {}): IncomePicture => ({
   payslip: null,
   payslips: [],
   payslipsMonth: null,
   monthShort: null,
   payslipUnreadable: false,
   landing: null,
   history: null,
   agree: null,
   missing: [],
   currency: 'PHP',
   ...over
});
const slip = (net = 8000, gross = 9500): NonNullable<IncomePicture['payslip']> => ({
   employer: 'Sample Trading',
   period: '2026-11-30',
   periodStart: '2026-11-16',
   periodDays: 15,
   gross,
   net,
   taken: (gross - net) / gross,
   bar: [],
   detail: 'lines',
   lenders: []
});
const landing = (php: number, named = true, date = '2026-11-30') => ({ php, date, text: 'Test line', paper: 'GCash history', named });

const paper = (key: string, status: ChecklistItem['status'], text = status === 'missing' ? 'Missing' : 'On file'): ChecklistItem => ({
   key,
   label: key === 'payslips' ? 'Payslips for the whole month' : key,
   status,
   text
});
const list = (papers: ChecklistItem[] = [], answers: ChecklistItem[] = []): EmmaChecklist => ({
   answers,
   papers,
   answered: 0,
   papersHave: 0,
   papersNeeded: 0,
   unknown: 0,
   header: ''
});

type Setup = {
   income?: IncomePicture | null;
   user?: Record<string, unknown>;
   papers?: ChecklistItem[];
   answers?: ChecklistItem[];
   gambling?: { score: number | null; fact: string };
   whoseBetting?: Scorecard['whoseBetting'];
   weakMusts?: string[];
   verdict?: Scorecard['verdict'];
   landed?: LandedPay[];
   accounts?: { score: number | null; fact: string };
   bills?: BillPhoto[];
   otherName?: boolean;
};
const view = (x: Setup = {}) => {
   const user = (x.user ?? {}) as unknown as DossierUser;
   const pic = x.income === undefined ? income() : x.income;
   const card = {
      name: 'Test',
      verdict: x.verdict ?? null,
      nothingYet: false,
      whoseBetting: x.whoseBetting ?? null,
      weakMusts: x.weakMusts ?? [],
      cells: [
         {
            key: 'gambling',
            label: '',
            group: 'musts',
            score: x.gambling?.score ?? null,
            fact: x.gambling?.fact ?? 'No money history read yet'
         },
         { key: 'ambition', label: 'Ambition', group: 'musts', score: 100, fact: 'Host said 5 of 5' },
         { key: 'identity', label: '', group: 'person', score: 100, fact: 'ID check ✓ · Facebook ✓' },
         ...(x.accounts ? [{ key: 'accounts', label: '', group: 'person', ...x.accounts }] : [])
      ],
      income: pic,
      goes: null,
      household: buildHouseholdBudget({ user, income: pic, goes: null, bills: x.bills }),
      billPhotos: x.bills ?? [],
      last5: []
   } as unknown as Scorecard;
   const v = buildEvidenceCard(
      card,
      x.papers === undefined && x.answers === undefined ? null : list(x.papers, x.answers),
      user,
      x.landed,
      x.otherName
   );
   return { ...v, row: (k: EvidenceKey) => v.rows.find((r) => r.key === k) as (typeof v.rows)[number] };
};

const ROUTE = { where: 'gcash', account: null, when: 'once', days: [30], amount: 8000, who: 'employer', from: 'Sample Trading' };
const AT = '2026-12-10T00:00:00.000Z';
const routed = (check: Record<string, unknown> | null) => ({
   pay_route: ROUTE,
   pay_route_at: AT,
   pay_route_check: check ? { route_at: AT, detail: 'Test detail.', ...check } : null
});

describe('a person we know nothing about', () => {
   const v = view();
   it('covers nothing, and what we never asked is not called missing', () => {
      expect(v.covered).toBe(0);
      expect(v.total).toBe(8);
      expect(v.row('payslip').state).toBe('missing');
      expect(v.row('history').state).toBe('missing');
      for (const k of ['route', 'payday', 'bills'] as const) expect(v.row(k)).toMatchObject({ state: 'not_asked', word: 'Not asked' });
   });
   it('has no warning colour and no all-clear anywhere', () => {
      expect(v.rows.some((r) => r.state === 'ask' || r.state === 'found' || r.state === 'covered')).toBe(false);
      expect(v.row('gambling')).toMatchObject({ word: 'Not checked' });
   });
});

describe('payslip and the pay landing', () => {
   it('a payslip in another name is never called covered', () => {
      const papers = [paper('payslips', 'ok')];
      expect(view({ papers, income: income({ payslip: slip() }) }).row('payslip').state).toBe('covered');
      const v = view({ papers, income: income({ payslip: slip() }), otherName: true });
      expect(v.row('payslip')).toMatchObject({ state: 'partly', word: 'Partly' });
      expect(v.row('payslip').more).toContain('One payslip is in another name');
      // Theirs alone: nothing on it is shown as their pay, and its pay not arriving is no question for them.
      const user = { screening_papers: { landing: { status: 'not_landed' } } };
      const only = view({ papers, otherName: true, user });
      expect(only.row('payslip')).toMatchObject({ state: 'ask', word: 'Another name' });
      expect(only.row('payslip').fact).toBe('The payslip they sent is in another person’s name. Its pay is not counted');
      expect(only.row('landing').state).toBe('missing');
      expect(view({ papers, user }).row('landing').state).toBe('ask');
   });
   it('money that came in under their own name is not called pay that landed', () => {
      const user = { payday_days: [30], screening_papers: { landing: { status: 'landed', landed_on: '2026-11-30' } } };
      const self = { ...user, screening_papers: { landing: { ...user.screening_papers.landing, from_self: true } } };
      const pic = income({ payslip: slip(), landing: landing(8000), agree: true });
      for (const picture of [pic, income({ payslip: slip() })]) {
         const own = view({ user: self, income: picture });
         expect(own.row('landing')).toMatchObject({
            state: 'partly',
            fact: 'The payslip’s amount came in on 30 Nov, under their own name'
         });
         expect(own.row('payday')).toMatchObject({ state: 'covered', fact: 'Says the 30th. That amount came in on 30 Nov' });
         expect(JSON.stringify(own.rows)).not.toMatch(/pay landed/i);
         expect(view({ user, income: picture }).row('landing').state).toBe('covered');
      }
   });
   it('a payslip alone says the pay, and the landing row says it is not seen', () => {
      const v = view({ income: income({ payslip: slip() }), papers: [paper('payslips', 'ok')] });
      expect(v.row('payslip')).toMatchObject({ state: 'covered' });
      expect(v.row('payslip').fact).toContain('₱9,500 gross, ₱8,000 received');
      expect(v.row('landing')).toMatchObject({ state: 'missing', fact: 'A payslip says the pay. No history to see it land in' });
   });
   it('two halves sent apart read as the month, and never change the state', () => {
      const total = {
         count: 2,
         days: 30,
         gross: 24000,
         net: 22150,
         taken: 1850 / 24000,
         bar: [],
         detail: 'lines' as const,
         from: '2026-11-01',
         to: '2026-11-30'
      };
      // The one read best is the older half.
      const older = { ...slip(10300, 11000), periodStart: '2026-11-01', period: '2026-11-15' };
      const one = income({ payslip: older, payslips: [slip(11850, 13000), older] });
      const both = { ...one, payslipsMonth: total };
      const papers: ChecklistItem[][] = [
         [paper('payslips', 'ok')],
         [paper('payslips', 'missing', 'On file, whole month not confirmed')],
         [paper('payslips', 'missing')],
         [paper('payslips', 'unknown')],
         [paper('payslips', 'not_needed', 'Not needed: family sends money')],
         []
      ];
      for (const p of papers) {
         const [before, after] = [one, both].map((pic) => view({ income: pic, papers: p }).row('payslip'));
         expect([after.state, after.word, after.quote]).toEqual([before.state, before.word, before.quote]);
      }
      const partly = view({ income: both, papers: papers[1] }).row('payslip');
      expect(partly).toMatchObject({ state: 'partly', more: 'Not accepted yet' });
      expect(partly.fact).toContain('₱22,150 received in a month, 2 payslips added up');
      expect(partly.fact).toContain('to 30 Nov');
      expect(view({ income: one, papers: papers[1] }).row('payslip').more).toBe('Not yet the whole month');
      // Without the 13th month on them, like the sum under "Money left each month".
      const bonus = { ...both, payslipsMonth: { ...total, net: 32150, oneTime: { php: 10000, normalNet: 22150 } } };
      expect(view({ income: bonus, papers: papers[1] }).row('payslip').fact).toContain('₱22,150 received in a month');
      // One payslip for the whole month keeps its own words.
      const whole = { ...one, payslipsMonth: { ...total, count: 1 } };
      expect(view({ income: whole, papers: papers[1] }).row('payslip')).toMatchObject({ state: 'partly', more: 'Not accepted yet' });
      expect(view({ income: whole, papers: papers[1] }).row('payslip').fact).toContain('₱11,000 gross, ₱10,300 received');
   });
   it('a half-month payslip is partly, and says the month is not shown', () => {
      const v = view({ income: income({ payslip: slip() }), papers: [paper('payslips', 'missing', 'On file, whole month not confirmed')] });
      expect(v.row('payslip')).toMatchObject({ state: 'partly', more: 'Not yet the whole month' });
   });
   it('the same amount landing is covered', () => {
      const pic = income({ payslip: slip(), landing: landing(8000), agree: true, history: { days: 35, paper: 'GCash history' } });
      expect(view({ income: pic }).row('landing')).toMatchObject({ state: 'covered' });
   });
   it('a different deposit is partly, never a warning: it may not be the same pay', () => {
      const pic = income({ payslip: slip(), landing: landing(5000), history: { days: 35, paper: 'GCash history' } });
      const r = view({ income: pic }).row('landing');
      expect(r.state).toBe('partly');
      expect(r.fact).toContain('The payslip says ₱8,000');
   });
   it('only the server’s own look on payday says the pay is not there', () => {
      const r = view({ income: income({ payslip: slip() }), user: { screening_papers: { landing: { status: 'not_landed' } } } }).row(
         'landing'
      );
      expect(r.state).toBe('ask');
   });
   it('pay the reader matched to a history line counts, and the line nearest to today is named', () => {
      const landed = [
         { net: 8000, date: '2026-11-15', where: 'GCash history' },
         { net: 8000, date: '2026-11-30', where: 'GCash history' }
      ];
      expect(view({ income: income({ payslip: slip() }), landed }).row('landing')).toMatchObject({
         state: 'covered',
         fact: 'The payslip’s ₱8,000 landed on 30 Nov in GCash history'
      });
   });
   it('heavy deductions with no lines are pointed out', () => {
      const pic = income({ payslip: { ...slip(6000, 10000), detail: 'total' } });
      expect(view({ income: pic, papers: [paper('payslips', 'ok')] }).row('payslip').more).toContain('40% is taken');
   });
});

describe('history', () => {
   it('a month is covered, a week is partly', () => {
      expect(
         view({
            income: income({ history: { days: 35, paper: 'GCash history' } }),
            papers: [paper('history', 'ok', '35 days on file')]
         }).row('history')
      ).toMatchObject({
         state: 'covered',
         fact: '35 days · GCash history'
      });
      expect(view({ income: income({ history: { days: 7, paper: 'BPI statement' } }) }).row('history')).toMatchObject({ state: 'partly' });
   });
   it('sent and waiting for a person is neither covered nor missing', () => {
      expect(view({ papers: [paper('history', 'unknown', 'Sent: waiting for the team to look')] }).row('history')).toMatchObject({
         state: 'waiting',
         word: 'Waiting'
      });
   });
});

describe('how they get paid, and the payday', () => {
   it('said and matched in the history', () => {
      const v = view({ user: routed({ status: 'matched', day_ok: true, amount_ok: true, sender_ok: true, seen_on: '2026-11-28' }) });
      expect(v.row('route')).toMatchObject({ state: 'covered', more: 'Test detail.' });
      expect(v.row('route').fact).toContain('into GCash');
      expect(v.row('payday')).toMatchObject({ state: 'covered', word: 'Matches', fact: 'Says the 30th. Pay landed on 28 Nov' });
   });
   it('the amount is off: the pay card does not match, the payday still does', () => {
      const v = view({ user: routed({ status: 'mismatch', day_ok: true, amount_ok: false, sender_ok: true, seen_on: '2026-11-30' }) });
      expect(v.row('route')).toMatchObject({ state: 'ask', word: 'Does not match' });
      expect(v.row('payday').state).toBe('covered');
   });
   it('the payslip’s pay did land: the row says so, never "not seen", because they typed another amount', () => {
      const check = { status: 'not_found', payday: '2026-11-30', day_ok: null, amount_ok: null, sender_ok: null };
      const paid = { status: 'landed', payslip_net: 4000, landed_on: '2026-11-30', landed_in: 'Sample Bank' };
      const row = (over: Record<string, unknown> | null, c = check) =>
         view({ user: { ...routed(c), screening_papers: over && { landing: { ...paid, ...over } } } as never }).row('route');
      expect(row({})).toMatchObject({ state: 'ask', word: 'Does not match' });
      expect(JSON.stringify(row({}))).toContain(
         'Not ₱8,000: the payslip’s pay, ₱4,000, landed on 30 Nov in Sample Bank. Who sent it is not checked.'
      );
      // Close to what they typed: still no all-clear, nobody checked who sent it.
      expect(row({ payslip_net: 7900 })).toMatchObject({ state: 'partly', word: 'Partly' });
      expect(JSON.stringify(row({ payslip_net: 7900 }))).toContain('Who sent it is not checked.');
      // Nothing landed, or only before the payday the check looked at: the check's own words stay.
      for (const r of [row(null), row({ status: 'not_landed' }), row({ landed_on: '2026-10-30' })]) expect(r.word).toBe('Not seen');
   });
   it('the payday it looked for was paid weeks early: the row says when, never "not seen"', () => {
      const check = { status: 'not_found', payday: '2026-12-30', day_ok: null, amount_ok: null, sender_ok: null };
      const came = { net: 8000, period: '2026-12-31', date: '2026-12-15', early: true, named: true };
      const row = (over: Partial<typeof came>, papers: unknown = null) =>
         view({ income: income({ landed: [{ ...came, ...over }] }), user: { ...routed(check), screening_papers: papers } as never }).row(
            'route'
         );
      expect(row({})).toMatchObject({ state: 'partly', word: 'Partly' });
      expect(row({}).more).toBe('The 31 Dec payslip’s pay came early: ₱8,000 on 15 Dec. The line says payroll');
      expect(row({ named: false }).more).toContain('Who sent it is not checked');
      // Another payday's pay, or money they sent themselves: the check's own words stay.
      expect(row({ period: '2026-12-15', early: false }).word).toBe('Not seen');
      expect(row({}, { landing: { status: 'landed', from_self: true } }).word).toBe('Not seen');
   });
   it('said, and not checked yet', () => {
      const v = view({ user: routed(null) });
      expect(v.row('route')).toMatchObject({ state: 'partly', word: 'Said only' });
      expect(v.row('payday')).toMatchObject({ state: 'partly', word: 'Said only' });
   });
   it('a check made of an older answer is not this answer’s', () => {
      const user = { ...routed({ status: 'mismatch', day_ok: false, seen_on: '2026-11-12' }), pay_route_at: '2026-12-11T00:00:00.000Z' };
      expect(view({ user }).row('payday').word).toBe('Said only');
   });
   it('no pay card: the days they gave are held against a deposit that says it is pay', () => {
      const pic = (date: string, named = true) =>
         income({ landing: landing(8000, named, date), history: { days: 35, paper: 'GCash history' } });
      const user = { payday_days: [15, 30] };
      expect(view({ user, income: pic('2026-11-13') }).row('payday').word).toBe('Matches');
      expect(view({ user, income: pic('2026-11-22') }).row('payday')).toMatchObject({
         state: 'ask',
         fact: 'Says the 15th and 30th, but the pay landed on 22 Nov'
      });
      // A deposit nothing names as pay is not their payday.
      expect(view({ user, income: pic('2026-11-22', false) }).row('payday').state).toBe('partly');
   });
   it('early for a weekend and a few days late both fit; the last day means the last day', () => {
      expect(paydayFits([15], '2026-11-11')).toBe(true);
      expect(paydayFits([15], '2026-11-20')).toBe(true);
      expect(paydayFits([15], '2026-11-10')).toBe(false);
      expect(paydayFits([15], '2026-11-21')).toBe(false);
      expect(paydayFits([31], '2026-11-30')).toBe(true);
      expect(paydayFits([30], '2026-03-02')).toBe(true);
   });
});

describe('rent and bills', () => {
   const checkin = { answers: { rent: { mode: 'pay', amount: 3000 }, bills: { none: false, amount: 1200 }, debts: { has: 'no' } } };
   it('their word is said only; rent seen leaving says so; the bill on file covers it', () => {
      const user = { about_kids: 0, about_others: 0, loan_checkin: checkin };
      expect(view({ user, papers: [paper('bill', 'not_needed')] }).row('bills')).toMatchObject({
         word: 'Said only',
         fact: 'Says ₱3,000 rent, ₱1,200 water and electricity'
      });
      const home = { ...paper('home', 'ok'), check: { mark: 'seen' as const, text: 'Seen in history: ₱3,000 out on 1 Dec' } };
      expect(view({ user, answers: [home] }).row('bills').word).toBe('Seen paid');
      expect(view({ user, papers: [paper('bill', 'ok')] }).row('bills').state).toBe('covered');
      expect(view({ user, papers: [paper('bill', 'missing')] }).row('bills').state).toBe('missing');
   });
   const photo = (over: Partial<BillPhoto> = {}): BillPhoto => ({
      kind: 'electricity',
      biller: 'Sample Electric',
      amountPhp: 2450,
      dueDate: '2026-12-22',
      monthsLate: 0,
      monthly: true,
      from: 'sent',
      ...over
   });
   const person = (bills: unknown) => ({ about_kids: 0, about_others: 0, loan_checkin: { answers: { ...checkin.answers, bills } } });
   it('the photo is one bill: shown with its amount, never set against what they typed for a month', () => {
      const papers = [paper('bill', 'ok')];
      const more = 'One electricity bill (Sample Electric): ₱2,450, due 22 Dec';
      for (const amount of [1000, 5000]) {
         const r = view({ user: person({ none: false, amount }), papers, bills: [photo()] }).row('bills');
         // Both figures on the row itself, closed too; no verdict and the same colour, whichever is higher.
         expect(r).toMatchObject({ state: 'covered', more, whole: true });
         expect(r.fact).toBe(
            `The bill is on file. Says ₱3,000 rent, ₱${amount / 1000},000 water and electricity. One electricity bill says ₱2,450`
         );
      }
      expect(view({ user: person({ none: true }), papers, bills: [photo()] }).row('bills').fact).toBe(
         'The bill is on file. Says ₱3,000 rent, no water or electricity to pay'
      );
   });
   it('older months on the bill are said on the row, with what the bill says, also when they said the month right', () => {
      const papers = [paper('bill', 'ok')];
      const old = photo({ amountPhp: 9400, monthsLate: 3, behind: true, parts: { month: 1900, before: 7500 } });
      expect(view({ user: person({ none: false, amount: 1900 }), papers, bills: [old] }).row('bills')).toMatchObject({
         state: 'ask',
         word: 'Overdue',
         fact: 'Says ₱3,000 rent, ₱1,900 water and electricity. One electricity bill says ₱9,400, with older months in it',
         more: 'One electricity bill (Sample Electric): ₱9,400, due 22 Dec. ₱1,900 is this month, ₱7,500 was not paid before'
      });
      // Read before we asked for the two parts: the total and how late are still said.
      const before = photo({ amountPhp: 9400, monthsLate: 3, behind: true, parts: null, monthly: false });
      expect(view({ user: person({ none: false, amount: 1900 }), papers, bills: [before] }).row('bills')).toMatchObject({
         word: 'Overdue',
         more: 'One electricity bill (Sample Electric): ₱9,400, due 22 Dec, 3 months overdue, so not one month’s cost'
      });
      expect(view({ user: {}, papers, bills: [old] }).row('bills').fact).toBe('One electricity bill says ₱9,400, with older months in it');
      const missing = view({ user: person({ none: false, amount: 1900 }), papers: [paper('bill', 'missing')], bills: [old] }).row('bills');
      expect(missing).toMatchObject({ state: 'missing', word: 'Missing' });
      expect(missing.fact).toContain('One electricity bill says ₱9,400');
   });
   it('a missing paper is never hidden by the bill in hand', () => {
      const r = view({ user: person({ none: false, amount: 1000 }), papers: [paper('bill', 'missing')], bills: [photo()] }).row('bills');
      expect(r).toMatchObject({ state: 'missing', word: 'Missing' });
      expect(r.fact).toBe(
         'The bill this loan is for is not on file. Says ₱3,000 rent, ₱1,000 water and electricity. One electricity bill says ₱2,450'
      );
      expect(r.more).toBe('Not the paper this loan needs: One electricity bill (Sample Electric): ₱2,450, due 22 Dec');
      const medical = { ...paper('bill', 'missing'), label: 'The prescription or hospital bill' };
      expect(view({ user: {}, papers: [medical], bills: [photo()] }).row('bills').fact).toBe(
         'The prescription or hospital bill is not on file'
      );
      expect(view({ user: {}, bills: [photo({ oldRead: '2026-09-07', monthly: false })] }).row('bills').more).toContain(
         'sent 7 Sep, too old to count'
      );
   });
   it('the amount shows with no pay and no family on file, and while a new send waits', () => {
      const more = 'One electricity bill (Sample Electric): ₱2,450, due 22 Dec';
      expect(view({ user: {}, papers: [paper('bill', 'ok')], bills: [photo()] }).row('bills').more).toBe(more);
      expect(view({ user: {}, papers: [paper('bill', 'unknown', 'Sent, waiting')], bills: [photo()] }).row('bills')).toMatchObject({
         state: 'waiting'
      });
      expect(
         JSON.stringify(view({ user: {}, papers: [paper('bill', 'unknown', 'Sent, waiting')], bills: [photo()] }).row('bills'))
      ).toContain('The one before it: One electricity bill (Sample Electric): ₱2,450');
   });
   it('a bill that cannot count is still shown, and changes no state', () => {
      const r = view({ user: person({ none: false, amount: 100 }), bills: [photo({ kind: 'other', biller: null, monthly: false })] }).row(
         'bills'
      );
      expect(r).toMatchObject({ state: 'partly', more: 'One bill: ₱2,450, due 22 Dec' });
      expect(view({ bills: [photo()] }).row('bills').state).toBe('not_asked');
   });
});

describe('gambling', () => {
   const month = income({ history: { days: 35, paper: 'GCash history' } });
   const g = (score: number | null, fact: string) => view({ income: month, gambling: { score, fact } }).row('gambling');
   it('says whose betting it looks like next to the find, and changes nothing else', () => {
      const whose = (says: string, money: string, result: string) =>
         ({ whose: { says, money, result, said: [], pro: [], con: [], clash: [], next: 'none' }, facts: {}, at: '' }) as never;
      const gambling = { score: 0, fact: 'Betting in their money history' };
      const row = (whoseBetting: never) => view({ income: month, gambling, whoseBetting }).row('gambling');
      const partner = row(whose('family', 'own_play', 'family'));
      expect(partner.more).toBe('Whose betting: they say it is their partner or family. We can’t prove that');
      expect(partner).toEqual({ ...g(0, gambling.fact), more: partner.more });
      // Nothing said and nothing to see: no line for that.
      expect(row(whose('nothing', 'cant_tell', 'unclear')).more).toBeUndefined();
   });
   it('found, none found, and none found yet are three different things', () => {
      expect(g(0, 'Betting: ₱900')).toMatchObject({ state: 'found', word: 'Found' });
      expect(g(100, 'None found in a month or more of money history')).toMatchObject({ state: 'covered', word: 'None found' });
      expect(g(75, 'None found, but under a month of history read')).toMatchObject({ state: 'partly', word: 'None found yet' });
   });
   it('a history that was not fully checked is never an all-clear', () => {
      expect(g(null, 'Nothing flagged in the money history they sent, not a full check')).toMatchObject({
         state: 'partly',
         word: 'Not fully checked'
      });
      expect(g(100, `None found in a month or more of money history · ${GAMBLING_UNREAD}`).state).toBe('partly');
   });
});

describe('money left each month', () => {
   const costs = (rent: number) => ({
      about_kids: 0,
      about_others: 0,
      loan_checkin: { answers: { rent: { mode: 'pay', amount: rent }, bills: { none: true }, debts: { has: 'no' } } }
   });
   it('worked out from the payslip, twice a month', () => {
      const r = view({ user: costs(3000), income: income({ payslip: slip() }) }).row('left');
      expect(r).toMatchObject({ state: 'covered', word: 'Worked out' });
      expect(r.fact).toBe(
         'About ₱10,000 to ₱11,100 after basics for one person. About ₱13,000 of about ₱16,000 a month (on the payslip), after rent, bills and debts'
      );
   });
   it('nothing left is something to ask about', () => {
      expect(view({ user: costs(16000), income: income({ payslip: slip() }) }).row('left')).toMatchObject({
         state: 'ask',
         word: 'Nothing left'
      });
   });
   it('below zero after basics is something to ask about, and says so first', () => {
      const r = view({ user: { ...costs(12000), about_kids: 3 }, income: income({ payslip: slip() }) }).row('left');
      expect(r).toMatchObject({ state: 'ask', word: 'Ask about it' });
      expect(r.fact).toMatch(
         /^About −₱8,000 to −₱1,890 after basics and school for 4 people\. About ₱4,000 of about ₱16,000 a month \(on the payslip\), after rent, bills and debts$/
      );
      // The one more they looked after was not asked: the number is the least it can be.
      const some = view({ user: { ...costs(12000), about_kids: 3, about_others: null }, income: income({ payslip: slip() }) }).row('left');
      expect(some.fact).toContain('after basics and school for at least 4 people.');
   });
   it('a range on both sides of zero is shown, and is nothing to ask about', () => {
      const r = view({ user: { ...costs(9000), about_kids: 3 }, income: income({ payslip: slip() }) }).row('left');
      expect(r).toMatchObject({ state: 'covered', word: 'Worked out' });
      expect(r.fact).toMatch(/^About −₱5,000 to ₱1,110 after basics and school for 4 people\. /);
   });
   it('below zero, with pay they only said and costs not asked: still ask, and nothing is hidden', () => {
      const user = { ...costs(9000), about_kids: 3, loan_checkin: { answers: { rent: { mode: 'pay', amount: 9000 } } }, ...routed(null) };
      const r = view({ user }).row('left');
      expect(r).toMatchObject({ state: 'ask', word: 'Ask about it' });
      expect(r.fact).toMatch(/^−₱/);
      expect(r.fact).toContain('Not asked yet: bills and debts');
   });
   it('costs never asked are named, never taken as zero', () => {
      const r = view({ user: { about_kids: 0, about_others: 0 }, income: income({ payslip: slip() }) }).row('left');
      expect(r).toMatchObject({ state: 'partly' });
      expect(r.fact).toContain('Not asked yet: rent, bills and debts');
   });
   it('pay that is only their word is said only', () => {
      const r = view({ user: { ...costs(3000), ...routed(null) } }).row('left');
      expect(r).toMatchObject({ state: 'partly', word: 'Said only' });
   });
});

describe('what else is on the card', () => {
   it('never shows ambition, and a low ambition never hides Go', () => {
      const v = view({ weakMusts: ['ambition'], verdict: 'go' });
      expect(v.also.map((a) => a.key)).not.toContain('ambition');
      expect(v.weakMusts).toEqual([]);
      expect(v.showVerdict).toBe(true);
      expect(view({ weakMusts: ['gambling', 'ambition'], verdict: 'go' })).toMatchObject({ weakMusts: ['gambling'], showVerdict: false });
   });
   it('time in the job: their word is not proof, a paper is, and under 4 months is worth a look', () => {
      const job = (text: string, check?: ChecklistItem['check']) =>
         view({ answers: [{ ...paper('jobstart', 'ok', text), check }] }).also.find((a) => a.key === 'job');
      expect(job('Over a year')).toMatchObject({ state: 'none', fact: 'Over a year. Only what they said' });
      expect(job('Over a year', { mark: 'proven', text: 'Proven: since March 2025' })).toMatchObject({ state: 'good' });
      expect(job('Under 4 months')).toMatchObject({ state: 'look' });
   });
   it('one shared phone is worth a look, though it still scores 80', () => {
      const other = (score: number | null, fact = 'Same phone as one other account') =>
         view({ accounts: { score, fact } }).also.find((a) => a.key === 'accounts')?.state;
      expect(other(80)).toBe('look');
      expect(other(0)).toBe('look');
      expect(other(100, 'Nothing shared with another account')).toBe('good');
      expect(other(null, 'Not checked yet')).toBe('none');
   });
   it('words instead of ticks', () => {
      expect(view().also.find((a) => a.key === 'identity')?.fact).toBe('ID check done · Facebook confirmed');
   });
   it('a paper they do not need is left out of the count', () => {
      const v = view({ papers: [paper('payslips', 'not_needed', 'Not needed: family sends money')] });
      expect(v.total).toBe(7);
      expect(v.row('payslip')).toMatchObject({ state: 'not_needed', fact: 'family sends money' });
   });
   it('day and month', () => {
      expect(dayMonth('2026-11-30')).toBe('30 Nov');
      expect(dayMonth('soon')).toBeNull();
      expect(dayMonth(null)).toBeNull();
   });
});

describe('the paper each row quotes, for "See the paper"', () => {
   const SLIP = { docId: 'slip', paths: [] };
   const HIST = { docId: 'hist', paths: [], page: 2 };
   const pic = income({
      payslip: { ...slip(), from: SLIP },
      landing: { ...landing(5000), from: HIST },
      history: { days: 35, paper: 'GCash history', from: HIST }
   });

   it('the payslip row its payslip, the landing row the history with the pay on it, each with its amount', () => {
      const v = view({ income: pic });
      expect(v.row('payslip').quote).toEqual({ paper: SLIP, amount: 8000, say: '₱8,000' });
      expect(v.row('landing').quote).toEqual({ paper: HIST, amount: 5000, say: '₱5,000' });
      expect(v.row('history').quote).toEqual({ paper: HIST });
   });

   it('the payday row the history of the day it names; another day quotes no paper', () => {
      const on = (landed_on: string) =>
         view({ income: pic, user: { payday_days: [30], screening_papers: { landing: { status: 'landed', landed_on } } } }).row('payday')
            .quote;
      expect(on('2026-11-30')?.paper).toEqual(HIST);
      expect(on('2026-11-28')).toBeUndefined();
   });

   it('a payslip in another name is not quoted as theirs', () => {
      expect(view({ income: income(), otherName: true }).row('payslip').quote).toBeUndefined();
   });

   it('family: only once they answered it, their word, and never one of the things to cover', () => {
      const home = { kids: 2, partner: 1, parents: 0, others: 0 };
      const family = {
         v: 1,
         home,
         helper: { who: 'partner', share: 'half' },
         away: [{ who: 'parents', n: 1, php: 2000 }],
         school: { php: 1000 }
      };
      const without = view({ user: { about_kids: 2 } });
      const pay_answers = { gross: 20_000, net: 18_000, loans: [], loan_month: 0, months_left: null, advance: 0, paluwagan: 0, remit: 0 };
      const answered = view({ user: { about_kids: 2, family, pay_answers } });
      expect(without.row('family')).toBeUndefined();
      expect(answered.row('family')).toMatchObject({ state: 'partly', word: 'They say', fact: '4 at home, ₱3,000 a month for family' });
      expect(answered.total).toBe(without.total);
      const asked = view({ user: { about_kids: 2, family, pay_answers, loan_checkin: { answers: { payback: 'family' } } } });
      expect(asked.row('family')).toMatchObject({ state: 'ask', word: '1 to ask' });
   });
});
