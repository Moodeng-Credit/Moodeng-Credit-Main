// Evidence business branch (switch evidence_business, phase 3a). Off: the sign-up evidence cards and the end are exactly
// as on the base commit (fixtures/evidence-signup-on.json was captured at c8be1e743, before this branch, for the made-up
// borrowers in evidenceSignupFixtures.ts with evidence_signup on). On: the business cards sit after "Any other money
// coming in?", come from the one table, and never move the end.
import { createElement as h } from 'react';

import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { BIZ, bizFigureOf, CARD_COPY, cardTitle } from '@/app/screen/intake/copy';
import IntakeCard from '@/app/screen/intake/IntakeCard';
import {
   BIZ_MAX_NUMBER,
   BIZ_MAX_PESO,
   BIZ_OTHER,
   BIZ_TABLE,
   BIZ_TYPE_IDS,
   BIZ_TYPES,
   bizAnswerOk,
   bizNotes,
   CASH_PHOTO,
   MAX_BIZ_ASKS,
   MAX_BIZ_PHOTOS,
   middlePrice,
   PERMIT_OPTIONS,
   PERMIT_PHOTO,
   PERMIT_TITLE,
   Q_BIZ_TITLE
} from '@/lib/intake/business';
import {
   BUSINESS_CARD_IDS,
   EVIDENCE_CARD_IDS,
   type IntakeAnswers,
   type IntakeRead,
   type IntakeReads,
   isBusinessCard,
   isCardId,
   visibleCards
} from '@/lib/intake/cards';
import { evaluateIntake } from '@/lib/intake/evaluate';
import { businessRowOf, withEvidenceRule, withoutEvidence } from '@/lib/intake/evidence';
import { BORROWERS } from '@/test/evidenceSignupFixtures';

import * as bizRead from '../../supabase/functions/_shared/bizRead';
import * as srvCards from '../../supabase/functions/_shared/intakeCards';
import * as srvEval from '../../supabase/functions/_shared/intakeEvaluate';

type Baseline = { name: string; evidence: IntakeAnswers; cards: string[]; result: unknown };
const SIGNUP_ON = JSON.parse(readFileSync('src/test/fixtures/evidence-signup-on.json', 'utf8')) as Baseline[];
const EXTRAS: IntakeAnswers[] = [
   {},
   { jobstart: 'gt12', lands: 'cash' },
   { jobstart: 'lt4', lands: 'gcash', gcredit: 'yes', gscore: { status: 'cant' } }
];
const ids = (a: IntakeAnswers, r: IntakeReads) => visibleCards(a, r).map((c) => c.id);
const json = (x: unknown) => JSON.parse(JSON.stringify(x)) as unknown;
const SIGNUP = (r: IntakeReads) => withEvidenceRule(r, true);
const BIZ_ON = (r: IntakeReads) => withEvidenceRule(r, true, true);
const STRAY: IntakeAnswers = {
   biztype: 'food',
   biz0: { type: 'food', status: 'read' },
   bizq0: { type: 'food', n: 40 },
   permit: 'dti',
   bizp: { type: 'food', status: 'call' },
   bizc: { type: 'food', status: 'skip' }
};
const SELLER: IntakeAnswers = { work: 'sell', sales: 30_000, band: 'b10', side: { has: 'no', from: [], amount: null } };

