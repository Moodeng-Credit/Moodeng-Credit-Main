// The loan form's papers step, pure part (@/lib/papersStep) and the draft that keeps it through a reload.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BILL_WHO, billAnswerReady, type BillWho, billWhoChoices } from '@/lib/billName';
import {
   draftIsResumable,
   endOfManilaDay,
   loadLoanRequestDraft,
   type LoanRequestDraft,
   saveLoanRequestDraft
} from '@/lib/loanRequestDraft';
import {
   cardReplyCode,
   type MyPapers,
   NO_BILL_MIN,
   paperFixLine,
   paperOffersCash,
   paperOffersNone,
   paperRoute,
   papersCanSend,
   papersPollMs,
   papersStepNeeded,
   papersStillReading,
   paperText,
   parseMyPapers
} from '@/lib/papersStep';

const paper = (id: string, state: string, extra: Record<string, unknown> = {}) => ({
   id,
   label: 'L',
   hint: 'H',
   done: state === 'done',
   state,
   ...extra
});
const on = (papers: unknown[], park = true) => parseMyPapers({ on: true, park, papers }) as MyPapers;

describe('parseMyPapers', () => {
   it('off, and anything unreadable = null (the request may go; the backstop checks it)', () => {
      expect(parseMyPapers({ on: false })).toEqual({ on: false });
      expect(parseMyPapers({ on: false, pass: true })).toEqual({ on: false });
      expect(parseMyPapers(null)).toBeNull();
      expect(parseMyPapers('x')).toBeNull();
      expect(parseMyPapers({ on: true })).toBeNull();
      expect(parseMyPapers([])).toBeNull();
   });
   it('keeps only known papers, states and codes; never anything else', () => {
      const p = parseMyPapers({
         on: true,
         park: true,
         papers: [
            paper('papers_history', 'not_enough', { code: 'short_history', days: 12, note: 'team text', score: 40 }),
            paper('papers_payslips', 'weird', { done: true }),
            paper('papers_bill', 'missing', { code: 'short_history' }),
            paper('something_else', 'missing'),
            paper('papers_history', 'not_enough', { code: 'made_up' })
         ]
      });
      expect(p).toEqual({
         on: true,
         park: true,
         papers: [
            { id: 'papers_history', label: 'L', hint: 'H', state: 'not_enough', code: 'short_history', days: 12, doc: null },
            { id: 'papers_payslips', label: 'L', hint: 'H', state: 'done', code: null, days: null, doc: null },
            { id: 'papers_bill', label: 'L', hint: 'H', state: 'missing', code: null, days: null, doc: null },
            { id: 'papers_history', label: 'L', hint: 'H', state: 'not_enough', code: null, days: null, doc: null }
         ]
      });
   });
   it('park is only true when the server says so', () => {
      expect((parseMyPapers({ on: true, papers: [] }) as { park: boolean }).park).toBe(false);
   });
});

