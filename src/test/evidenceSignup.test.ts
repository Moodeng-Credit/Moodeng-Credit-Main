// Evidence sign-up cards (switch evidence_signup, phase 2). Off: the cards and the end are exactly as on the base
// commit (6b0e7ad5b; fixtures/evidence-signup-off.json was captured there for the made-up borrowers in
// evidenceSignupFixtures.ts). On: the new cards sit where the spec puts them and never move the end.
import { createElement as h } from 'react';
import { readFileSync } from 'node:fs';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { CARD_COPY, cardTitle, EVIDENCE, monthSteps, UI } from '@/app/screen/intake/copy';
import IntakeCard from '@/app/screen/intake/IntakeCard';
import { seenTicks } from '@/app/screen/intake/EvidenceBits';
import { buildClaims, type ClaimsEvidenceRow, GCREDIT_FLAG, GSCORE_CALL_FLAG, GSCORE_NONE_FLAG, SEEN_WRONG_FLAG } from '@/lib/evidence/claims';
import { EVIDENCE_CARD_IDS, type IntakeAnswers, type IntakeReads, OPTIONS, visibleCards } from '@/lib/intake/cards';
import {
   evidenceAnswersOf,
   evidenceRowOf,
   exactKindOf,
   howToStepsOf,
   lastFullMonth,
   lastFullMonthDays,
   manilaDay,
   seenFactsOf,
   withEvidenceRule,
   withoutEvidence
} from '@/lib/intake/evidence';
import { evaluateIntake } from '@/lib/intake/evaluate';
import { HOWTO } from '@/lib/statement/howto';
import { BORROWERS } from '@/test/evidenceSignupFixtures';
import * as gscore from '../../supabase/functions/_shared/gscoreRead';
import * as srvCards from '../../supabase/functions/_shared/intakeCards';
import * as srvEval from '../../supabase/functions/_shared/intakeEvaluate';

type Baseline = { name: string; cards: string[]; result: unknown };
const BASELINE = JSON.parse(readFileSync('src/test/fixtures/evidence-signup-off.json', 'utf8')) as Baseline[];
const ids = (a: IntakeAnswers, r: IntakeReads) => visibleCards(a, r).map((c) => c.id);
const ON = (r: IntakeReads) => withEvidenceRule(r, true);
const EV_ANSWERS: IntakeAnswers = { jobstart: 'lt4', lands: 'gcash', gcredit: 'yes', gscore: { status: 'cant' } };

describe('switch off: the cards and the end are exactly as before', () => {
   it('covers at least three made-up borrowers', () => {
      expect(BASELINE.length).toBeGreaterThanOrEqual(3);
      expect(BASELINE.map((b) => b.name)).toEqual(BORROWERS.map((b) => b.name));
   });
   for (const [i, b] of BORROWERS.entries()) {
      it(`${b.name}: phone and server give the base commit's cards and end`, () => {
         expect(ids(b.a, b.r)).toEqual(BASELINE[i].cards);
         expect(JSON.parse(JSON.stringify(evaluateIntake(b.a, b.r)))).toEqual(BASELINE[i].result);
         expect(srvCards.visibleCards(b.a, b.r).map((c) => c.id)).toEqual(BASELINE[i].cards);
         expect(JSON.parse(JSON.stringify(srvEval.evaluateIntake(b.a, b.r)))).toEqual(BASELINE[i].result);
      });
      it(`${b.name}: stray evidence answers change nothing while the rule is off`, () => {
         const a = { ...b.a, ...EV_ANSWERS };
         expect(ids(a, b.r)).toEqual(BASELINE[i].cards);
         expect(JSON.parse(JSON.stringify(evaluateIntake(a, b.r)))).toEqual(BASELINE[i].result);
      });
   }
   it('the server never sets the rule: withEvidenceRule(false) is the same object', () => {
      const r: IntakeReads = { rules: { history30: true } };
      expect(withEvidenceRule(r, false)).toBe(r);
   });
});

