// "Your money now" (returning borrowers): the answer's rules, what we already know from sign-up or a last answer, what a
// change on an earlier screen clears, and the five "Still the same?" lines. Everyone and every number here is made up.
import { describe, expect, it } from 'vitest';

import { recheckLines } from '@/components/aboutYou/moneyNowCopy';
import { answersFrom, changeDraft, draftFrom, EMPTY_DRAFT, type MoneyNowDraft, screenReady } from '@/components/aboutYou/moneyNowDraft';

import {
   CHECKIN_VALID,
   type CheckinAnswers,
   checkinBackupOptions,
   checkinPaybackOptions,
   fitCheckin,
   knownCheckin,
   validCheckin
} from '@/lib/loanCheckin';

const JOB: CheckinAnswers = {
   work: 'job',
   jobstart: 'gt12',
   worktime: { type: 'full', days: 6, hours: 8 },
   side: { has: 'yes', from: ['ride'], amount: 2000 },
   rent: { mode: 'share', amount: 2500 },
   bills: { none: false, amount: 1200 },
   debts: { has: 'yes', who: ['app', 'p56'], monthly: 1500, late: 'no' },
   app: { used: 'yes', total: 4000, why: 'limit', gscore: 610 },
   payback: 'payday',
   backup: 'wait'
};
const FAMILY: CheckinAnswers = {
   work: 'family',
   jobstart: null,
   worktime: null,
   side: { has: 'no', from: [], amount: null },
   rent: { mode: 'none', amount: null },
   bills: { none: true, amount: null },
   debts: { has: 'no', who: [], monthly: null, late: null },
   app: { used: 'no', total: null, why: null, gscore: null },
   payback: 'unsure',
   backup: 'dunno'
};

describe('validCheckin', () => {
   it('takes whole answers', () => {
      expect(validCheckin(JOB)).toBe(true);
      expect(validCheckin(FAMILY)).toBe(true);
      expect(validCheckin({ ...JOB, app: { ...JOB.app, gscore: null } })).toBe(true);
      // Used an app before, owes nothing there now: 0 is fine.
      expect(validCheckin({ ...JOB, debts: FAMILY.debts, app: { used: 'yes', total: 0, why: 'interest', gscore: null } })).toBe(true);
   });
   it.each([
      ['a job with no hours', { worktime: { type: 'full', days: 6, hours: 0 } }],
      ['25 hours a day', { worktime: { type: 'full', days: 6, hours: 25 } }],
      ['a job with no time in it', { jobstart: null }],
      ['family money with work hours', { work: 'family', jobstart: null, payback: 'unsure' }],
      ['extra income with no amount', { side: { has: 'yes', from: ['ride'], amount: null } }],
      ['rent with no amount', { rent: { mode: 'pay', amount: null } }],
      ['bills neither paid nor someone else', { bills: { none: false, amount: null } }],
      ['debts with nobody named', { debts: { has: 'yes', who: [], monthly: 1500, late: 'no' } }],
      ['owes an app but never used one', { app: { used: 'no', total: null, why: null, gscore: null } }],
      ['owes an app but 0 there', { app: { ...JOB.app, total: 0 } }],
      ['a GScore over 1000', { app: { ...JOB.app, gscore: 1001 } }],
      ['a GScore never asked', { app: { used: 'yes', total: 4000, why: 'limit' } }],
      ['why not there: a rich-list word', { app: { ...JOB.app, why: 'lower' } }],
      ['repay from extra income they do not have', { side: FAMILY.side, payback: 'side' }],
      ['payday with no work', { work: 'none', jobstart: null, worktime: null, payback: 'payday' }],
      ['wait for payday with no work', { work: 'none', jobstart: null, worktime: null, payback: 'unsure', backup: 'wait' }],
      ['family will help when family is the money', { work: 'family', jobstart: null, worktime: null, payback: 'family' }]
   ])('refuses %s', (_name, over) => {
      expect(validCheckin({ ...JOB, ...over } as CheckinAnswers)).toBe(false);
   });
});