describe('may the request go out', () => {
   it('off or unknown: yes; all done: yes', () => {
      expect(papersCanSend({ on: false })).toBe(true);
      expect(papersCanSend(null)).toBe(true);
      expect(papersCanSend(on([paper('papers_history', 'done')]))).toBe(true);
      expect(papersStepNeeded(on([paper('papers_history', 'done')]))).toBe(false);
      expect(papersStepNeeded({ on: false })).toBe(false);
      expect(papersStepNeeded(null)).toBe(false);
   });
   it('missing, reading or one to fix: no', () => {
      for (const state of ['missing', 'reading', 'not_enough']) {
         const p = on([paper('papers_history', 'done'), paper('papers_payslips', state)]);
         expect(papersCanSend(p)).toBe(false);
         expect(papersStepNeeded(p)).toBe(true);
      }
   });
   it('real case: 91-day history done, no pay paper: no (whatever they type: only the server states count)', () => {
      const p = on([paper('papers_history', 'done'), paper('papers_payslips', 'missing')]);
      expect(papersCanSend(p)).toBe(false);
   });
   it('sent, our read failed or took over 3 minutes: yes only while the proof guard parks it', () => {
      expect(papersCanSend(on([paper('papers_payslips', 'waiting_team')], true))).toBe(true);
      expect(papersCanSend(on([paper('papers_payslips', 'waiting_team')], false))).toBe(false);
      expect(papersCanSend(on([paper('papers_payslips', 'waiting_team'), paper('papers_bill', 'missing')], true))).toBe(false);
   });
   it('polls while reading, gently', () => {
      expect(papersStillReading(on([paper('papers_history', 'reading')]))).toBe(true);
      expect(papersStillReading(on([paper('papers_history', 'waiting_team')]))).toBe(false);
      expect(papersPollMs(0)).toBe(4_000);
      expect(papersPollMs(61_000)).toBe(10_000);
   });
   it('routes: income papers through /documents, bill and GScore through the evidence read', () => {
      expect(paperRoute('papers_history')).toEqual({ kind: 'document' });
      expect(paperRoute('papers_pay_lands')).toEqual({ kind: 'document' });
      expect(paperRoute('papers_bill')).toEqual({ kind: 'card', card: 'bill' });
      expect(paperRoute('papers_gscore')).toEqual({ kind: 'card', card: 'gscore' });
   });
});