describe('switch on: where the new cards go', () => {
   it('a job: Q-START before the pay band, where pay lands right after it, GCredit and GScore only for GCash', () => {
      const a: IntakeAnswers = { work: 'job', payday: 'd1530', worktime: { type: 'full', days: 5 }, band: 'b14' };
      expect(ids(a, ON({}))).toEqual(['work', 'payday', 'worktime', 'jobstart', 'band', 'lands', 'side', 'proof', 'debts', 'purpose', 'payback']);
      expect(ids({ ...a, lands: 'gcash' }, ON({}))).toEqual([
         'work',
         'payday',
         'worktime',
         'jobstart',
         'band',
         'lands',
         'gcredit',
         'gscore',
         'side',
         'proof',
         'debts',
         'purpose',
         'payback'
      ]);
      expect(ids({ ...a, lands: 'maya' }, ON({}))).not.toContain('gscore');
   });
   it('sellers get Q-START; family money gets where it lands but no Q-START; "Not yet" gets nothing new', () => {
      expect(ids({ work: 'sell', sales: 20_000, band: 'b10' }, ON({}))).toEqual(
         expect.arrayContaining(['jobstart', 'lands'])
      );
      const fam = ids({ work: 'family', famwho: 'children', famoften: 'month', famwhen: 'end', band: 'u10' }, ON({}));
      expect(fam).toContain('lands');
      expect(fam).not.toContain('jobstart');
      expect(ids({ work: 'student' }, ON({}))).toEqual(['work']);
      expect(ids({ work: 'family', famwho: 'parents' }, ON({}))).toEqual(['work', 'famwho']);
   });
   it('the band is asked before where pay lands appears', () => {
      expect(ids({ work: 'job' }, ON({}))).not.toContain('lands');
   });
   it('the end never moves: unanswered or answered, under 4 months or not, phone and server', () => {
      for (const [i, b] of BORROWERS.entries()) {
         for (const extra of [{}, EV_ANSWERS, { ...EV_ANSWERS, jobstart: 'gt12' as const, lands: 'cash' as const }]) {
            const a = { ...b.a, ...extra };
            expect(JSON.parse(JSON.stringify(evaluateIntake(a, ON(b.r)))), b.name).toEqual(BASELINE[i].result);
            expect(JSON.parse(JSON.stringify(srvEval.evaluateIntake(a, ON(b.r)))), b.name).toEqual(BASELINE[i].result);
         }
         expect(srvCards.visibleCards(b.a, ON(b.r)).map((c) => c.id)).toEqual(ids(b.a, ON(b.r)));
      }
   });
   it('the evidence cards are not in the database whitelist (CARD_IDS)', () => {
      for (const id of EVIDENCE_CARD_IDS) expect(srvCards.isCardId(id)).toBe(false);
   });
   it('only these values answer a card', () => {
      const a: IntakeAnswers = { work: 'job', band: 'b14', lands: 'gcash' };
      const card = (id: string) => visibleCards(a, ON({})).find((c) => c.id === id)!;
      expect(card('jobstart').valid('4to12', a)).toBe(true);
      expect(card('jobstart').valid('m4_12', a)).toBe(false);
      expect(card('lands').valid('piggy', a)).toBe(false);
      expect(card('gcredit').valid('yes', a)).toBe(true);
      expect(card('gscore').valid({ status: 'call' }, a)).toBe(true);
      expect(card('gscore').valid({ status: 'read', score: 700 }, a)).toBe(false);
      expect(card('gscore').valid({ status: 'later' }, a)).toBe(false);
   });
});

