// Evidence apps recording (switch evidence_apps_recording, phase 3b). Off: the sign-up cards and the end are exactly as
// on the base commit (fixtures/evidence-business-on.json was captured at f83c19864, before this branch, for the made-up
// borrowers in evidenceSignupFixtures.ts with evidence_signup and evidence_business on). On: "Record your phone screen"
// comes late (after the money documents), never moves the end, and nothing the phone gets says what was found.
import { createElement as h } from 'react';

import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { AppsCard } from '@/app/screen/intake/AppsBits';
import { APPS, CARD_COPY } from '@/app/screen/intake/copy';
import { CALL_ITEM, callOpenItems } from '@/lib/evidence/callItems';
import { APPS_KEYS, buildClaims } from '@/lib/evidence/claims';
import { pathsOf } from '@/lib/evidence/teamView';
import { APPS_MAX_TRIES, appsOsOf, appsOutcome, appsVideoType } from '@/lib/intake/apps';
import { EVIDENCE_CARD_IDS, type IntakeAnswers, type IntakeRead, type IntakeReads, isEvidenceCard, visibleCards } from '@/lib/intake/cards';
import { evaluateIntake } from '@/lib/intake/evaluate';
import { appsRowOf, withEvidenceRule, withoutEvidence } from '@/lib/intake/evidence';
import { BORROWERS } from '@/test/evidenceSignupFixtures';

import * as srvCards from '../../supabase/functions/_shared/intakeCards';
import * as srvEval from '../../supabase/functions/_shared/intakeEvaluate';
import { appsIntakeRead, normalizeApps } from '../../supabase/functions/_shared/appsRead';

type Baseline = { name: string; evidence: IntakeAnswers; cards: string[]; result: unknown };
const BIZ_ON_BASE = JSON.parse(readFileSync('src/test/fixtures/evidence-business-on.json', 'utf8')) as Baseline[];
const SIGNUP_ON_BASE = JSON.parse(readFileSync('src/test/fixtures/evidence-signup-on.json', 'utf8')) as Baseline[];
const EXTRAS: IntakeAnswers[] = [
   {},
   { jobstart: 'gt12', lands: 'cash' },
   { jobstart: 'lt4', lands: 'gcash', gcredit: 'yes', gscore: { status: 'cant' } },
   {
      jobstart: '4to12',
      lands: 'cash',
      biztype: 'food',
      biz0: { type: 'food', status: 'read' },
      biz1: { type: 'food', status: 'call' },
      biz2: { type: 'food', status: 'read' },
      biz3: { type: 'food', status: 'skip' },
      bizq0: { type: 'food', n: 40 },
      bizq1: { type: 'food', v: 'daily' },
      permit: 'dti',
      bizp: { type: 'food', status: 'read' },
      bizc: { type: 'food', status: 'call' }
   }
];
const ids = (a: IntakeAnswers, r: IntakeReads) => visibleCards(a, r).map((c) => c.id);
const json = (x: unknown) => JSON.parse(JSON.stringify(x)) as unknown;
const BIZ_ON = (r: IntakeReads) => withEvidenceRule(r, true, true);
const APPS_ON = (r: IntakeReads) => withEvidenceRule(r, true, true, true);
const readOf = (quality: 'ok' | 'too_fast' | 'looks_edited' | 'not_home_screen'): IntakeRead =>
   appsIntakeRead(
      't/intake-apps-1.mp4',
      normalizeApps({ is_app_screens: true, quality, betting: ['SampleBet'], banks_wallets: ['GCash'], games: ['Roblox'] })
   ) as unknown as IntakeRead;
const STRAY: IntakeAnswers = { apps: { status: 'read' } };
const STRAY_READS = (r: IntakeReads): IntakeReads => ({ ...r, apps: readOf('ok') });