describe('words', () => {
   it('two months of history (over $20): how far they are, and from when', () => {
      const p = { id: 'papers_history' as const, code: 'short_history' as const, days: 30, from: '2026-10-23' };
      expect(paperFixLine(p, 'en')).toBe('We see 30 days so far. Send it from 23 Oct to today.');
      expect(paperFixLine({ ...p, from: null }, 'en')).toContain('last 30 days');
      expect(paperText('From 23 Oct to today, or the last two months’ full statements', 'fil')).toContain('Mula 23 Oct');
      expect(paperText('From the same GCash as last time, from 23 Oct to today', 'fil')).toContain('GCash tulad ng dati, mula 23 Oct');
   });
   it('the one thing to fix', () => {
      expect(paperFixLine({ id: 'papers_history', code: 'short_history', days: 12 }, 'en')).toBe(
         'This shows 12 days. Send the last 30 days, or all of last month.'
      );
      expect(paperFixLine({ id: 'papers_payslips', code: 'half_month', days: null }, 'en')).toBe(
         'This is one half. Send the other payslip too.'
      );
      expect(paperFixLine({ id: 'papers_history', code: 'short_history', days: 12 }, 'fil')).toBe(
         '12 araw lang ito. I-send ang huling 30 araw, o ang buong nakaraang buwan.'
      );
      expect(paperFixLine({ id: 'papers_bill', code: 'wrong_paper', days: null }, 'en')).toBe('This isn’t a bill. Send the bill.');
      expect(paperFixLine({ id: 'papers_history', code: 'locked_pdf', days: null }, 'en')).toBe(
         'This PDF is locked. From GCash? Type your GCash number. If not, type the file’s password.'
      );
      expect(paperFixLine({ id: 'papers_history', code: 'cut_off', days: null }, 'en')).toBe(
         'The amounts are cut off. Send it again, amounts showing. Screenshots are fine.'
      );
      expect(paperFixLine({ id: 'papers_payslips', code: 'wrong_paper', days: null, label: 'Proof of what you earn' }, 'en')).toBe(
         'This doesn’t show what you earn. Send your earnings or sales.'
      );
      expect(paperFixLine({ id: 'papers_payslips', code: 'old_history', days: null }, 'en')).toBe(
         'This is too old. Send your latest payslips.'
      );
      // Where the pay arrives: from their payday to today, never "the last 30 days" (review item 8).
      expect(paperFixLine({ id: 'papers_pay_lands', code: 'old_history', days: null, from: '2026-11-25' }, 'en')).toBe(
         'This stops too early. Send it from 25 Nov to today.'
      );
      expect(paperFixLine({ id: 'papers_pay_lands', code: 'old_history', days: null, from: '2026-12-05' }, 'fil')).toBe(
         'Kulang ito. I-send mula 5 Dec hanggang ngayon.'
      );
      expect(paperFixLine({ id: 'papers_pay_lands', code: 'old_history', days: null }, 'en')).toBe(
         'This stops too early. Send it up to today.'
      );
   });
   it('the server’s payday for "where your pay arrives" (only a real date, only on that row)', () => {
      const parsed = parseMyPapers({
         on: true,
         park: true,
         papers: [
            {
               id: 'papers_pay_lands',
               label: 'Where your pay arrives',
               hint: '',
               state: 'not_enough',
               code: 'old_history',
               from: '2026-11-25'
            },
            { id: 'papers_history', label: 'x', hint: '', state: 'missing', from: '2026-11-25' },
            { id: 'papers_pay_lands', label: 'Where your pay arrives', hint: '', state: 'missing', from: 'yesterday' }
         ]
      });
      expect(parsed?.on && parsed.papers.map((p) => p.from)).toEqual(['2026-11-25', '2026-11-25', null]);
   });
   it('never says "safe", promises approval, or speaks of limits', () => {
      const lines = ['short_history', 'old_history', 'half_month', 'unreadable', 'wrong_paper', 'locked_pdf', 'no_money'].flatMap((code) =>
         ['papers_history', 'papers_payslips', 'papers_bill', 'papers_gscore', 'papers_pay_lands'].flatMap((id) =>
            (['en', 'fil'] as const).map((lang) => paperFixLine({ id: id as never, code: code as never, days: 9 }, lang))
         )
      );
      for (const line of lines) expect(line.replace(/GScore/g, '')).not.toMatch(/safe|approv|limit|fake|score/i);
   });
   it('Filipino labels by the server’s English words; unknown stays English', () => {
      expect(paperText('Payslips for the whole month', 'fil')).toBe('Payslips ng buong buwan');
      expect(paperText('Something new', 'fil')).toBe('Something new');
      expect(paperText('Payslips for the whole month', 'en')).toBe('Payslips for the whole month');
   });
   it('the payslip row of a link says which payslips we have and which one is missing, in Filipino too', () => {
      const need = 'We have your payslip for Dec 16–31. We still need the one for Dec 1–15. No payslip for those days? Just tell us why.';
      expect(paperText(need, 'fil')).toBe(
         'Nasa amin na ang payslip mo para sa Dec 16–31. Kailangan pa namin ang para sa Dec 1–15. Wala kang payslip sa mga araw na iyon? Sabihin lang sa amin kung bakit.'
      );
      expect(paperText(need, 'en')).toBe(need);
      expect(
         paperText(
            'We have your payslips for Nov 1–15, Nov 16–30 and Dec 16–31. We still need the one for Dec 1–15. No payslip for those days? Just tell us why.',
            'fil'
         )
      ).toBe(
         'Nasa amin na ang payslip mo para sa Nov 1–15, Nov 16–30 at Dec 16–31. Kailangan pa namin ang para sa Dec 1–15. Wala kang payslip sa mga araw na iyon? Sabihin lang sa amin kung bakit.'
      );
      expect(
         paperText(
            'We already have your payslip for Nov 21–Dec 5, so please don’t send it again. We still need the one for Nov 6–20. No payslip for those days? Just tell us why.',
            'fil'
         )
      ).toBe(
         'Nasa amin na ang payslip mo para sa Nov 21–Dec 5, kaya huwag mo nang i-send ulit. Kailangan pa namin ang para sa Nov 6–20. Wala kang payslip sa mga araw na iyon? Sabihin lang sa amin kung bakit.'
      );
      expect(
         paperText(
            'We have your payslips for Dec 11–15 and Dec 16–31. If you are paid twice a month, please send the other payslip too, so we can count your full month.',
            'fil'
         )
      ).toBe(
         'Nasa amin na ang payslip mo para sa Dec 11–15 at Dec 16–31. Kung dalawang beses ang sahod mo sa isang buwan, paki-send din ang isa pang payslip para mabilang namin ang buong buwan.'
      );
      // a sentence we do not know stays as it is
      expect(paperText('We have your payslip for Dec 16–31. Something else.', 'fil')).toBe(
         'We have your payslip for Dec 16–31. Something else.'
      );
      expect(
         paperText(
            'Got your payslip. If you are paid twice a month, please send the other payslip too, so we can count your full month.',
            'fil'
         )
      ).toBe('Got your payslip. If you are paid twice a month, please send the other payslip too, so we can count your full month.');
   });
   it('the pay row’s dated hint (pay landing unclear) in Filipino keeps the date', () => {
      const en = 'The history of the account your pay goes into, from 30 Nov to today';
      expect(paperText(en, 'fil')).toBe('History ng account kung saan pumapasok ang sahod mo, mula 30 Nov hanggang ngayon');
      expect(paperText(en, 'en')).toBe(en);
      expect(paperText('The history of the account your pay goes into, from 5 Dec to today', 'fil')).toContain('mula 5 Dec');
   });
   it('the team’s own ask for the pay account keeps its first day in Filipino', () => {
      const en = 'GCash, Maya or your bank. Every day from Mar 9 to today, with the dates showing.';
      expect(paperText(en, 'fil')).toBe('GCash, Maya o bank mo. Bawat araw mula Mar 9 hanggang ngayon, kita ang mga petsa.');
      expect(paperText(en, 'en')).toBe(en);
   });
   it('a bill / GScore reply says the fix at once', () => {
      expect(cardReplyCode('not_bill')).toBe('wrong_paper');
      expect(cardReplyCode('unreadable')).toBe('unreadable');
      expect(cardReplyCode('failed')).toBeNull();
   });
});