describe('what is recorded', () => {
   it('each answer maps to the evidence record key and shape claims.ts reads', () => {
      expect(evidenceRowOf('jobstart', 'lt4')).toEqual({ key: 'job_start:band', value: { band: 'lt4' } });
      expect(evidenceRowOf('lands', 'maya')).toEqual({ key: 'pay_lands:where', value: { where: 'maya' } });
      expect(evidenceRowOf('gcredit', 'no')).toEqual({ key: 'debts:gcredit', value: { uses: 'no' } });
      expect(evidenceRowOf('gscore', { status: 'call' })).toEqual({ key: 'debts:gscore', value: { status: 'call' } });
      expect(evidenceRowOf('gscore', { status: 'cant' })).toEqual({ key: 'debts:gscore', value: { status: 'cant' } });
      // A read GScore is written by the server, never from the phone.
      expect(evidenceRowOf('gscore', { status: 'read' })).toBeNull();
      expect(evidenceRowOf('band', 'b14')).toBeNull();
   });
   it('nothing outside the cards sees them', () => {
      const r: IntakeReads = ON({ rules: { history30: true }, gscore: { path: 'x', status: 'read', readable: true, doc_type: 'gscore', monthly_php: null, period_days: null, currency: null, warnings: [] } });
      const out = withoutEvidence({ work: 'job', band: 'b14', ...EV_ANSWERS }, r);
      expect(out.answers).toEqual({ work: 'job', band: 'b14' });
      expect(out.reads).toEqual({ rules: { history30: true } });
      expect(withoutEvidence({ work: 'job' }, ON({})).reads).toEqual({});
      expect(evidenceAnswersOf({ work: 'job', ...EV_ANSWERS })).toEqual(EV_ANSWERS);
   });
   it('claims read the new rows: GCredit, GScore, the call line and "This is wrong"', () => {
      const row = (claim: ClaimsEvidenceRow['claim'], key: string, value: Record<string, unknown>): ClaimsEvidenceRow => ({ claim, key, value, source: 'signup' });
      const debts = (rows: ClaimsEvidenceRow[]) => buildClaims({ evidenceRows: rows }).find((c) => c.id === 'debts')!;
      expect(debts([row('debts', 'debts:gcredit', { uses: 'no' })]).flags).toEqual([]);
      expect(debts([row('debts', 'debts:gcredit', { uses: 'yes' })]).flags).toEqual([GCREDIT_FLAG]);
      expect(debts([row('debts', 'debts:gscore', { status: 'call', shown_in_call_needed: true })]).flags).toEqual([GSCORE_CALL_FLAG]);
      expect(debts([row('debts', 'debts:gscore', { status: 'cant', shown_in_call_needed: true })]).flags).toEqual([GSCORE_CALL_FLAG]);
      // The loan form's "I don't have a GScore" (switch gscore_ask): a note for the team, not a screenshot on file.
      const none = debts([row('debts', 'debts:gscore', { status: 'none', said_none: true })]);
      expect(none.flags).toEqual([GSCORE_NONE_FLAG]);
      expect(none.status).toBe('said');
      const read = debts([row('debts', 'debts:gscore', { status: 'read', score: 712, has_gcredit: true, gcredit_limit: 5000, gcredit_used: 1200 })]);
      expect(read.status).toBe('shown');
      expect(read.flags).toEqual([]);
      expect(read.reads).toEqual([{ by: 'GScore reader', summary: 'GScore 712 · GCredit limit ₱5,000, used ₱1,200' }]);
      const pay = buildClaims({ evidenceRows: [row('pay', 'seen:proof', { answer: 'wrong', tries: 1 })] }).find((c) => c.id === 'pay')!;
      expect(pay.flags).toEqual([SEEN_WRONG_FLAG]);
      const ok = buildClaims({ evidenceRows: [row('pay', 'seen:proof', { answer: 'ok', tries: 0 })] }).find((c) => c.id === 'pay')!;
      expect(ok.flags).toEqual([]);
   });
   it('under 4 months is a team flag only', () => {
      const c = buildClaims({ answers: { work: 'job' }, evidenceRows: [{ claim: 'job_start', key: 'job_start:band', value: { band: 'lt4' }, source: 'signup' }] });
      expect(c.find((x) => x.id === 'job_start')).toMatchObject({ status: 'said', said: 'Less than 4 months', flags: ['Under 4 months in this work'] });
   });
});