describe('repay and backup chips', () => {
   it('follow the work and the extra income', () => {
      expect(checkinPaybackOptions(JOB).map((x) => x.id)).toEqual(['payday', 'side', 'family', 'unsure']);
      expect(checkinPaybackOptions(JOB)[0].label.en).toBe('From my next payday');
      expect(checkinPaybackOptions({ ...JOB, work: 'sell' })[0].label.en).toBe('From my sales');
      expect(checkinPaybackOptions(FAMILY).map((x) => x.id)).toEqual(['payday', 'unsure']);
      expect(checkinPaybackOptions({ ...FAMILY, work: 'none' }).map((x) => x.id)).toEqual(['family', 'unsure']);
      expect(checkinBackupOptions({ work: 'none' }).map((x) => x.id)).toEqual(['family', 'app', 'pawn', 'dunno']);
      expect(checkinBackupOptions({ work: 'sell' })[0].label.en).toBe('Wait for my next sales');
   });
   it('every chip the screen offers is a valid answer, for each work and extra income', () => {
      for (const work of ['job', 'sell', 'family', 'none'] as const)
         for (const side of [JOB.side, FAMILY.side]) {
            const base = {
               ...JOB,
               work,
               side,
               ...(work === 'job' ? {} : { worktime: null }),
               ...(work === 'job' || work === 'sell' ? {} : { jobstart: null })
            };
            for (const p of checkinPaybackOptions(base))
               for (const b of checkinBackupOptions(base))
                  expect(validCheckin({ ...base, payback: p.id, backup: b.id }), `${work} ${side.has} ${p.id} ${b.id}`).toBe(true);
         }
   });
});

describe('knownCheckin', () => {
   it('reads a last answer back whole', () => {
      expect(knownCheckin(JOB)).toEqual(JOB);
      expect(validCheckin(knownCheckin(JOB))).toBe(true);
   });
   it('reads sign-up: worktime without hours is kept with hours 0, so the type and days are picked', () => {
      const k = knownCheckin({ work: 'job', worktime: { type: 'part', days: 5 }, jobstart: 'lt4' });
      expect(k.worktime).toEqual({ type: 'part', days: 5, hours: 0 });
      expect(k.jobstart).toBe('lt4');
      expect(CHECKIN_VALID.worktime(k)).toBe(false);
   });
   it('pre-picks only an hour that is a chip', () => {
      expect(knownCheckin({ work: 'job', worktime: { type: 'full', days: 5, hours: 8 } }).worktime?.hours).toBe(8);
      expect(knownCheckin({ work: 'job', worktime: { type: 'full', days: 5, hours: 9 } }).worktime?.hours).toBe(0);
   });
   it('drops what does not read, never guesses', () => {
      const k = knownCheckin({ work: 'student', rent: { mode: 'pay', amount: 0 }, bills: { none: 'yes' }, side: 'no' });
      expect(k).toEqual({});
      expect(knownCheckin(null)).toEqual({});
      expect(knownCheckin([1, 2])).toEqual({});
      // Time in the job means nothing for family money.
      expect(knownCheckin({ work: 'family', jobstart: 'gt12' }).jobstart).toBeUndefined();
   });
   it('sign-up apphist: used, why and GScore; what is owed there is appdebt, else 0', () => {
      const debts = { has: 'no', who: [], monthly: null, late: null };
      expect(knownCheckin({ debts, apphist: { used: 'yes', why: 'interest', gscore: 540 } }).app).toEqual({
         used: 'yes',
         total: 0,
         why: 'interest',
         gscore: 540
      });
      expect(knownCheckin({ debts, apphist: { used: 'yes', why: 'no', gscore: null } }).app).toEqual({
         used: 'yes',
         total: 0,
         why: 'no',
         gscore: null
      });
      expect(knownCheckin({ debts, apphist: { used: 'no', why: null, gscore: null } }).app).toEqual({
         used: 'no',
         total: null,
         why: null,
         gscore: null
      });
   });
   it('sign-up appdebt (owes an app now): used is yes; an older one with no GScore leaves it to ask', () => {
      const debts = { has: 'yes', who: ['app'], monthly: 900, late: 'no' };
      const k = knownCheckin({ debts, appdebt: { total: 3000, why: 'limit' } });
      expect(k.app).toEqual({ used: 'yes', total: 3000, why: 'limit' });
      expect(k.app && 'gscore' in k.app).toBe(false);
      expect(CHECKIN_VALID.app(k)).toBe(false);
      // The rich list's "lower interest here" is not ours: why is asked again, the rest is kept.
      expect(knownCheckin({ debts, appdebt: { total: 3000, why: 'lower', gscore: 700 } }).app).toEqual({
         used: 'yes',
         total: 3000,
         why: null,
         gscore: 700
      });
      expect(knownCheckin({ debts, appdebt: { total: 3000, why: 'limit', gscore: null } }).app?.gscore).toBeNull();
   });
   it('a "never used one" next to a lending-app debt is dropped', () => {
      expect(knownCheckin({ debts: { has: 'yes', who: ['app'], monthly: 900, late: 'no' }, app: { used: 'no' } }).app).toBeUndefined();
   });
});