describe('business switch off: evidence_signup on behaves exactly as before', () => {
   it('the fixture covers every made-up borrower with three sets of evidence answers', () => {
      expect(SIGNUP_ON.length).toBe(BORROWERS.length * EXTRAS.length);
   });
   for (const [i, b] of BORROWERS.entries())
      for (const [k, extra] of EXTRAS.entries()) {
         const base = SIGNUP_ON[i * EXTRAS.length + k];
         it(`${base.name}: the same cards and end on the phone and the server, with or without stray business answers`, () => {
            expect(base.name).toBe(`${b.name} #${k}`);
            expect(base.evidence).toEqual(extra);
            const a = { ...b.a, ...extra };
            for (const answers of [a, { ...a, ...STRAY }]) {
               expect(ids(answers, SIGNUP(b.r))).toEqual(base.cards);
               expect(srvCards.visibleCards(answers, SIGNUP(b.r)).map((c) => c.id)).toEqual(base.cards);
               expect(json(evaluateIntake(answers, SIGNUP(b.r)))).toEqual(base.result);
               expect(json(srvEval.evaluateIntake(answers, SIGNUP(b.r)))).toEqual(base.result);
               // The business switch without the sign-up one is nothing either.
               expect(withEvidenceRule(b.r, false, true)).toBe(b.r);
            }
         });
      }
   it('the rule object is the same as before when the business switch is off', () => {
      const r: IntakeReads = { rules: { history30: true } };
      expect(withEvidenceRule(r, true)).toEqual({ rules: { history30: true, evidence: true } });
      expect(withEvidenceRule(r, true, false)).toEqual({ rules: { history30: true, evidence: true } });
      expect(withEvidenceRule(r, true, true)).toEqual({ rules: { history30: true, evidence: true, business: true } });
   });
});