describe('the month on the upload card (today in Manila)', () => {
   it('is the last whole month', () => {
      expect(lastFullMonth('2026-12-07')).toBe(10);
      expect(lastFullMonth('2027-01-05')).toBe(11);
      expect(lastFullMonth('2026-03-01')).toBe(1);
   });
   it('knows how many days that month has', () => {
      expect(lastFullMonthDays('2026-12-07')).toBe(30);
      expect(lastFullMonthDays('2027-01-05')).toBe(31);
      expect(lastFullMonthDays('2026-03-01')).toBe(28);
      expect(lastFullMonthDays('2028-03-01')).toBe(29);
   });
   it('uses Manila time, not the phone or UTC', () => {
      expect(manilaDay(new Date('2026-11-30T16:30:00Z'))).toBe('2026-12-01');
      expect(lastFullMonth(manilaDay(new Date('2026-11-30T16:30:00Z')))).toBe(10);
      expect(manilaDay(new Date('2026-11-30T15:59:00Z'))).toBe('2026-11-30');
      expect(lastFullMonth(manilaDay(new Date('2026-11-30T15:59:00Z')))).toBe(9);
      expect(manilaDay(new Date('2026-12-31T16:00:00Z'))).toBe('2027-01-01');
   });
});

describe('the proof card names one exact thing', () => {
   it('picks it from where pay lands; cash for selling or family keeps today’s card', () => {
      expect(exactKindOf({ work: 'job', lands: 'gcash' })).toBe('gcash');
      expect(exactKindOf({ work: 'sell', lands: 'bank' })).toBe('bank');
      expect(exactKindOf({ work: 'job', lands: 'cash' })).toBe('payslip');
      expect(exactKindOf({ work: 'sell', lands: 'cash' })).toBeNull();
      expect(exactKindOf({ work: 'family', lands: 'cash' })).toBeNull();
      expect(exactKindOf({ work: 'job' })).toBeNull();
   });
   it('reuses the statement how-to data', () => {
      expect(howToStepsOf('gcash')).toEqual(HOWTO.gcash.routes.find((r) => r.id === 'shots')!.steps);
      expect(howToStepsOf('maya')).toEqual(HOWTO.maya.routes[0].steps);
      expect(howToStepsOf('bank')).toEqual(HOWTO.other.routes[0].steps);
      expect(howToStepsOf('payslip')).toEqual([]);
   });
   it('the steps name the same month as the title, never "30 days" (howto.ts itself unchanged)', () => {
      for (const kind of ['gcash', 'maya', 'bank'] as const) {
         const steps = monthSteps(howToStepsOf(kind), 10, 30);
         expect(steps).toHaveLength(howToStepsOf(kind).length);
         for (const st of steps) {
            expect(st.en).not.toMatch(/30 days/);
            expect(st.fil).not.toMatch(/30 araw/);
         }
         expect(steps.some((st) => /November 1 to November 30/.test(st.en))).toBe(true);
         expect(steps.some((st) => /Nobyembre 1 hanggang Nobyembre 30/.test(st.fil))).toBe(true);
      }
      expect(monthSteps(howToStepsOf('gcash'), 10, 30).map((st) => st.en)).toEqual([
         'Open GCash. Tap Transactions',
         'Tap Load More until you see November 1',
         'Screenshot every page from November 1 to November 30'
      ]);
      expect(monthSteps(howToStepsOf('gcash'), 1, 28)[2].en).toBe('Screenshot every page from February 1 to February 28');
      expect(howToStepsOf('gcash')[2].en).toBe('Screenshot every page for the last 30 days');
      expect(monthSteps([], 10, 30)).toEqual([]);
   });
   it('the title, in both languages; the rule off keeps today’s title', () => {
      const a: IntakeAnswers = { work: 'job', band: 'b14', lands: 'gcash' };
      expect(cardTitle('proof', a, 'en', ON({}), { kind: 'gcash', month: 10 })).toBe('Send your **GCash history** for **November**.');
      expect(cardTitle('proof', a, 'fil', ON({}), { kind: 'gcash', month: 10 })).toBe('I-send ang **GCash history** mo para sa **Nobyembre**.');
      expect(cardTitle('proof', a, 'en', {}, { kind: 'gcash', month: 10 })).toBe('Show one payslip');
      expect(cardTitle('proof', a, 'en', ON({}))).toBe('Show one payslip');
      expect(cardTitle('jobstart', { work: 'sell' }, 'en')).toBe('How long have you **run** it?');
      expect(cardTitle('jobstart', { work: 'job' }, 'en')).toBe('When did you **start** this job?');
   });
});