describe('fitCheckin', () => {
   it('drops what the new work does not ask', () => {
      const f = fitCheckin({ ...JOB, work: 'family' });
      expect(f.jobstart).toBeNull();
      expect(f.worktime).toBeNull();
      expect(f.payback).toBe('payday');
      expect(fitCheckin({ ...JOB, work: 'none' }).payback).toBeUndefined();
      expect(fitCheckin({ ...JOB, work: 'none' }).backup).toBeUndefined();
   });
   it('a lending-app debt makes "ever used one" a yes', () => {
      expect(fitCheckin({ ...JOB, app: FAMILY.app }).app?.used).toBe('yes');
   });
});

describe('the screens (draft)', () => {
   it('pre-fill from a whole answer and give it back unchanged, apart from repay and backup', () => {
      const d = draftFrom(JOB);
      expect(d.payback).toBeNull();
      expect(d.backup).toBeNull();
      expect(answersFrom({ ...d, payback: 'payday', backup: 'wait' })).toEqual(JOB);
      expect(answersFrom({ ...draftFrom(FAMILY), payback: 'unsure', backup: 'dunno' })).toEqual(FAMILY);
   });
   it('each screen opens its button only when complete', () => {
      let d = EMPTY_DRAFT;
      expect(screenReady(d, 0)).toBe(false);
      d = changeDraft(d, { work: 'job', jobstart: '4to12', wtype: 'full', days: 5 });
      expect(screenReady(d, 0)).toBe(false);
      d = changeDraft(d, { hours: 12 });
      expect(screenReady(d, 0)).toBe(true);
      d = changeDraft(d, { rentMode: 'pay' });
      expect(screenReady(d, 1)).toBe(false);
      d = changeDraft(d, { rentAmt: '3000', billsNone: true });
      expect(screenReady(d, 1)).toBe(true);
      d = changeDraft(d, { sideHas: 'no' });
      expect(screenReady(d, 2)).toBe(true);
      d = changeDraft(d, { debtsHas: 'no', appUsed: 'yes', appTotal: '0', appWhy: 'rather' });
      expect(screenReady(d, 3)).toBe(false);
      d = changeDraft(d, { gscoreDunno: true });
      expect(screenReady(d, 3)).toBe(true);
      d = changeDraft(d, { payback: 'payday', backup: 'app' });
      expect(screenReady(d, 4)).toBe(true);
      expect(validCheckin(answersFrom(d))).toBe(true);
   });
   it('a GScore box left empty is not "I don\'t know"', () => {
      const d = changeDraft(draftFrom(JOB), { gscore: '' });
      expect(screenReady(d, 3)).toBe(false);
      expect(screenReady(changeDraft(d, { gscore: '1200' }), 3)).toBe(false);
   });
   it('changing work clears the parts that no longer apply', () => {
      let d: MoneyNowDraft = { ...draftFrom(JOB), payback: 'payday', backup: 'wait' };
      d = changeDraft(d, { work: 'none' });
      expect([d.jobstart, d.wtype, d.days, d.hours, d.payback, d.backup]).toEqual([null, null, null, null, null, null]);
      const fam = changeDraft({ ...draftFrom(JOB), payback: 'family' }, { work: 'family' });
      expect(fam.payback).toBeNull();
      expect(changeDraft({ ...draftFrom(JOB), payback: 'side' }, { sideHas: 'no' }).payback).toBeNull();
   });
   it('picking a lending app among the debts answers "ever used one" with yes', () => {
      const d = changeDraft({ ...draftFrom(FAMILY) }, { debtsHas: 'yes', debtsWho: ['app'] });
      expect(d.appUsed).toBe('yes');
   });
});

describe('recheckLines', () => {
   it('five short lines in English and Filipino', () => {
      const en = recheckLines(JOB, 'en');
      expect(en.map((l) => l.key)).toEqual(['work', 'home', 'side', 'owe', 'app']);
      expect(en[0].text).toBe('I have a job · more than a year · Full-time, 6 days, 8 hrs');
      expect(en[1].text).toBe('Rent ₱2,500 (shared) · Water and electricity ₱1,200');
      expect(en[3].text).toBe('₱1,500 a month · A lending app, 5-6 or a private lender · On time');
      expect(en[4].text).toBe('Owe ₱4,000 · GScore 610');
      expect(recheckLines({ ...JOB, worktime: { type: 'part', days: 3, hours: 4 } }, 'en')[0].text).toContain('3 days, 4 hrs or less');
      expect(recheckLines({ ...JOB, worktime: { type: 'part', days: 3, hours: 12 } }, 'fil')[0].text).toContain('12 oras pataas');
      const fil = recheckLines(FAMILY, 'fil');
      expect(fil.map((l) => l.text)).toEqual([
         'May nagpapadala',
         'Walang renta · May ibang nagbabayad ng bills',
         'Wala',
         'Wala',
         'Hindi pa nakagamit'
      ]);
   });
});