describe('apps switch off: evidence_signup and evidence_business on behave exactly as before', () => {
   it('the fixture covers every made-up borrower with four sets of evidence answers', () => {
      expect(BIZ_ON_BASE.length).toBe(BORROWERS.length * EXTRAS.length);
   });
   for (const [i, b] of BORROWERS.entries())
      for (const [k, extra] of EXTRAS.entries()) {
         const base = BIZ_ON_BASE[i * EXTRAS.length + k];
         it(`${base.name}: the same cards and end on the phone and the server, with or without a stray apps answer and read`, () => {
            expect(base.name).toBe(`${b.name} #${k}`);
            expect(base.evidence).toEqual(extra);
            const a = { ...b.a, ...extra };
            for (const [answers, reads] of [
               [a, BIZ_ON(b.r)],
               [{ ...a, ...STRAY }, BIZ_ON(STRAY_READS(b.r))]
            ] as const) {
               expect(ids(answers, reads)).toEqual(base.cards);
               expect(srvCards.visibleCards(answers, reads).map((c) => c.id)).toEqual(base.cards);
               expect(json(evaluateIntake(answers, reads))).toEqual(base.result);
               expect(json(srvEval.evaluateIntake(answers, reads))).toEqual(base.result);
            }
            // The apps switch is nothing without the sign-up one; false is the same object as before.
            expect(withEvidenceRule(b.r, false, true, true)).toBe(b.r);
            expect(withEvidenceRule(b.r, true, true, false)).toEqual(withEvidenceRule(b.r, true, true));
         });
      }
   it('evidence_signup on alone (business and apps off) is still the phase-2 fixture', () => {
      for (const [i, b] of BORROWERS.entries())
         for (const [k, extra] of EXTRAS.slice(0, 3).entries()) {
            const base = SIGNUP_ON_BASE[i * 3 + k];
            const a = { ...b.a, ...extra, ...STRAY };
            expect(ids(a, withEvidenceRule(b.r, true, false, false)), base.name).toEqual(base.cards);
            expect(json(evaluateIntake(a, withEvidenceRule(b.r, true, false, false))), base.name).toEqual(base.result);
         }
   });
   it('the rule object: apps only with the switch on', () => {
      const r: IntakeReads = { rules: { history30: true } };
      expect(withEvidenceRule(r, true, true, false)).toEqual({ rules: { history30: true, evidence: true, business: true } });
      expect(withEvidenceRule(r, true, false, true)).toEqual({ rules: { history30: true, evidence: true, apps: true } });
      expect(withEvidenceRule(r, true, true, true)).toEqual({ rules: { history30: true, evidence: true, business: true, apps: true } });
   });
});

describe('apps switch on: late, one card, the end never moves', () => {
   it('after the money documents (proof, GCash, bill) and the debts questions, before “Who do you support?” and the loan purpose', () => {
      for (const b of BORROWERS) {
         const on = ids({ ...b.a }, APPS_ON(b.r));
         const off = ids({ ...b.a }, BIZ_ON(b.r));
         if (!on.includes('apps')) {
            expect(on, b.name).toEqual(off);
            continue;
         }
         expect(
            on.filter((c) => c !== 'apps'),
            b.name
         ).toEqual(off);
         for (const money of ['proof', 'gcash', 'bill', 'gscore'] as const)
            if (on.includes(money)) expect(on.indexOf('apps'), `${b.name} ${money}`).toBeGreaterThan(on.indexOf(money));
         if (on.includes('debts')) expect(on.indexOf('apps'), b.name).toBeGreaterThan(on.indexOf('debts'));
         expect(on.indexOf('apps'), b.name).toBeLessThan(on.indexOf('purpose'));
         expect(
            srvCards.visibleCards({ ...b.a }, APPS_ON(b.r)).map((c) => c.id),
            b.name
         ).toEqual(on);
      }
      expect(BORROWERS.some((b) => ids({ ...b.a }, APPS_ON(b.r)).includes('apps'))).toBe(true);
   });
   it('the end never moves, phone and server, whatever the answer and read', () => {
      for (const [i, b] of BORROWERS.entries()) {
         const base = BIZ_ON_BASE[i * EXTRAS.length];
         for (const status of ['read', 'shots', 'sent', 'call'] as const)
            for (const q of ['ok', 'too_fast', 'looks_edited'] as const) {
               const a = { ...b.a, apps: { status } };
               const r = { ...APPS_ON(b.r), apps: readOf(q) };
               expect(json(evaluateIntake(a, r)), b.name).toEqual(base.result);
               expect(json(srvEval.evaluateIntake(a, r)), b.name).toEqual(base.result);
            }
      }
   });
   it('an evidence card: never in the saved answers, its reads and rule stripped before anything else sees them', () => {
      expect(EVIDENCE_CARD_IDS).toContain('apps');
      expect(isEvidenceCard('apps')).toBe(true);
      const out = withoutEvidence(
         { apps: { status: 'read' }, work: 'job' },
         { apps: readOf('ok'), appsshots: readOf('ok'), rules: { evidence: true, apps: true } }
      );
      expect(out).toEqual({ answers: { work: 'job' }, reads: {} });
   });
   it('only these answers count', () => {
      const card = srvCards.cardById('apps')!;
      for (const ok of ['read', 'shots', 'sent', 'call']) expect(card.valid({ status: ok }, {}), ok).toBe(true);
      for (const bad of [null, {}, { status: 'yes' }, { status: 'read', groups: [] }, 'read'])
         expect(card.valid(bad, {}), JSON.stringify(bad)).toBe(false);
   });
});