describe('the form is kept through a reload on the papers step', () => {
   const draft = (showPapersStep?: boolean): LoanRequestDraft => ({
      terms: { loanAmount: '60', totalRepaymentAmount: '66', reason: 'Food and fare until my next payday, for the family', days: '15' },
      referral: null,
      flow: {
         showReferralStep: false,
         showBorrowerContextStep: false,
         bioPage: 1,
         showContactsStep: false,
         showVideoCallStep: false,
         contactsStepDone: false,
         videoCallStepDone: false,
         borrowerContextPromptSeen: false,
         ...(showPapersStep === undefined ? {} : { showPapersStep })
      },
      borrowerContext: { incomeSetup: '', paydayWindow: '', cashGaps: [] },
      profileName: ''
   });
   afterEach(() => {
      vi.useRealTimers();
      window.localStorage.clear();
   });
   it('on the papers step = worth reopening; older drafts without the flag are as before', () => {
      expect(draftIsResumable(draft(true))).toBe(true);
      expect(draftIsResumable(draft(false))).toBe(false);
      expect(draftIsResumable(draft())).toBe(false);
   });
   it('end of the Manila day', () => {
      // 2026-12-15 10:00 Manila = 02:00Z; the day ends 2026-12-15 16:00Z.
      expect(endOfManilaDay(Date.parse('2026-12-15T02:00:00Z'))).toBe(Date.parse('2026-12-15T16:00:00Z'));
      expect(endOfManilaDay(Date.parse('2026-12-15T17:00:00Z'))).toBe(Date.parse('2026-12-16T16:00:00Z'));
   });
   it('opens by itself until the end of that Manila day, then only from their card for a week; other drafts keep their 30 minutes', () => {
      vi.useFakeTimers({ now: new Date('2026-12-15T02:00:00Z') });
      saveLoanRequestDraft('u1', draft(true));
      vi.setSystemTime(new Date('2026-12-15T15:30:00Z'));
      expect(loadLoanRequestDraft('u1')?.terms.loanAmount).toBe('60');
      expect(loadLoanRequestDraft('u1')?.flow.showPapersStep).toBe(true);
      vi.setSystemTime(new Date('2026-12-15T16:30:00Z'));
      expect(draftIsResumable(loadLoanRequestDraft('u1')!)).toBe(false);
      vi.setSystemTime(new Date('2026-12-22T02:00:01Z'));
      expect(loadLoanRequestDraft('u1')).toBeNull();

      vi.setSystemTime(new Date('2026-12-15T02:00:00Z'));
      saveLoanRequestDraft('u1', draft(false));
      vi.setSystemTime(new Date('2026-12-15T03:00:00Z'));
      expect(loadLoanRequestDraft('u1')).toBeNull();
   });
});

