// EVIDENCE "Not sure" on the read-then-ask questions (switch evidence_signup): the existing option id `unsure` on the
// sender, cash-in and deduction questions too (it was already on the lump question). It is never an explanation: it
// names no one, never makes anything shown or checked, is no debt flag, and becomes a line for the call. The database
// takes exactly the same ids (migration 20261207190000_evidence_followups_unsure.sql). Everyone here is made up.
import { createElement as h } from 'react';

import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { FollowupCard } from '@/app/screen/intake/EvidenceBits';
import { callOpenItems } from '@/lib/evidence/callItems';
import { buildClaims, type ClaimsEvidenceRow } from '@/lib/evidence/claims';
import type { IntakeRead } from '@/lib/intake/cards';
import {
   answerOk,
   type AskKind,
   FOLLOWUP_OPTIONS,
   followupsFor,
   type FollowupsSoFar,
   namesKnown,
   NOT_SURE,
   type ReadAsks,
   type ReadWithAsks,
   SOMETHING_ELSE
} from '@/lib/intake/followups';

const read = (card: 'proof' | 'gcash' | 'extra', asks: ReadAsks, path = `t/intake-${card}-1.jpg`): ReadWithAsks =>
   ({ path, status: 'read', readable: true, doc_type: 'gcash_history', monthly_php: null, period_days: 30, currency: 'PHP', warnings: [], asks }) as IntakeRead & {
      asks: ReadAsks;
   };
const row = (key: string, claim: ClaimsEvidenceRow['claim'], value: Record<string, unknown>): ClaimsEvidenceRow => ({ key, claim, value, source: 'signup' });