describe('business switch on: where the cards go, the end never moves', () => {
   it('a seller: Q-BIZ after "Any other money coming in?", then the photos, the questions, the permit', () => {
      const before = ids(SELLER, SIGNUP({}));
      const on = ids(SELLER, BIZ_ON({}));
      const at = on.indexOf('biztype');
      expect(on[at - 1]).toBe('side');
      expect(on.filter((c) => c !== 'biztype')).toEqual(before);
      expect(ids({ ...SELLER, biztype: 'food' }, BIZ_ON({})).slice(at, at + 8)).toEqual([
         'biztype',
         'biz0',
         'biz1',
         'biz2',
         'biz3',
         'bizq0',
         'bizq1',
         'permit'
      ]);
      expect(ids({ ...SELLER, biztype: 'online' }, BIZ_ON({})).slice(at, at + 6)).toEqual([
         'biztype',
         'biz0',
         'biz1',
         'biz2',
         'bizq0',
         'permit'
      ]);
      expect(ids({ ...SELLER, biztype: 'other' }, BIZ_ON({})).slice(at, at + 3)).toEqual(['biztype', 'biz0', 'permit']);
   });
   it('the permit photo unless "None"; the sales notebook when pay lands in cash', () => {
      const a: IntakeAnswers = { ...SELLER, biztype: 'stall' };
      expect(ids({ ...a, permit: 'none' }, BIZ_ON({}))).not.toContain('bizp');
      expect(ids({ ...a, permit: 'barangay' }, BIZ_ON({}))).toContain('bizp');
      expect(ids({ ...a, lands: 'gcash' }, BIZ_ON({}))).not.toContain('bizc');
      expect(ids({ ...a, lands: 'cash' }, BIZ_ON({}))).toContain('bizc');
   });
   it('who gets it: sellers, and side income from selling, rides or something else; not family money, not "Not yet"', () => {
      const job: IntakeAnswers = { work: 'job', payday: 'd1530', worktime: { type: 'full', days: 5 }, band: 'b14' };
      expect(ids({ ...job, side: { has: 'yes', from: ['sell'], amount: 2000 } }, BIZ_ON({}))).toContain('biztype');
      expect(ids({ ...job, side: { has: 'yes', from: ['ride'], amount: 2000 } }, BIZ_ON({}))).toContain('biztype');
      expect(ids({ ...job, side: { has: 'yes', from: ['family'], amount: 2000 } }, BIZ_ON({}))).not.toContain('biztype');
      expect(ids({ ...job, side: { has: 'no', from: [], amount: null } }, BIZ_ON({}))).not.toContain('biztype');
      expect(ids({ work: 'sell' }, BIZ_ON({}))).not.toContain('biztype'); // the band first
      expect(ids({ work: 'student' }, BIZ_ON({}))).toEqual(['work']);
   });
   it('Q-START is not asked twice (once, before the band)', () => {
      const on = ids({ ...SELLER, biztype: 'food' }, BIZ_ON({}));
      expect(on.filter((c) => c === 'jobstart')).toEqual(['jobstart']);
      expect(on.indexOf('jobstart')).toBeLessThan(on.indexOf('band'));
   });
   it('the end never moves, phone and server, answered or not', () => {
      for (const [i, b] of BORROWERS.entries()) {
         const base = SIGNUP_ON[i * EXTRAS.length];
         for (const extra of [{}, STRAY, { ...STRAY, biztype: 'online' as const, bizq0: { type: 'online' as const, n: 999_999 } }]) {
            const a = { ...b.a, ...extra };
            expect(json(evaluateIntake(a, BIZ_ON(b.r))), b.name).toEqual(base.result);
            expect(json(srvEval.evaluateIntake(a, BIZ_ON(b.r))), b.name).toEqual(base.result);
            expect(srvCards.visibleCards(a, BIZ_ON(b.r)).map((c) => c.id)).toEqual(ids(a, BIZ_ON(b.r)));
         }
      }
   });
   it('readable business photo reads, even with fake-photo lines, never move the end (phone and server)', () => {
      const bizReads = (r: IntakeReads): IntakeReads => {
         const out = { ...BIZ_ON(r) } as Record<string, unknown>;
         for (const card of ['biz0', 'biz1', 'bizp', 'bizc'])
            out[card] = {
               ...bizRead.bizIntakeRead(`t/intake-${card}-1.jpg`, 'menu', {
                  matches_ask: true,
                  what_it_shows: 'Menu',
                  numbers: { prices: [60] }
               }),
               // Older saved reads might carry lines: still nothing moves.
               warnings: ['Made with an AI picture app: Midjourney', 'The same photo file was sent by another person']
            };
         return out as IntakeReads;
      };
      for (const [i, b] of BORROWERS.entries()) {
         const base = SIGNUP_ON[i * EXTRAS.length];
         const a = { ...b.a, ...STRAY };
         expect(json(evaluateIntake(a, bizReads(b.r))), b.name).toEqual(base.result);
         expect(json(srvEval.evaluateIntake(a, bizReads(b.r))), b.name).toEqual(base.result);
      }
   });
   it('the business cards are evidence cards, never in the database whitelist or the saved answers', () => {
      for (const id of BUSINESS_CARD_IDS) {
         expect(EVIDENCE_CARD_IDS).toContain(id);
         expect(isBusinessCard(id)).toBe(true);
         expect(isCardId(id)).toBe(false);
         expect(srvCards.isCardId(id)).toBe(false);
      }
      const read = { path: 't/intake-biz0-1.jpg', status: 'read', readable: true } as IntakeRead;
      const out = withoutEvidence({ ...SELLER, ...STRAY }, BIZ_ON({ biz0: read, bizc: read }));
      expect(out.answers).toEqual(SELLER);
      expect(out.reads).toEqual({});
   });
   it('only these values answer a card', () => {
      const a: IntakeAnswers = { ...SELLER, biztype: 'farm', permit: 'dti' };
      const card = (id: string) => visibleCards(a, BIZ_ON({})).find((c) => c.id === id)!;
      expect(card('biztype').valid('casino', a)).toBe(false);
      expect(card('biz0').valid({ type: 'farm', status: 'read' }, a)).toBe(true);
      expect(card('biz0').valid({ type: 'food', status: 'read' }, a)).toBe(false);
      expect(card('biz0').valid({ type: 'farm', status: 'read', score: 1 }, a)).toBe(false);
      expect(card('bizq1').valid({ type: 'farm', v: 'other', text: 'Odd jobs' }, a)).toBe(true);
      expect(card('bizq1').valid({ type: 'farm', v: 'other', text: '' }, a)).toBe(false);
      expect(card('bizq0').valid({ type: 'farm', v: 'other', text: 'Soon' }, a)).toBe(false);
      expect(card('permit').valid('bir', a)).toBe(false);
      expect(card('bizp').valid({ type: 'farm', status: 'call' }, a)).toBe(true);
   });
});