describe('papers gaps (20261215250000): the medical bill row and "I’m paid in cash"', () => {
   it('the medical row keeps id papers_bill, its kind, and its Filipino words', () => {
      const p = parseMyPapers({
         on: true,
         park: true,
         papers: [
            {
               id: 'papers_bill',
               label: 'The prescription or hospital bill',
               hint: 'A photo of what this loan will pay for',
               kind: 'medical',
               state: 'missing'
            },
            { id: 'papers_history', label: 'L', hint: 'H', kind: 'medical', state: 'missing' }
         ]
      });
      expect(p && p.on && p.papers[0]).toMatchObject({ id: 'papers_bill', kind: 'medical' });
      expect(p && p.on && p.papers[1].kind).toBeUndefined();
      expect(paperRoute('papers_bill')).toEqual({ kind: 'card', card: 'bill' });
      expect(paperText('The prescription or hospital bill', 'fil')).toBe('Ang reseta o hospital bill');
      expect(paperText('A photo of what this loan will pay for', 'fil')).toBe('Photo ng babayaran ng loan na ito');
   });
   it('a medical paper that is not one says so in its own words', () => {
      expect(paperFixLine({ id: 'papers_bill', code: 'wrong_paper', days: null, kind: 'medical' }, 'en')).toBe(
         'This isn’t a prescription or hospital bill. Send that.'
      );
      expect(paperFixLine({ id: 'papers_bill', code: 'wrong_paper', days: null }, 'en')).toBe('This isn’t a bill. Send the bill.');
   });
   it('the cash link: the pay row only, only while it needs something', () => {
      expect(paperOffersCash({ id: 'papers_pay_lands', state: 'missing', cash: 'offer' })).toBe(true);
      expect(paperOffersCash({ id: 'papers_pay_lands', state: 'not_enough', cash: 'offer' })).toBe(true);
      for (const state of ['reading', 'waiting_team', 'done'] as const)
         expect(paperOffersCash({ id: 'papers_pay_lands', state, cash: 'offer' })).toBe(false);
      for (const id of ['papers_history', 'papers_payslips', 'papers_bill', 'papers_gscore'] as const)
         expect(paperOffersCash({ id, state: 'missing', cash: 'offer' })).toBe(false);
   });
   it('an older database says nothing about cash: no link (a tap would only fail)', () => {
      const old = on([paper('papers_pay_lands', 'missing')]);
      expect(old.on && old.papers[0].cash).toBeUndefined();
      expect(old.on && paperOffersCash(old.papers[0])).toBe(false);
      // only the two words we know, and only on the pay row
      const odd = on([paper('papers_pay_lands', 'missing', { cash: true }), paper('papers_history', 'missing', { cash: 'offer' })]);
      expect(odd.on && odd.papers.map((p) => p.cash)).toEqual([undefined, undefined]);
   });
   it('paid in cash with the proof guard off: the request may go, an unread file still waits', () => {
      expect(papersCanSend(on([paper('papers_pay_lands', 'waiting_team', { cash: 'said' })], false))).toBe(true);
      expect(papersCanSend(on([paper('papers_pay_lands', 'waiting_team')], false))).toBe(false);
      expect(
         papersCanSend(on([paper('papers_pay_lands', 'waiting_team', { cash: 'said' }), paper('papers_payslips', 'waiting_team')], false))
      ).toBe(false);
   });
});