describe('the option', () => {
   it('"Not sure" (id unsure, the existing one) is the last option of every question; no other spelling', () => {
      for (const k of ['sender', 'cash_in', 'deduct', 'lump'] as AskKind[]) {
         const ids = FOLLOWUP_OPTIONS[k].map((o) => o.id);
         expect(ids[ids.length - 1], k).toBe('unsure');
         expect(FOLLOWUP_OPTIONS[k][ids.length - 1].label).toEqual({ en: 'Not sure', fil: 'Hindi sigurado' });
      }
      expect(NOT_SURE).toBe('unsure');
      expect(readFileSync('src/lib/intake/followups.ts', 'utf8')).not.toMatch(/not_sure/);
   });
   it('answerOk: "Not sure" alone; never with words or an amount', () => {
      for (const k of ['sender', 'cash_in', 'deduct', 'lump'] as AskKind[]) {
         expect(answerOk(k, 'unsure'), k).toBe(true);
         expect(answerOk(k, 'unsure', 'my tita'), k).toBe(false);
         expect(answerOk(k, 'unsure', null, 1500), k).toBe(false);
      }
      expect(answerOk('sender', 'not_sure')).toBe(false);
   });
   it('the database takes the same ids for the same questions (the new migration\'s whitelist)', () => {
      const sql = readFileSync('supabase/migrations/20261207190000_evidence_followups_unsure.sql', 'utf8');
      const db = (kind: string) => {
         const m = new RegExp(`v_kind = '${kind}' and p_option in \\(([^)]*)\\)`).exec(sql);
         return (m?.[1] ?? '').split(',').map((s) => s.trim().replace(/'/g, ''));
      };
      for (const k of ['sender', 'cash_in', 'deduct', 'lump'] as AskKind[]) {
         const phone = [...FOLLOWUP_OPTIONS[k].map((o) => o.id), ...(k === 'sender' || k === 'cash_in' ? [SOMETHING_ELSE.id] : [])];
         expect(new Set(db(k)), k).toEqual(new Set(phone));
      }
   });
});

describe('it names no one', () => {
   const gcash = read('gcash', {
      employer: null,
      list: [
         { id: 'gcash:s0', kind: 'sender', php: 6500, date: '2026-11-28', text: 'Rosa Lim' },
         { id: 'gcash:c0', kind: 'cash_in', php: 3000, date: '2026-11-09', text: null }
      ]
   });
   it('namesKnown ignores a sender answered "Not sure" (not an employer, not a sender known)', () => {
      const soFar: FollowupsSoFar = { 'proof:s0': { path: 't/intake-proof-1.jpg', option: 'unsure', sender: 'Rosa Lim' } };
      expect(namesKnown({}, soFar)).toEqual({ employers: [], senders: [] });
      const known: FollowupsSoFar = { 'proof:s0': { path: 't/intake-proof-1.jpg', option: 'family', sender: 'Rosa Lim' } };
      expect(namesKnown({}, known).senders).toEqual(['Rosa Lim']);
   });
   it('the same sender on another document is asked about again after "Not sure" (but not after a real answer)', () => {
      const unsure: FollowupsSoFar = { 'proof:s0': { path: 't/intake-proof-1.jpg', option: 'unsure', sender: 'Rosa Lim' } };
      expect(followupsFor('gcash', gcash, unsure).map((f) => f.id)).toEqual(['gcash:s0', 'gcash:c0']);
      const family: FollowupsSoFar = { 'proof:s0': { path: 't/intake-proof-1.jpg', option: 'family', sender: 'Rosa Lim' } };
      expect(followupsFor('gcash', gcash, family).map((f) => f.id)).toEqual(['gcash:c0']);
   });
   it('answered "Not sure" on this same read: not asked again (it was answered)', () => {
      const here: FollowupsSoFar = { 'gcash:s0': { path: gcash.path, option: 'unsure', sender: 'Rosa Lim' } };
      expect(followupsFor('gcash', gcash, here).map((f) => f.id)).toEqual(['gcash:c0']);
   });
});

describe('the record and the call (team only)', () => {
   const unsure = [
      row('income:sender:gcash:0', 'pay', { kind: 'sender', option: 'unsure', php: 6500, date: '2026-11-28', label: 'Rosa Lim' }),
      row('income:cash_in:gcash:0', 'pay', { kind: 'cash_in', option: 'unsure', php: 3000, date: '2026-11-09', label: null }),
      row('debts:deduction:proof:0', 'debts', { kind: 'deduct', option: 'unsure', php: 1200, date: null, label: 'SSS Loan' })
   ];
   const answers = { work: 'job', band: 'b14' } as never;
   it('never shown or checked: no claim moves up from it; no debt flag', () => {
      const none = buildClaims({ answers, evidenceRows: [] });
      const withUnsure = buildClaims({ answers, evidenceRows: unsure });
      for (const c of withUnsure) {
         const before = none.find((n) => n.id === c.id)!.status;
         if (c.status === 'shown' || c.status === 'checked') expect(before, c.id).toBe(c.status);
         // The one change: a deduction row on file makes debts "said" (as any deduction answer does, claims.ts:684).
         if (c.id !== 'debts') expect(c.status, c.id).toBe(before);
      }
      expect(withUnsure.find((c) => c.id === 'debts')!.status).toBe('said');
      expect(withUnsure.find((c) => c.id === 'debts')!.flags).toEqual(none.find((c) => c.id === 'debts')!.flags);
      expect(withUnsure.find((c) => c.id === 'pay')!.flags).toEqual([]);
   });
   it('the team sees "Not sure" next to the amount and the date', () => {
      const claims = buildClaims({ answers, evidenceRows: unsure });
      const labels = claims.flatMap((c) => c.sources.map((s) => s.label));
      expect(labels).toContain('₱6,500 in on 2026-11-28 from Rosa Lim: Not sure');
      expect(labels).toContain('Cash in ₱3,000 on 2026-11-09: Not sure');
      expect(labels).toContain('Payslip deduction ₱1,200 to "SSS Loan" each payday. Still paying: Not sure');
   });
   it('a line for the call for each', () => {
      expect(callOpenItems(unsure)).toEqual([
         'Ask about ₱1,200 (SSS Loan): they were not sure if the ₱1,200 deduction is still running',
         'Ask about ₱3,000 on 2026-11-09: they were not sure where the cash came from',
         'Ask about ₱6,500 on 2026-11-28 (from Rosa Lim): they were not sure who sent it'
      ]);
   });
   it('the lump question\'s "Not sure": a line for the call like the others; no flag', () => {
      const lump = [row('debts:deduction_lump:extra', 'debts', { kind: 'lump', option: 'unsure', php: 4000 })];
      expect(callOpenItems(lump)).toEqual(['Ask about the ₱4,000 deduction: they were not sure what it is for']);
      const named = [row('debts:deduction_lump:proof', 'debts', { kind: 'lump', option: 'unsure', php: 2500, label: 'Others' })];
      expect(callOpenItems(named)).toEqual(['Ask about the ₱2,500 deduction (Others): they were not sure what it is for']);
      // A lump answered for real gets no "not sure" line.
      expect(callOpenItems([row('debts:deduction_lump:extra', 'debts', { kind: 'lump', option: 'tax', php: 4000 })])).toEqual([]);
      expect(buildClaims({ answers, evidenceRows: lump }).find((c) => c.id === 'debts')!.flags).toEqual([]);
   });
});

describe('the card', () => {
   const noop = () => undefined;
   const ask = (kind: AskKind, id: string) =>
      followupsFor('gcash', read('gcash', { employer: null, list: [{ id, kind, php: 5000, date: '2026-11-20', text: 'Rosa Lim' }] }))[0];
   it('sender and cash in: the taps, "Something else", then "Not sure" last (a link like it)', () => {
      for (const [kind, id] of [
         ['sender', 'gcash:s0'],
         ['cash_in', 'gcash:c0']
      ] as const) {
         const html = renderToStaticMarkup(h(FollowupCard, { ask: ask(kind, id), lang: 'en', onAnswer: noop }));
         expect(html.match(/role="radio"/g)?.length, kind).toBe(4);
         expect(html.indexOf('Not sure'), kind).toBeGreaterThan(html.indexOf('Something else'));
         expect(html).toContain('data-testid="evidence-followup-unsure"');
      }
      const fil = renderToStaticMarkup(h(FollowupCard, { ask: ask('sender', 'gcash:s0'), lang: 'fil', onAnswer: noop }));
      expect(fil.indexOf('Hindi sigurado')).toBeGreaterThan(fil.indexOf('Iba pa'));
   });
   it('deduction: "Not sure" is the last tap', () => {
      const html = renderToStaticMarkup(h(FollowupCard, { ask: ask('deduct', 'gcash:d0'), lang: 'en', onAnswer: noop }));
      expect(html.match(/role="radio"/g)?.length).toBe(4);
      expect(html.lastIndexOf('role="radio"')).toBeLessThan(html.indexOf('Not sure'));
      expect(html).not.toContain('Something else');
   });
});