describe('what the phone learns, and what it records', () => {
   it('the read the phone gets: status, readable and quality only', () => {
      const r = readOf('ok') as unknown as Record<string, unknown>;
      expect(r.apps).toEqual({ quality: 'ok' });
      for (const w of ['SampleBet', 'GCash', 'Roblox', 'betting', 'games', 'banks']) expect(JSON.stringify(r)).not.toContain(w);
   });
   it('what to do after a read: done, moved on, a hint, or the next way after 3', () => {
      expect(appsOutcome(readOf('ok'), 0)).toEqual({ kind: 'done' });
      expect(appsOutcome({ status: 'timeout', readable: false } as IntakeRead, 0)).toEqual({ kind: 'sent' });
      expect(appsOutcome(readOf('too_fast'), 0)).toEqual({ kind: 'retry', why: 'too_fast' });
      expect(appsOutcome(readOf('not_home_screen'), 1)).toEqual({ kind: 'retry', why: 'not_home' });
      expect(appsOutcome(readOf('looks_edited'), 0)).toEqual({ kind: 'retry', why: 'again' });
      expect(appsOutcome({ status: 'failed', readable: false } as IntakeRead, APPS_MAX_TRIES - 1)).toEqual({ kind: 'next' });
   });
   it('video types from the type or the file name; which phone from the browser', () => {
      expect(appsVideoType('video/quicktime', 'a.mov')).toBe('video/quicktime');
      expect(appsVideoType('', 'clip.MP4')).toBe('video/mp4');
      expect(appsVideoType('image/png', 'a.png')).toBeNull();
      expect(appsVideoType('', 'a.avi')).toBeNull();
      expect(appsOsOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe('ios');
      expect(appsOsOf('Mozilla/5.0 (Linux; Android 14; SM-A145F)')).toBe('android');
      expect(appsOsOf('Mozilla/5.0 (Windows NT 10.0)')).toBe('other');
   });
   it('the phone records only "in the call"; the recording is written by the server', () => {
      expect(appsRowOf('apps', { status: 'call' })).toEqual({ key: 'apps:call', value: { status: 'call' } });
      for (const s of ['read', 'shots', 'sent']) expect(appsRowOf('apps', { status: s })).toBeNull();
      expect(appsRowOf('gscore', { status: 'call' })).toBeNull();
      const sql = readFileSync('supabase/migrations/20261207180000_evidence_apps_recording.sql', 'utf8');
      expect(sql).toContain("p_key is distinct from 'apps:call'");
   });
});

describe('the team sees it (no decisions)', () => {
   const rec = (value: Record<string, unknown>) => ({ claim: 'apps' as const, key: APPS_KEYS.recording, value, source: 'system' });
   it('the call sheet asks to see the apps when left for the call or not readable, not when read', () => {
      expect(callOpenItems([{ claim: 'apps', key: APPS_KEYS.call, value: { status: 'call' }, source: 'signup' }])).toEqual([
         CALL_ITEM.apps
      ]);
      expect(callOpenItems([rec({ status: 'failed' })])).toEqual([CALL_ITEM.apps]);
      expect(callOpenItems([rec({ status: 'read' })])).toEqual([]);
      expect(CALL_ITEM.apps).toBe('Ask to see the apps on their phone');
   });
   it('the files open from the Evidence section: the recording, or every screenshot', () => {
      const rows = [rec({ via: 'screenshots', status: 'read', paths: ['tok/intake-appsshots-1.jpg', 'tok/intake-appsshots-2.jpg'] })];
      const c = buildClaims({ evidenceRows: rows }).find((x) => x.id === 'apps')!;
      expect(pathsOf(c, rows)).toEqual(['tok/intake-appsshots-1.jpg', 'tok/intake-appsshots-2.jpg']);
      const vid = [rec({ via: 'recording', status: 'read', path: 'tok/intake-apps-1.mp4' })];
      expect(pathsOf(buildClaims({ evidenceRows: vid }).find((x) => x.id === 'apps')!, vid)).toEqual(['tok/intake-apps-1.mp4']);
   });
});

describe('the words', () => {
   const BANNED = /gambl|sugal|betting|desperate|lying|loan shark|wallet|pitaka|score|tier|rejected|human check/i;
   const all: string[] = [];
   const add = (x: unknown): void => {
      if (typeof x === 'string') all.push(x);
      else if (Array.isArray(x)) x.forEach(add);
      else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) if (k !== 'pic') add(v);
   };
   add([APPS, CARD_COPY.apps]);
   it('English and Filipino for every line; the title as asked', () => {
      expect(all.length).toBeGreaterThan(30);
      expect(CARD_COPY.apps.title.en).toBe('**Record your phone screen**. Swipe through all your apps, slowly.');
      expect(CARD_COPY.apps.title.fil.length).toBeGreaterThan(0);
   });
   it('the privacy line, exactly', () => {
      expect(APPS.privacy.en).toBe('We never post it or show it to anyone outside our team.');
   });
   it('never a banned word', () => {
      for (const s of all) expect(s, s).not.toMatch(BANNED);
   });
   it('every Filipino line is marked for a native check', () => {
      const copy = readFileSync('src/app/screen/intake/copy.ts', 'utf8');
      const start = copy.indexOf('const APPS_SWIPE');
      const block = copy.slice(start, copy.indexOf('\n};', copy.indexOf('export const APPS = {')));
      // One Filipino line per t(…), each marked.
      expect(block.match(/FIL: native check/g)?.length).toBe(block.match(/\bt\(/g)?.length);
   });
});

describe('the card draws', () => {
   const noop = () => undefined;
   const draw = (
      step: 'record' | 'shots' | 'call',
      os: 'ios' | 'android' | 'other' = 'ios',
      startWhy = false,
      uploadError: string | null = null
   ) =>
      renderToStaticMarkup(
         h(AppsCard, {
            lang: 'en',
            os,
            step,
            onStep: noop,
            uploadState: 'idle',
            uploadError,
            onRecording: noop,
            onShots: noop,
            onCall: noop,
            startWhy
         })
      );
   it('record: the phone’s steps, under 20 seconds, the privacy line, one purple button, Why? and I can’t record', () => {
      const ios = draw('record');
      expect(ios).toContain('Open Control Centre and tap the record button.');
      expect(ios).toContain('Keep it under 20 seconds.');
      expect(ios).toContain('We never post it or show it to anyone outside our team.');
      expect(ios).toContain('Send recording');
      expect(ios).toContain('Why?');
      expect(ios).toContain('I can’t record');
      expect(ios).toContain('accept="video/*"');
      expect(ios).not.toContain('capture=');
      expect(ios).not.toContain('We look at the money apps you use.');
      expect(draw('record', 'android')).toContain('Swipe down from the top and tap Screen record.');
      expect(draw('record', 'other')).toContain('Start your phone’s screen recording.');
      expect(draw('record', 'ios', true)).toContain('We look at the money apps you use.');
      expect(draw('record', 'ios', false, APPS.tooBig.en)).toContain(APPS.tooBig.en);
   });
   it('screenshots, then the call: one way at a time, never stuck', () => {
      // The step's own line is the speech bubble's (IntakeFlow), not repeated in the card.
      const shots = draw('shots');
      expect(shots).not.toContain('Take screenshots of every page of apps');
      expect(shots).toContain('Send screenshots');
      expect(shots).toContain('multiple');
      expect(shots).not.toContain('Send recording');
      const call = draw('call');
      expect(call).not.toContain('Show us in your call');
      expect(call).toContain('Okay, in the call');
      expect(call).not.toContain('Send screenshots');
   });
});