// The app goes out before the migration (20261215250000). These are the older database's own answers to my_papers: no
// kind, no cash, no from.
describe('papers step: the older database', () => {
   const OLD = {
      on: true,
      park: true,
      pass: false,
      papers: [
         { id: 'papers_history', done: true, hint: 'h', label: 'One month of GCash or bank history', state: 'done' },
         { id: 'papers_bill', done: false, hint: 'A photo of the bill this loan will pay', label: 'The bill', state: 'missing' },
         { id: 'papers_pay_lands', done: false, hint: 'h', label: 'Where your pay arrives', state: 'missing' }
      ]
   };
   it('reads it as before: the rows, the states, no cash link, the bill sent as a plain bill', () => {
      const p = parseMyPapers(OLD);
      expect(p?.on && p.papers.map((x) => [x.id, x.state, x.kind, x.cash])).toEqual([
         ['papers_history', 'done', undefined, undefined],
         ['papers_bill', 'missing', undefined, undefined],
         ['papers_pay_lands', 'missing', undefined, undefined]
      ]);
      expect(p?.on && p.papers.some(paperOffersCash)).toBe(false);
      expect(papersStepNeeded(p)).toBe(true);
      expect(papersCanSend(p)).toBe(false);
   });
   it('a paper waiting for the team goes out as before', () => {
      const p = parseMyPapers({ ...OLD, papers: [{ ...OLD.papers[2], state: 'waiting_team' }] });
      expect(papersCanSend(p)).toBe(true);
   });
});

describe('the electric bill on every request (20261217220000)', () => {
   const row = (over: object = {}) => paper('papers_electric', 'missing', { none: 'offer', ...over });
   it('is a row of its own, sent the bill way, in Filipino too', () => {
      const p = on([row()]);
      expect(p.on && p.papers[0]).toMatchObject({ id: 'papers_electric', state: 'missing', none: 'offer' });
      expect(paperRoute('papers_electric')).toEqual({ kind: 'card', card: 'bill' });
      expect(paperText('Your electric bill', 'fil')).not.toBe('Your electric bill');
      expect(paperText('The newest one, whole page. Another name on it is fine', 'fil')).toContain('pangalan');
      expect(paperFixLine({ id: 'papers_electric', code: 'wrong_paper', days: null }, 'en')).toBe(
         'This isn’t an electric bill. Send your electric bill.'
      );
   });
   it('holds the request until it is in, or they told us how they pay', () => {
      expect(papersCanSend(on([row()], true))).toBe(false);
      expect(papersCanSend(on([paper('papers_electric', 'waiting_team', { none: 'said' })], true))).toBe(true);
      expect(papersCanSend(on([paper('papers_electric', 'waiting_team', { none: 'said' })], false))).toBe(true);
      expect(papersCanSend(on([paper('papers_electric', 'waiting_team')], false))).toBe(false);
   });
   it('"I don’t have one" is on this row only, only while it needs something', () => {
      expect([
         paperOffersNone({ id: 'papers_electric', state: 'missing', none: 'offer' }),
         paperOffersNone({ id: 'papers_electric', state: 'not_enough', none: 'offer' })
      ]).toEqual([true, true]);
      for (const state of ['reading', 'waiting_team', 'done'] as const)
         expect(paperOffersNone({ id: 'papers_electric', state, none: 'offer' })).toBe(false);
      const other = on([paper('papers_bill', 'missing', { none: 'offer' })]);
      expect(other.on && other.papers[0].none).toBeUndefined();
   });
   it('the words are the same in the database and the app', () => {
      const sql = readFileSync('supabase/migrations/20261217220000_electric_bill_always.sql', 'utf8');
      for (const words of ['Your electric bill', 'The newest one, whole page. Another name on it is fine'])
         expect(sql).toContain(`'${words}'`);
      expect(sql).toContain(`char_length(v_how) < ${NO_BILL_MIN}`);
      // the same electric companies as the team's sum
      const list = (s: string) => /electric\|electricity\|meralco.*?zamsureco/.exec(s)?.[0];
      const ts = list(readFileSync('src/app/admin/scorecard/billPhoto.ts', 'utf8'));
      expect(ts?.length).toBeGreaterThan(400);
      expect(list(sql)).toBe(ts);
   });
});