describe('the one table', () => {
   it('8 kinds of business, up to 4 photos and 2 questions each, every photo with a hint', () => {
      expect(BIZ_TYPES.map((x) => x.label.en)).toEqual([
         'Food',
         'Sari-sari store',
         'Market or street stall',
         'Online selling',
         'Rides or delivery',
         'Services',
         'Farming or fishing',
         'Something else'
      ]);
      for (const type of BIZ_TYPE_IDS) {
         const row = BIZ_TABLE[type];
         expect(row.photos.length, type).toBeGreaterThan(0);
         expect(row.photos.length, type).toBeLessThanOrEqual(MAX_BIZ_PHOTOS);
         expect(row.asks.length, type).toBeLessThanOrEqual(MAX_BIZ_ASKS);
         for (const p of row.photos) {
            expect(p.hint.en.length, p.id).toBeGreaterThan(0);
            expect(p.how === 'video' || p.look.length > 0, p.id).toBe(true);
         }
      }
      expect(BIZ_TABLE.other.photos.map((p) => p.how)).toEqual(['video']);
      expect(BIZ_TABLE.online.asks[0].figure?.title.en).toBe('**{orders}** in orders this month. How much do you **keep** after cost?');
      expect(BIZ_TABLE.online.asks[0].title.en).toBe('How much do you **keep** after cost in a month?');
      expect(PERMIT_OPTIONS.map((x) => x.label.en)).toEqual(['Barangay', 'DTI', 'Mayor’s', 'None']);
      expect(PERMIT_PHOTO.title.en).toBe('Take a photo of it.');
      expect(CASH_PHOTO.title.en).toBe('Take a photo of your **sales notebook or receipts**');
   });
   it('the database keeps the same questions and photo counts (migration 20261207160000)', () => {
      const sql = readFileSync('supabase/migrations/20261207160000_evidence_business.sql', 'utf8');
      const asks = sql.slice(sql.indexOf('-- BUSINESS ASKS'), sql.indexOf('-- END BUSINESS ASKS'));
      const rows = [...asks.matchAll(/\('(\w+)', '(\w+)', '(\w+)', (?:array\[([^\]]*)\]|null::text\[\]), (true|false)\)/g)].map((m) => ({
         type: m[1],
         id: m[2],
         kind: m[3],
         options: m[4] ? m[4].split(',').map((x) => x.trim().replace(/'/g, '')) : null,
         other: m[5] === 'true'
      }));
      const fromTable = BIZ_TYPE_IDS.flatMap((type) =>
         BIZ_TABLE[type].asks.map((q) => ({
            type,
            id: q.id,
            kind: q.kind,
            options: q.options ? q.options.map((o) => o.id) : null,
            other: Boolean(q.other)
         }))
      );
      expect(rows).toEqual(fromTable);
      const photos = sql.slice(sql.indexOf('-- BUSINESS PHOTOS'), sql.indexOf('-- END BUSINESS PHOTOS'));
      const counts = Object.fromEntries([...photos.matchAll(/\('(\w+)', (\d)\)/g)].map((m) => [m[1], Number(m[2])]));
      expect(counts).toEqual(Object.fromEntries(BIZ_TYPE_IDS.map((t) => [t, BIZ_TABLE[t].photos.length])));
      expect(sql).toContain(`${BIZ_MAX_NUMBER}`.replace('_', ''));
      expect(sql).toContain(`${BIZ_MAX_PESO}`);
   });
   it('the answers the phone takes are the ones the database takes', () => {
      const plates = BIZ_TABLE.food.asks[0];
      expect(bizAnswerOk(plates, { n: 40 })).toBe(true);
      expect(bizAnswerOk(plates, { n: 4.5 })).toBe(false);
      expect(bizAnswerOk(plates, { n: BIZ_MAX_NUMBER + 1 })).toBe(false);
      const between = BIZ_TABLE.farm.asks[1];
      expect(bizAnswerOk(between, { v: BIZ_OTHER.id, text: 'x'.repeat(80) })).toBe(true);
      expect(bizAnswerOk(between, { v: BIZ_OTHER.id, text: 'x'.repeat(81) })).toBe(false);
      expect(bizAnswerOk(between, { v: 'savings', text: 'x' })).toBe(false);
   });
});

describe('what is recorded', () => {
   const a: IntakeAnswers = { ...SELLER, biztype: 'farm' };
   it('each answer maps to the key and shape public.evidence_business_save takes', () => {
      expect(businessRowOf('biztype', 'farm', a)).toEqual({ key: 'business:type', value: { type: 'farm' } });
      expect(businessRowOf('permit', 'none', a)).toEqual({ key: 'business:permit', value: { permit: 'none' } });
      expect(businessRowOf('bizq0', { type: 'farm', v: 'later' }, a)).toEqual({ key: 'business:ask:harvest', value: { v: 'later' } });
      expect(businessRowOf('bizq1', { type: 'farm', v: 'other', text: 'Odd jobs' }, a)).toEqual({
         key: 'business:ask:between',
         value: { v: 'other', text: 'Odd jobs' }
      });
      expect(businessRowOf('bizq0', { type: 'food', n: 40 }, { ...a, biztype: 'food' })).toEqual({
         key: 'business:ask:plates',
         value: { n: 40 }
      });
      expect(businessRowOf('biz1', { type: 'farm', status: 'skip' }, a)).toEqual({ key: 'business:call:1', value: { status: 'skip' } });
      expect(businessRowOf('bizc', { type: 'farm', status: 'call' }, a)).toEqual({ key: 'business:call:cash', value: { status: 'cant' } });
   });
   it('a photo that was read is never written from the phone', () => {
      expect(businessRowOf('biz0', { type: 'farm', status: 'read' }, a)).toBeNull();
      expect(businessRowOf('biz0', { type: 'farm', status: 'sent' }, a)).toBeNull();
   });
});

describe('the words', () => {
   const BANNED = /gambl|sugal|desperate|lying|loan shark|wallet|pitaka|score|tier|rejected/i;
   const all: string[] = [];
   const add = (x: unknown): void => {
      if (typeof x === 'string') all.push(x);
      else if (Array.isArray(x)) x.forEach(add);
      else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) if (k !== 'look' && k !== 'numbers') add(v);
   };
   add([BIZ_TYPES, BIZ_TABLE, PERMIT_OPTIONS, PERMIT_TITLE, PERMIT_PHOTO, CASH_PHOTO, Q_BIZ_TITLE, BIZ_OTHER, BIZ]);
   for (const id of BUSINESS_CARD_IDS) add(CARD_COPY[id]);
   it('English and Filipino for every borrower line', () => {
      expect(all.length).toBeGreaterThan(100);
      for (const id of BUSINESS_CARD_IDS) expect(CARD_COPY[id].title.fil.length, id).toBeGreaterThan(0);
   });
   it('never a banned word', () => {
      for (const s of all) expect(s, s).not.toMatch(BANNED);
   });
   it('every Filipino line is marked for a native check', () => {
      const src = readFileSync('src/lib/intake/business.ts', 'utf8');
      // Every line that carries Filipino words (t(…) / o(…) with a second string) is marked.
      for (const line of src.split('\n')) {
         if (
            /^\s*(o\('|.*\bt\(')/.test(line) &&
            /',\s*'/.test(line) &&
            !line.includes('FIL: native check') &&
            !/const (t|o|TAKE) =/.test(line)
         )
            expect(line, 'unmarked Filipino').toContain('FIL: native check');
      }
      expect(src.match(/FIL: native check/g)?.length ?? 0).toBeGreaterThanOrEqual(80);
      const copy = readFileSync('src/app/screen/intake/copy.ts', 'utf8');
      const block = copy.slice(copy.indexOf('export const BIZ = {'), copy.indexOf('export const bizFigureOf'));
      expect(block.match(/FIL: native check/g)?.length).toBe(6);
   });
});

describe('titles from the table', () => {
   const read = (photo: string, numbers: Record<string, unknown>, matches = true): IntakeRead =>
      ({
         path: 'p',
         status: 'read',
         readable: true,
         doc_type: 'business',
         monthly_php: null,
         period_days: null,
         currency: null,
         warnings: [],
         biz: { photo, matches_ask: matches, what_it_shows: null, numbers }
      }) as IntakeRead;
   const a: IntakeAnswers = { ...SELLER, biztype: 'online' };
   it('a photo card says the table’s action for their kind of business', () => {
      expect(cardTitle('biz0', { ...SELLER, biztype: 'food' }, 'en')).toBe('Take a photo of your **menu with prices**');
      expect(cardTitle('biz0', a, 'en')).toBe('Screenshot your **seller dashboard**');
      expect(cardTitle('biztype', a, 'en')).toBe('What kind of **business**?');
      expect(cardTitle('bizp', a, 'en')).toBe('Take a photo of it.');
   });
   it('online selling: the orders figure the photo reader found, else the question without it', () => {
      expect(cardTitle('bizq0', a, 'en', BIZ_ON({}))).toBe('How much do you **keep** after cost in a month?');
      expect(cardTitle('bizq0', a, 'en', BIZ_ON({ biz0: read('dashboard', { orders_total: 18_500 }) }))).toBe(
         '**₱18,500** in orders this month. How much do you **keep** after cost?'
      );
      expect(bizFigureOf('bizq0', a, { biz1: read('orders', { orders_total: 9_000 }) })).toBe(9_000);
      expect(bizFigureOf('bizq0', a, { biz0: read('dashboard', { orders_total: 18_500 }, false) })).toBeNull();
      expect(bizFigureOf('bizq0', { ...a, biztype: 'food' }, { biz0: read('dashboard', { orders_total: 18_500 }) })).toBeNull();
   });
});

describe('the cards draw', () => {
   const noop = () => undefined;
   const card = (c: string, answers: IntakeAnswers, evidence?: Parameters<typeof IntakeCard>[0]['evidence']) =>
      renderToStaticMarkup(
         h(IntakeCard, {
            answers,
            card: c as never,
            lang: 'en',
            onCommit: noop,
            onSkipUpload: noop,
            onUpload: noop,
            uploadError: null,
            uploadState: 'idle',
            evidence
         })
      );
   const parts = { onBizFiles: noop, onBizSkip: noop };
   it('Q-BIZ: eight taps', () => {
      expect(card('biztype', SELLER).match(/role="radio"/g)?.length).toBe(8);
   });
   it('a photo card: the drawn example and its tip, one button, one link; the camera for a photo, the gallery for a screenshot', () => {
      const menu = card('biz0', { ...SELLER, biztype: 'food' }, parts);
      expect(menu).toContain('The <strong>whole menu</strong>, prices easy to read.');
      expect(menu).toContain('data-drawing="menu"');
      expect(menu).toContain('>Example<');
      expect(menu).toContain('Take photo');
      expect(menu).toContain('I can’t');
      expect(menu).toContain('capture="environment"');
      const dash = card('biz0', { ...SELLER, biztype: 'online' }, parts);
      expect(dash).toContain('Send screenshot');
      expect(dash).not.toContain('capture=');
      expect(card('biz2', { ...SELLER, biztype: 'sari' }, parts)).toContain('I don’t keep one');
      const video = card('biz0', { ...SELLER, biztype: 'other' }, parts);
      expect(video).toContain('Record');
      expect(video).not.toContain('data-drawing');
      expect(video).toContain('accept="video/mp4,video/webm,video/quicktime"');
   });
   it('a question: taps, or a box (₱ only for pesos)', () => {
      expect(card('bizq1', { ...SELLER, biztype: 'farm' })).toContain('Something else');
      expect(card('bizq0', { ...SELLER, biztype: 'food' })).not.toContain('₱');
      expect(card('bizq1', { ...SELLER, biztype: 'sari' })).toContain('₱');
   });
});

describe('story checks (team notes, no AI)', () => {
   const photo = (p: string, numbers: Record<string, unknown>, read_on = '2026-12-07') => ({
      photo: p,
      matches_ask: true,
      read_on,
      numbers
   });
   it('menu × plates vs said', () => {
      expect(middlePrice([90, 50, 70, 'x'])).toBe(70);
      const n = bizNotes({
         type: 'food',
         photos: [photo('menu', { prices: [60] })],
         asks: { plates: { n: 20 } },
         saidPhp: 30_000,
         saidWhat: 'said'
      });
      expect(n).toEqual([
         { line: 'Menu × plates: about ₱31,200 a month in sales (₱60 a plate × 20 plates × 26 days); said ₱30,000', far: false }
      ]);
      expect(
         bizNotes({
            type: 'food',
            photos: [photo('menu', { prices: [60] })],
            asks: { plates: { n: 80 } },
            saidPhp: 30_000,
            saidWhat: 'said'
         })[0].far
      ).toBe(true);
   });
   it('"restock weekly" vs an old supplier receipt', () => {
      const old = bizNotes({
         type: 'sari',
         photos: [photo('receipt', { receipt_date: '2026-10-01' })],
         asks: { restock: { v: 'weekly' } },
         saidPhp: null,
         saidWhat: ''
      });
      expect(old).toEqual([
         { line: 'Says restocks weekly; newest supplier receipt is dated 2026-10-01, 67 days before the photo', far: true }
      ]);
      expect(
         bizNotes({
            type: 'sari',
            photos: [photo('receipt', { receipt_date: '2026-11-30' })],
            asks: { restock: { v: 'weekly' } },
            saidPhp: null,
            saidWhat: ''
         })
      ).toEqual([]);
      expect(
         bizNotes({
            type: 'sari',
            photos: [photo('receipt', { receipt_date: '2026-10-01' })],
            asks: { restock: { v: 'monthly' } },
            saidPhp: null,
            saidWhat: ''
         })
      ).toEqual([]);
   });
   it('dashboard orders vs said; a photo that was not what was asked is never used', () => {
      expect(
         bizNotes({
            type: 'online',
            photos: [photo('dashboard', { orders_total: 80_000 })],
            asks: {},
            saidPhp: 20_000,
            saidWhat: 'said'
         })[0].far
      ).toBe(true);
      expect(
         bizNotes({
            type: 'online',
            photos: [{ ...photo('dashboard', { orders_total: 80_000 }), matches_ask: false }],
            asks: {},
            saidPhp: 20_000,
            saidWhat: 'said'
         })
      ).toEqual([]);
   });
});

describe('the server’s photo read (bizRead.ts) matches the table', () => {
   it('a prompt for every photo, a video gets none', () => {
      for (const type of BIZ_TYPE_IDS)
         for (const p of BIZ_TABLE[type].photos) {
            if (p.how === 'video') continue;
            const s = bizRead.bizSystem(p);
            expect(s).toContain(p.look);
            for (const n of p.numbers) expect(s).toContain(`"${n}"`);
         }
   });
});
