// EVIDENCE sign-up variety (switch evidence_signup): every screen a made-up borrower meets, in order — the cards, the
// steps inside a card (the read recap, the GScore and apps fallbacks), the read-then-ask questions and the "part done"
// screens — and no two in a row with the same scene AND pose. The pictures come from the same functions IntakeFlow
// draws with (src/lib/intake/variety.ts). With the switch off nothing here changes anything.
import { describe, expect, it } from 'vitest';

import { PARTS } from '@/app/screen/intake/copy';
import { BIZ_TABLE, type BizType } from '@/lib/intake/business';
import { type CardId, type IntakeAnswers, type IntakeReads, visibleCards } from '@/lib/intake/cards';
import { exactKindOf, withEvidenceRule } from '@/lib/intake/evidence';
import type { AskKind } from '@/lib/intake/followups';
import { INTAKE_PICTURES, type IntakePicture } from '@/lib/intake/pictures';
import { flowCards, navReducer, PHOTO_GROUP } from '@/lib/intake/ui';
import {
   askPictures,
   BIZ_PHOTO_PICTURES,
   PART_PICTURES,
   partDoneAfter,
   partsOf,
   photoNumberOf,
   type ScreenSub,
   varietyPicture
} from '@/lib/intake/variety';

const file = (card: string) => ({ files: [{ path: `t/intake-${card}-1.jpg`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] });
const read = (card: string, doc_type: string) => ({
   path: `t/intake-${card}-1.jpg`,
   status: 'read',
   readable: true,
   doc_type,
   monthly_php: 16_800,
   period_days: 30,
   currency: 'PHP',
   warnings: []
});

type Path = {
   name: string;
   answers: IntakeAnswers;
   reads: IntakeReads;
   /** The steps inside a card this person meets (in order), and the questions after a card's read. */
   subs?: Partial<Record<CardId, ScreenSub[]>>;
   asks?: Partial<Record<CardId, AskKind[]>>;
   apps?: boolean;
};
type Screen = { what: string; pic: IntakePicture };

/** Every screen of a path, in order, as IntakeFlow shows them (no Back). */
const screensOf = (path: Path): Screen[] => {
   const r = withEvidenceRule(path.reads, true, true, path.apps ?? true);
   const a = path.answers;
   const list = flowCards(a, r);
   const out: Screen[] = [];
   list.forEach((c, i) => {
      if (i > 0) {
         const part = partDoneAfter(list[i - 1].id, a, r);
         if (part) out.push({ what: `part-${part.done}`, pic: PART_PICTURES[part.done] });
      }
      const pic = varietyPicture(c.id, { biztype: a.biztype, exact: c.id === 'proof' ? exactKindOf(a) : null });
      out.push({ what: c.id, pic });
      for (const sub of path.subs?.[c.id] ?? [])
         out.push({ what: `${c.id}:${sub}`, pic: varietyPicture(c.id, { sub, biztype: a.biztype }) });
      const kinds = path.asks?.[c.id] ?? [];
      if (kinds.length) {
         const next = list[i + 1];
         const pics = askPictures(kinds, pic, next ? varietyPicture(next.id, { biztype: a.biztype }) : null);
         kinds.forEach((k, j) => out.push({ what: `${c.id}:ask:${k}`, pic: pics[j] }));
      }
   });
   return out;
};
const repeats = (screens: Screen[]) =>
   screens
      .slice(1)
      .map((s, i) => [screens[i], s] as const)
      .filter(([x, y]) => x.pic.scene === y.pic.scene && x.pic.pose === y.pic.pose)
      .map(([x, y]) => `${x.what} → ${y.what} (${y.pic.scene} ${y.pic.pose})`);

// Made-up Ana Reyes: a job, paid into GCash, GScore blocked (photo, then the call), her GCash history read with two
// questions, the apps recording sent as screenshots, then in the call.
const EMPLOYEE_GCASH: Path = {
   name: 'employee on GCash',
   answers: {
      work: 'job',
      payday: 'd1530',
      worktime: { type: 'full', days: 5 },
      jobstart: 'gt12',
      band: 'b14',
      lands: 'gcash',
      gcredit: 'yes',
      gscore: { status: 'call' },
      side: { has: 'no', from: [], amount: null },
      proof: file('proof'),
      debts: { has: 'yes', who: ['app'], monthly: 1500, late: 'no' },
      appdebt: { total: 4000, why: 'limit' },
      purpose: { v: 'bills' },
      payback: 'payday',
      backup: 'wait',
      apps: { status: 'call' }
   } as IntakeAnswers,
   reads: { proof: read('proof', 'gcash_history') } as IntakeReads,
   subs: { gscore: ['photo', 'call'], proof: ['seen'], apps: ['shots', 'call'] },
   asks: { proof: ['sender', 'cash_in'] }
};
// Made-up Liza Cruz: sells cooked food, paid in cash, no permit; a sales screenshot read; the four food photos, the
// two food questions, the cash notebook, then the apps recording.
const FOOD_CASH: Path = {
   name: 'food seller on cash',
   answers: {
      work: 'sell',
      sales: 30_000,
      jobstart: '4to12',
      band: 'b10',
      lands: 'cash',
      side: { has: 'no', from: [], amount: null },
      biztype: 'food',
      permit: 'none',
      proof: file('proof'),
      rent: { mode: 'share', amount: 1500 },
      bills: { none: false, amount: 900 },
      late: { v: 'no', amount: null },
      debts: { has: 'no', who: [], monthly: null, late: null },
      bill: file('bill'),
      purpose: { v: 'stock' },
      payback: 'payday',
      backup: 'wait',
      biz0: { type: 'food', status: 'read' },
      biz1: { type: 'food', status: 'read' },
      biz2: { type: 'food', status: 'call' },
      biz3: { type: 'food', status: 'read' },
      bizq0: { type: 'food', n: 40 },
      bizq1: { type: 'food', v: 'daily' },
      bizc: { type: 'food', status: 'read' },
      apps: { status: 'read' }
   } as IntakeAnswers,
   reads: { proof: read('proof', 'other') } as IntakeReads,
   subs: { proof: ['seen'] }
};
// Made-up Joy Ramos: sells online, paid into Maya, a DTI permit; her Maya history read with a sender question.
const ONLINE_MAYA: Path = {
   name: 'online seller on Maya',
   answers: {
      work: 'sell',
      sales: 45_000,
      jobstart: 'gt12',
      band: 'b14',
      lands: 'maya',
      side: { has: 'no', from: [], amount: null },
      biztype: 'online',
      permit: 'dti',
      proof: file('proof'),
      debts: { has: 'no', who: [], monthly: null, late: null },
      purpose: { v: 'stock' },
      payback: 'payday',
      biz0: { type: 'online', status: 'read' },
      biz1: { type: 'online', status: 'read' },
      biz2: { type: 'online', status: 'read' },
      bizq0: { type: 'online', n: 9000 },
      bizp: { type: 'online', status: 'read' },
      apps: { status: 'read' }
   } as IntakeAnswers,
   reads: { proof: read('proof', 'maya_history') } as IntakeReads,
   subs: { proof: ['seen'] },
   asks: { proof: ['sender'] }
};
// Made-up Ben Garcia: a job paid in cash, a payslip with loan deductions and one lump, then the debts card (its piggy
// bank must not follow a piggy-bank question).
const EMPLOYEE_PAYSLIP: Path = {
   name: 'employee with a payslip and deductions',
   answers: {
      work: 'job',
      payday: 'week',
      worktime: { type: 'part', days: 3 },
      jobstart: 'lt4',
      band: 'b14',
      lands: 'cash',
      side: { has: 'no', from: [], amount: null },
      proof: file('proof'),
      debts: { has: 'no', who: [], monthly: null, late: null },
      purpose: { v: 'food' },
      payback: 'payday'
   } as IntakeAnswers,
   reads: { proof: read('proof', 'payslip') } as IntakeReads,
   subs: { proof: ['half', 'seen'] },
   asks: { proof: ['deduct', 'deduct', 'lump'] },
   apps: false
};
const PATHS = [EMPLOYEE_GCASH, FOOD_CASH, ONLINE_MAYA, EMPLOYEE_PAYSLIP];

describe('sign-up variety: no two screens in a row look the same (switch on)', () => {
   for (const path of PATHS)
      it(path.name, () => {
         const screens = screensOf(path);
         expect(screens.length).toBeGreaterThan(8);
         expect(repeats(screens)).toEqual([]);
      });

   it('every kind of business, with a permit photo and the cash notebook', () => {
      for (const type of Object.keys(BIZ_TABLE) as BizType[]) {
         const n = BIZ_TABLE[type].photos.length;
         const asks = BIZ_TABLE[type].asks;
         const answers = {
            ...FOOD_CASH.answers,
            biztype: type,
            permit: 'dti',
            bizp: { type, status: 'read' },
            ...Object.fromEntries(['biz0', 'biz1', 'biz2', 'biz3'].slice(0, n).map((c) => [c, { type, status: 'read' }])),
            ...(asks[0] ? { bizq0: { type, ...(asks[0].kind === 'tap' ? { v: asks[0].options?.[0]?.id } : { n: 5 }) } } : {}),
            ...(asks[1] ? { bizq1: { type, ...(asks[1].kind === 'tap' ? { v: asks[1].options?.[0]?.id } : { n: 5 }) } } : {})
         } as IntakeAnswers;
         for (const id of ['biz0', 'biz1', 'biz2', 'biz3'].slice(0, n))
            expect(flowCards(answers, withEvidenceRule({}, true, true, true)).map((c) => c.id)).toContain(id);
         expect(repeats(screensOf({ ...FOOD_CASH, name: type, answers })), type).toEqual([]);
         // Every photo has its own picture (a client-only table: the business table stays mirrored with the server).
         for (const ph of BIZ_TABLE[type].photos) expect(BIZ_PHOTO_PICTURES[ph.id], ph.id).toBeTruthy();
      }
   });

   it('the follow-up questions never repeat the screen after them', () => {
      const debts = varietyPicture('debts');
      const pics = askPictures(['deduct', 'deduct', 'deduct'], null, debts);
      expect(pics.map((x) => x.pose)).toEqual(['h-piggy', 'h-note', 'h-think']);
      expect(askPictures(['deduct'], null, debts)[0].pose).not.toBe(debts.pose);
   });

   it('the brief’s pictures: GScore, where pay lands and the GCash history no longer all hold the phone; the apps recording at the bay', () => {
      expect(new Set([varietyPicture('gscore').pose, varietyPicture('lands').pose, varietyPicture('gcash').pose]).size).toBe(3);
      expect(varietyPicture('apps')).toEqual({ scene: 'bay', pose: 'h-apps' });
      expect(varietyPicture('proof', { sub: 'seen' })).toEqual({ scene: 'home', pose: 'h-read' });
      expect(varietyPicture('proof', { sub: 'half' })).toEqual({ scene: 'lantern', pose: 'h-paper' });
      expect(varietyPicture('biz0', { biztype: 'food' })).toEqual({ scene: 'earn', pose: 'h-list' });
      expect(varietyPicture('biz1', { biztype: 'food' })).toEqual({ scene: 'home', pose: 'h-camera' });
      expect(PART_PICTURES[1]).toEqual({ scene: 'fiesta', pose: 'h-clap' });
      expect(PART_PICTURES[2]).toEqual({ scene: 'fiesta', pose: 'h-thanks' });
   });
});

describe('sign-up parts (switch on)', () => {
   it('three parts for the food seller: the quick taps, the papers, then the four photos', () => {
      const r = withEvidenceRule(FOOD_CASH.reads, true, true, true);
      const list = flowCards(FOOD_CASH.answers, r);
      const ids = list.map((c) => c.id);
      // The photo group is last, in the table's order; the kind of business, its plain questions and the permit stay
      // with the taps.
      expect(ids.slice(-6)).toEqual(['biz0', 'biz1', 'biz2', 'biz3', 'bizc', 'apps']);
      expect(ids.slice(ids.indexOf('biztype'), ids.indexOf('biztype') + 4)).toEqual(['biztype', 'bizq0', 'bizq1', 'permit']);
      expect(ids.indexOf('permit')).toBeLessThan(ids.indexOf('proof'));
      const parts = partsOf(list, FOOD_CASH.answers);
      expect(parts[ids.indexOf('proof')]).toBe('papers');
      expect(parts[ids.indexOf('rent')]).toBe('papers'); // a part never goes back
      const shown = screensOf(FOOD_CASH).map((s) => s.what);
      expect(shown.filter((w) => w.startsWith('part-'))).toEqual(['part-1', 'part-2']);
      expect(shown[shown.indexOf('part-1') + 1]).toBe('proof');
      expect(shown[shown.indexOf('part-2') + 1]).toBe('biz0');
      const at2 = partDoneAfter('backup', FOOD_CASH.answers, r);
      expect(at2).toEqual({ done: 2, parts: ['about', 'papers', 'photos'], next: 'photos', photos: 4, video: false });
      expect(partDoneAfter('permit', FOOD_CASH.answers, r)).toMatchObject({ done: 1, next: 'papers' });
      expect(partDoneAfter('rent', FOOD_CASH.answers, r)).toBeNull();
   });

   it('no photos and no recording: two parts ("Part 1 of 2"), and nothing after the papers', () => {
      const r = withEvidenceRule(EMPLOYEE_PAYSLIP.reads, true, false, false);
      const list = flowCards(EMPLOYEE_PAYSLIP.answers, r);
      expect(partsOf(list, EMPLOYEE_PAYSLIP.answers)).not.toContain('photos');
      expect(partDoneAfter('side', EMPLOYEE_PAYSLIP.answers, r)).toEqual({
         done: 1,
         parts: ['about', 'papers'],
         next: 'papers',
         photos: 0,
         video: false
      });
      expect(partDoneAfter(list[list.length - 1].id, EMPLOYEE_PAYSLIP.answers, r)).toBeNull();
   });

   it('a question about a figure read from the photos goes after them; a plain one stays with the taps', () => {
      const r = withEvidenceRule(ONLINE_MAYA.reads, true, true, true);
      const ids = flowCards(ONLINE_MAYA.answers, r).map((c) => c.id);
      expect(ids.slice(-6)).toEqual(['biz0', 'biz1', 'biz2', 'bizq0', 'bizp', 'apps']);
   });

   it('the GScore screenshot stays in "About you": the number of parts never changes while they answer it', () => {
      // Made-up seller, pay lands in GCash, GScore blocked: mid-flow (no kind of business yet), the apps recording off.
      const answers = { work: 'sell', sales: 20_000, jobstart: 'gt12', band: 'b10', lands: 'gcash', gcredit: 'yes' } as IntakeAnswers;
      const r = withEvidenceRule({}, true, true, false);
      const list = flowCards(answers, r);
      expect(list.map((c) => c.id)).toContain('gscore');
      expect(partDoneAfter('gcredit', answers, r)).toBeNull();
      expect(partsOf(list, answers)[list.findIndex((c) => c.id === 'gscore')]).toBe('about');
      expect(partsOf(list, answers)[list.findIndex((c) => c.id === 'proof')]).toBe('papers');
   });

   it('the part screens use no banned word, in either language', () => {
      const BANNED = /gambl|sugal|betting|desperate|lying|loan shark|wallet|pitaka|score|tier|rejected/i;
      const lines = [
         ...Object.values(PARTS.names),
         PARTS.done(1, 3),
         PARTS.quick,
         PARTS.onlyPhotos,
         PARTS.onlyVideo,
         PARTS.onlyRecording,
         PARTS.nextRecording,
         PARTS.nextPapers,
         PARTS.nextPhotos(1),
         PARTS.nextPhotos(4),
         PARTS.nextVideo,
         PARTS.photoOf(1, 4)
      ];
      for (const l of lines)
         for (const lang of ['en', 'fil'] as const) {
            expect(l[lang], JSON.stringify(l)).toBeTruthy();
            expect(l[lang]).not.toMatch(BANNED);
         }
   });

   it('the apps recording alone: the photos part is a short video', () => {
      const r = withEvidenceRule(EMPLOYEE_GCASH.reads, true, false, true);
      expect(partDoneAfter('backup', EMPLOYEE_GCASH.answers, r)).toMatchObject({ done: 2, next: 'photos', photos: 0, video: false });
   });

   it('"Photo 1 of 4": the kind of business’s photos only (no permit photo, no cash notebook, no video)', () => {
      expect(photoNumberOf('biz0', 'food')).toEqual({ i: 1, n: 4 });
      expect(photoNumberOf('biz3', 'food')).toEqual({ i: 4, n: 4 });
      expect(photoNumberOf('biz1', 'sari')).toEqual({ i: 2, n: 3 });
      expect(photoNumberOf('bizp', 'food')).toBeNull();
      expect(photoNumberOf('bizc', 'food')).toBeNull();
      expect(photoNumberOf('biz0', 'other')).toBeNull();
   });

   it('the part screen is never a card: the trail holds card ids only, so Back goes to the card before it', () => {
      const r = withEvidenceRule(FOOD_CASH.reads, true, true, true);
      const nav = navReducer({ trail: [], done: false }, { type: 'resume', answers: { ...FOOD_CASH.answers, biz0: undefined }, reads: r });
      expect(nav.trail[nav.trail.length - 1]).toBe('biz0');
      expect(nav.trail).not.toContain('part-2' as CardId);
      expect(navReducer(nav, { type: 'back' }).trail.slice(-1)).toEqual(['backup']);
   });
});

describe('switch off: nothing changes', () => {
   it('the order, the parts and the pictures are today’s', () => {
      for (const path of PATHS) {
         const a = path.answers;
         expect(flowCards(a, path.reads)).toEqual(visibleCards(a, path.reads));
         for (const c of visibleCards(a, path.reads)) expect(partDoneAfter(c.id, a, path.reads)).toBeNull();
      }
      // The switch-off table is untouched: the photo group's switch-off pictures are as they were.
      expect(PHOTO_GROUP.map((c) => INTAKE_PICTURES[c].pose)).toEqual([
         'h-camera',
         'h-camera',
         'h-camera',
         'h-camera',
         'h-income',
         'h-think',
         'h-camera',
         'h-note',
         'h-phone'
      ]);
      expect(INTAKE_PICTURES.gcash).toEqual({ scene: 'steps', pose: 'h-phone' });
   });
});