describe('whose name is on the bill (20261218020000)', () => {
   const whose = (over: object = {}) => ({ whose: { key: 'bills:bill', read: true, name: 'Lorna Cruz', ...over } });
   it('a ticked bill in another name stops the form for one tap, then lets it go', () => {
      const open = on([paper('papers_electric', 'done', whose())]);
      expect([papersStepNeeded(open), papersCanSend(open)]).toEqual([true, false]);
      const said = on([paper('papers_electric', 'done', whose({ who: 'landlord' }))]);
      expect([papersStepNeeded(said), papersCanSend(said)]).toEqual([false, true]);
   });
   it('an older database, another row or something odd: no question', () => {
      for (const p of [
         paper('papers_electric', 'done'),
         paper('papers_history', 'done', whose()),
         paper('papers_bill', 'done', { whose: 'x' }),
         paper('papers_bill', 'done', { whose: { name: 'Lorna Cruz' } })
      ])
         expect(papersCanSend(on([p]))).toBe(true);
   });
   it('what each answer needs', () => {
      const ready = (read: boolean, who: BillWho | null, name = '', words = '') => billAnswerReady({ read }, { who, name, words });
      expect([ready(true, 'parent'), ready(true, 'other'), ready(true, 'other', '', 'my aunt'), ready(true, null)]).toEqual([
         true,
         false,
         true,
         false
      ]);
      expect([ready(false, 'parent'), ready(false, 'parent', 'Rosa Cruz'), ready(false, 'me')]).toEqual([false, true, true]);
      expect(billWhoChoices(true)).not.toContain('child');
      expect(billWhoChoices(false)).toEqual([...BILL_WHO]);
      const sql = readFileSync('supabase/migrations/20261218020000_bill_whose_name.sql', 'utf8');
      expect(sql).toContain(`who in (${BILL_WHO.map((w) => `'${w}'`).join(', ')})`);
   });
});

describe('payslips: how they are paid, and which ones to send', () => {
   const rowOf = (extra: Record<string, unknown>) => {
      const row = on([paper('papers_payslips', 'missing', extra)]) as { papers: Array<{ paid?: string; want?: unknown }> };
      const { paid, want } = row.papers[0];
      return { paid, want };
   };
   const newer = { from: '2026-12-01', to: '2026-12-15' };
   const older = { from: '2026-11-16', to: '2026-11-30' };
   it('the values we know, the newest first', () => {
      expect(rowOf({ paid: 'twice', want: [older, { ...newer, have: true, name: 'x' }] })).toEqual({
         paid: 'twice',
         want: [{ ...newer, have: true }, older]
      });
      expect(rowOf({ paid: 'month', want: [{ from: '2026-11-01', to: '2026-11-30' }] }).want).toHaveLength(1);
      for (const paid of ['week', 'day']) expect(rowOf({ paid, want: [newer] })).toEqual({ paid, want: undefined });
   });
   it('anything else is dropped; one bad payslip drops both', () => {
      for (const paid of [undefined, null, 'changes', 'Twice', 2, {}])
         expect(rowOf({ paid, want: [newer] })).toEqual({ paid: undefined, want: undefined });
      for (const want of [
         undefined,
         null,
         [],
         'x',
         [newer, null],
         [newer, { from: older.to, to: older.from }],
         [newer, { from: 'soon', to: '2026-12-15' }],
         [newer, older, older]
      ])
         expect(rowOf({ paid: 'twice', want })).toEqual({ paid: 'twice', want: undefined });
      expect(rowOf({ paid: 'twice', want: [{ ...newer, have: 'yes' }] }).want).toEqual([newer]);
   });
   it('only on the payslips, and nothing to send when they are done', () => {
      const p = on([
         paper('papers_history', 'missing', { paid: 'twice', want: [newer] }),
         paper('papers_payslips', 'done', { paid: 'twice', want: [newer] })
      ]) as {
         papers: Array<Record<string, unknown>>;
      };
      expect(p.papers[0]).not.toHaveProperty('paid');
      expect([p.papers[1].paid, p.papers[1].want]).toEqual(['twice', undefined]);
   });
});