describe('"Here is what I see"', () => {
   const read = {
      path: 'p',
      status: 'read' as const,
      readable: true,
      doc_type: 'gcash_history',
      monthly_php: 15_000,
      period_days: 30,
      currency: 'PHP',
      warnings: [],
      holder_name: 'Maria Santos',
      period_start: '2026-11-01',
      period_end: '2026-11-30'
   };
   it('ticks the kind, the dates and the money in; never a name match', () => {
      const f = seenFactsOf({ ...read, history: { from: '2026-11-02', to: '2026-11-29', money_in: 18_250 } as never })!;
      expect(seenTicks(f, 'en')).toEqual(['GCash history', 'Nov 2 – Nov 29', 'Money in: ₱18,250']);
      expect(seenTicks(f, 'fil')).toEqual(['GCash history', 'Nob 2 – Nob 29', 'Pumasok: ₱18,250']);
      expect(seenTicks(f, 'en').join(' ')).not.toContain('Maria');
   });
   it('a payslip shows its pay; an unread file shows nothing', () => {
      expect(seenTicks(seenFactsOf({ ...read, doc_type: 'payslip' })!, 'en')).toEqual(['Payslip', 'Nov 1 – Nov 30', 'Pay: ₱15,000']);
      expect(seenFactsOf({ ...read, status: 'unreadable', readable: false })).toBeNull();
      expect(seenFactsOf(undefined)).toBeNull();
   });
});

describe('the GScore read (server, pure parts)', () => {
   it('keeps only the five facts, and a screen without a readable number is not a read', () => {
      expect(gscore.normalizeGscore({ is_gscore_screen: true, score: '712', has_gcredit: true, gcredit_limit: '₱5,000', gcredit_used: 1200, name: 'x' })).toEqual({
         is_gscore_screen: true,
         score: 712,
         has_gcredit: true,
         gcredit_limit: 5000,
         gcredit_used: 1200
      });
      expect(gscore.normalizeGscore({ is_gscore_screen: true, score: 4000 }).is_gscore_screen).toBe(false);
      expect(gscore.normalizeGscore({ is_gscore_screen: false, score: 700 })).toEqual({
         is_gscore_screen: false,
         score: null,
         has_gcredit: null,
         gcredit_limit: null,
         gcredit_used: null
      });
      expect(gscore.normalizeGscore('nonsense').is_gscore_screen).toBe(false);
   });
   it('only a real read is written to the evidence record', () => {
      expect(gscore.gscoreEvidenceValue(gscore.normalizeGscore({ is_gscore_screen: true, score: 650 }))).toMatchObject({ status: 'read', score: 650 });
      expect(gscore.gscoreEvidenceValue(gscore.normalizeGscore({ is_gscore_screen: false }))).toBeNull();
      expect(gscore.gscoreIntakeRead('p', null, 'failed')).toMatchObject({ status: 'failed', readable: false, doc_type: 'gscore' });
   });
   it('the switch rule matches app_private.evidence_switch_on', () => {
      const me = '00000000-0000-0000-0000-00000000000A';
      expect(gscore.evidenceSignupOn('off', me, me)).toBe(false);
      expect(gscore.evidenceSignupOn(' ON ', '', me)).toBe(true);
      expect(gscore.evidenceSignupOn('test', ` x , ${me.toLowerCase()} `, me)).toBe(true);
      expect(gscore.evidenceSignupOn('test', 'someone-else', me)).toBe(false);
      expect(gscore.evidenceSignupOn('on', '', null)).toBe(false);
      expect(gscore.evidenceSignupOn('yes', me, me)).toBe(false);
   });
});

describe('words', () => {
   // George's banned words for borrowers (evidence spec section 1). "GScore" is the one exception: the GCash product's own name.
   const BANNED = /gambl|sugal|desperate|lying|loan shark|wallet|pitaka|score|tier|rejected/i;
   const all: string[] = [];
   const add = (x: unknown): void => {
      if (typeof x === 'string') all.push(x);
      else if (typeof x === 'function') add((x as (...a: unknown[]) => unknown)({ en: 'X', fil: 'X' }, { en: 'Y', fil: 'Y' }));
      else if (x && typeof x === 'object') for (const v of Object.values(x)) add(v);
   };
   add(EVIDENCE);
   add([OPTIONS.jobstart, OPTIONS.lands, OPTIONS.gcredit]);
   for (const id of EVIDENCE_CARD_IDS) add(CARD_COPY[id]);
   it('has English and Filipino for every new card', () => {
      for (const id of EVIDENCE_CARD_IDS) expect(CARD_COPY[id].title.fil.length, id).toBeGreaterThan(0);
      expect(all.length).toBeGreaterThan(40);
   });
   it('never says a banned word (GScore allowed)', () => {
      for (const s of all) expect(s.replace(/GScore/g, ''), s).not.toMatch(BANNED);
   });
   it('every Filipino line of the new cards is marked for a native check', () => {
      const copy = readFileSync('src/app/screen/intake/copy.ts', 'utf8');
      const block = copy.slice(copy.indexOf('// EVIDENCE cards (switch evidence_signup)'), copy.indexOf('/** "Nov 1 – Nov 30"'));
      const marks = block.match(/FIL: native check/g)?.length ?? 0;
      expect(marks).toBeGreaterThanOrEqual(24);
      const cards = readFileSync('src/lib/intake/cards.ts', 'utf8');
      const opts = cards.slice(cards.indexOf('// EVIDENCE cards (evidence spec'), cards.indexOf('} as const;'));
      expect(opts.match(/FIL: native check/g)?.length ?? 0).toBeGreaterThanOrEqual(6);
   });
   it('UI words reused are the existing ones', () => {
      expect(UI.continue.en).toBe('Continue');
   });
});

describe('the cards draw (switch on)', () => {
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
   it('where pay lands: four options with logos', () => {
      const html = card('lands', { work: 'job', band: 'b14' });
      expect(html).toContain('/bank-logos/gcash.webp');
      expect(html).toContain('/bank-logos/maya.webp');
      expect(html.match(/role="radio"/g)?.length).toBe(4);
   });
   it('the proof card: the steps and one button that repeats the action', () => {
      const html = card('proof', { work: 'job', band: 'b14', lands: 'gcash' }, {
         exact: { steps: howToStepsOf('gcash'), bullets: [], button: 'Send GCash history', link: 'I use another app', onLink: noop }
      });
      expect(html).toContain('data-testid="evidence-howto"');
      expect(html).toContain('Send GCash history');
      expect(html).toContain('I use another app');
      expect(html).not.toContain('Can’t add a file right now?');
   });
   it('the proof card without the evidence parts is today’s card', () => {
      const html = card('proof', { work: 'job', band: 'b14', lands: 'gcash' });
      expect(html).toContain('Add your payslip');
      expect(html).not.toContain('evidence-');
   });
   it('S-GSCORE: send screenshot, and "I can’t"', () => {
      const html = card('gscore', { work: 'job', band: 'b14', lands: 'gcash' }, { onGscoreFiles: noop, onGscoreCall: noop });
      expect(html).toContain('Send screenshot');
      expect(html).toContain('I can’t');
      expect(html).toContain('accept="image/jpeg,image/png,image/webp"');
   });
});
