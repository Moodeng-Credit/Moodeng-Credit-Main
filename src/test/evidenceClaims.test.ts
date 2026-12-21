import { describe, expect, it } from 'vitest';

import {
   buildClaims,
   type Claim,
   CLAIM_IDS,
   type ClaimId,
   type ClaimsEvidenceRow,
   type ClaimsInput,
   type ClaimsStatement,
   completeness,
   UNDER_4_MONTHS_FLAG
} from '@/lib/evidence/claims';
import { CLAIM_BORROWER_LABEL, CLAIM_STATUS_LABEL, CLAIM_TEAM_LABEL } from '@/lib/evidence/labels';
import type { IntakeAnswers, IntakeRead } from '@/lib/intake/cards';

// The evidence claims model (phase 1): pure, 14 claims always, one status each. Everyone here is made up.

const file = (path: string) => ({ files: [{ path, name: `${path}.jpg`, mime: 'image/jpeg', size: 1000 }] });
const read = (path: string, over: Partial<IntakeRead> = {}): IntakeRead => ({
   path,
   status: 'read',
   readable: true,
   doc_type: 'payslip',
   monthly_php: 18_000,
   period_days: 30,
   currency: 'PHP',
   warnings: [],
   ...over
});
const history = (betTotal = 0, names: string[] = []): NonNullable<IntakeRead['history']> => ({
   lines: 40,
   from: '2026-11-01',
   to: '2026-11-30',
   span_days: 30,
   active_days: 20,
   longest_gap_days: 3,
   stops_early: false,
   missing: false,
   short: false,
   largest_in: [{ php: 9_000, date: '2026-11-15', text: 'Salary' }],
   money_in: 20_000,
   bet: {
      total: betTotal,
      shareOfIn: betTotal ? betTotal / 20_000 : null,
      days: betTotal ? 2 : 0,
      count: betTotal ? 3 : 0,
      names,
      patterns: { cashin_then_bet: 0, late_night: 0, after_loan: 0 },
      lenderOut: 0,
      lenders: [],
      hold: false,
      holdWhy: []
   }
});
const gcashHistory = (betTotal = 0) =>
   read('g1', { doc_type: 'gcash_history', monthly_php: null, history: history(betTotal, betTotal ? ['SampleBet'] : []) });
const statement = (over: Partial<ClaimsStatement> = {}): ClaimsStatement => ({
   source_app: 'gcash',
   status: 'complete',
   days_covered: 30,
   bet_total_php: 0,
   bet_names: [],
   holder_match: true,
   ...over
});
const evRow = (claim: ClaimId, key: string, value: Record<string, unknown> = {}, source = 'signup'): ClaimsEvidenceRow => ({
   claim,
   key,
   value,
   source
});

const byId = (claims: Claim[]) => Object.fromEntries(claims.map((c) => [c.id, c])) as Record<ClaimId, Claim>;
const get = (input: ClaimsInput, id: ClaimId) => byId(buildClaims(input))[id];
const statuses = (input: ClaimsInput) => Object.fromEntries(buildClaims(input).map((c) => [c.id, c.status]));

const JOB: IntakeAnswers = { work: 'job', band: 'b14' };

describe('the claims list', () => {
   it('empty input: all 14 claims, in order, nothing yet', () => {
      const claims = buildClaims({});
      expect(claims.map((c) => c.id)).toEqual([...CLAIM_IDS]);
      expect(claims).toHaveLength(14);
      for (const c of claims) {
         expect(c.status).toBe('none');
         expect(c.said).toBeNull();
         expect(c.sources).toEqual([]);
         expect(c.flags).toEqual([]);
      }
      expect(
         buildClaims({ answers: null, reads: null, incomeDocs: null, statements: null, evidenceRows: null }).map((c) => c.status)
      ).toEqual(Array(14).fill('none'));
   });
   it('deterministic, and leaves its input alone', () => {
      const input: ClaimsInput = {
         answers: { ...JOB, proof: file('p1'), gcash: file('g1') },
         reads: { proof: read('p1'), gcash: gcashHistory() },
         evidenceRows: [evRow('job_start', 'job_start:band', { band: 'lt4' })]
      };
      const before = JSON.stringify(input);
      expect(buildClaims(input)).toEqual(buildClaims(input));
      expect(JSON.stringify(input)).toBe(before);
   });
   it('database oddities (a null jsonb value, missing lists) do not throw', () => {
      const odd = (claim: ClaimId, key: string) => ({ claim, key, value: null as unknown as Record<string, unknown>, source: 'system' });
      const claims = buildClaims({
         evidenceRows: [
            odd('job_start', 'job_start:band'),
            odd('pay_lands', 'pay_lands:where'),
            odd('business', 'business:type'),
            odd('debts', 'deduct:1'),
            odd('gaming', 'gaming_total'),
            odd('apps', 'apps:recording')
         ],
         statements: [{ ...statement({ bet_total_php: 300 }), bet_names: null as unknown as string[] }],
         proofRequests: [{ status: 'submitted', item_ids: null as unknown as string[], worry: null }]
      });
      const c = byId(claims);
      expect(c.job_start).toMatchObject({ status: 'said', said: null, flags: [] });
      expect(c.pay_lands).toMatchObject({ status: 'shown', said: null });
      expect(c.business).toMatchObject({ status: 'said', said: null });
      expect(c.debts.flags).toEqual(['Debt noted: deduct:1']);
      expect(c.gaming.flags).toEqual([]);
      expect(c.apps).toMatchObject({ status: 'none', flags: [] });
      expect(c.betting.flags).toEqual(['Betting on gcash statement: ₱300']);
   });
});

describe('identity', () => {
   it('checked only when the identity check passed', () => {
      expect(get({ identityVerified: true }, 'identity').status).toBe('checked');
      expect(get({ identityVerified: false }, 'identity').status).toBe('none');
      expect(get({ identityVerified: null }, 'identity').status).toBe('none');
      expect(get({}, 'identity').counts).toBe(true);
   });
});

describe('job', () => {
   it('said → shown → checked', () => {
      expect(get({ answers: { work: 'job' } }, 'job')).toMatchObject({ status: 'said', said: 'I have a job', counts: true });
      expect(get({ answers: { work: 'sell' } }, 'job').status).toBe('said');
      expect(get({ answers: { work: 'family' } }, 'job').status).toBe('said');
      const shown = get(
         { answers: { work: 'job', proof: file('p1') }, reads: { proof: read('p1', { holder_name: 'Maria Santos' }) } },
         'job'
      );
      // an intake proof alone has no match against the account's name: shown, not checked
      expect(shown.status).toBe('shown');
      expect(shown.reads[0].summary).toContain('₱18,000 a month');
      const doc = { doc_type: 'payslip', readable: true, monthly_php: 18_000, holder_match: true, created_at: '2026-11-20T00:00:00Z' };
      expect(get({ answers: { work: 'job' }, incomeDocs: [doc] }, 'job').status).toBe('checked');
      expect(get({ answers: { work: 'job' }, incomeDocs: [{ ...doc, holder_match: null }] }, 'job').status).toBe('shown');
      expect(get({ answers: { work: 'job' }, incomeDocs: [{ ...doc, readable: false }] }, 'job').status).toBe('said');
   });
   it('the newest readable income document decides', () => {
      const old = { doc_type: 'payslip', readable: true, monthly_php: 18_000, holder_match: true, created_at: '2026-10-01T00:00:00Z' };
      const newer = { ...old, holder_match: false, created_at: '2026-11-01T00:00:00Z' };
      expect(get({ incomeDocs: [old, newer] }, 'job').status).toBe('shown');
      expect(get({ incomeDocs: [newer, old] }, 'job').status).toBe('shown');
   });
   it('a read of a file no longer on the answer does not count', () => {
      expect(get({ answers: { work: 'job', proof: file('p2') }, reads: { proof: read('p1') } }, 'job').status).toBe('said');
   });
   it('an unreadable proof does not count', () => {
      expect(
         get(
            { answers: { work: 'job', proof: file('p1') }, reads: { proof: read('p1', { readable: false, status: 'unreadable' }) } },
            'job'
         ).status
      ).toBe('said');
   });
   it('students and people with no work: job, start, pay and where it lands do not count', () => {
      for (const work of ['student', 'none'] as const) {
         const c = byId(buildClaims({ answers: { work } }));
         expect([c.job.counts, c.job_start.counts, c.pay.counts, c.pay_lands.counts]).toEqual([false, false, false, false]);
         expect(c.job.status).toBe('none');
      }
   });
   it('a serious worry on an answered proof request is a flag, not a status', () => {
      const c = get({ answers: { work: 'job' }, proofRequests: [{ status: 'submitted', item_ids: ['work_id'], worry: 'serious' }] }, 'job');
      expect(c.status).toBe('said');
      expect(c.flags).toEqual(['Proof request: the AI is worried']);
      expect(c.sources.some((s) => s.kind === 'proof_request')).toBe(true);
      expect(get({ proofRequests: [{ status: 'open', item_ids: [], worry: 'serious' }] }, 'job').flags).toEqual([]);
      // once the team reviewed the send, the AI's worry no longer counts (as in the Truth funnel)
      const reviewed = get({ proofRequests: [{ status: 'reviewed', item_ids: ['work_id'], worry: 'serious' }] }, 'job');
      expect(reviewed.flags).toEqual([]);
      expect(reviewed.sources).toHaveLength(1);
   });
});

describe('job_start', () => {
   it('none until the row exists, then said', () => {
      expect(get({ answers: JOB }, 'job_start').status).toBe('none');
      expect(get({ answers: JOB, evidenceRows: [evRow('job_start', 'job_start:band', { band: 'gt12' })] }, 'job_start')).toMatchObject({
         status: 'said',
         said: 'More than a year',
         flags: []
      });
   });
   it('under 4 months: a flag, still said, and nothing else changes', () => {
      const base: ClaimsInput = {
         answers: { ...JOB, proof: file('p1'), gcash: file('g1'), rent: { mode: 'pay', amount: 3_000 } },
         reads: { proof: read('p1'), gcash: gcashHistory() },
         identityVerified: true
      };
      const lt4 = { ...base, evidenceRows: [evRow('job_start', 'job_start:band', { band: 'lt4' })] };
      const m4 = { ...base, evidenceRows: [evRow('job_start', 'job_start:band', { band: '4to12' })] };
      const c = get(lt4, 'job_start');
      expect(c.status).toBe('said');
      expect(c.status).not.toBe('off');
      expect(c.flags).toEqual([UNDER_4_MONTHS_FLAG]);
      expect(get(m4, 'job_start').flags).toEqual([]);
      const without = (input: ClaimsInput) => buildClaims(input).filter((x) => x.id !== 'job_start');
      expect(without(lt4)).toEqual(without(m4));
      expect(without(lt4)).toEqual(without(base));
      expect(completeness(buildClaims(lt4))).toEqual(completeness(buildClaims(m4)));
   });
   it('an unknown band is said with no words and no flag', () => {
      expect(get({ evidenceRows: [evRow('job_start', 'job_start:band', { band: 'ages' })] }, 'job_start')).toMatchObject({
         status: 'said',
         said: null,
         flags: []
      });
      expect(get({ evidenceRows: [evRow('job_start', 'job_start:band', { band: 3 })] }, 'job_start').flags).toEqual([]);
   });
});

describe('pay', () => {
   it('said → checked when it adds up, off when it does not', () => {
      expect(get({ answers: JOB }, 'pay')).toMatchObject({ status: 'said', said: '₱14,001 – 20,000' });
      expect(get({ answers: { ...JOB, proof: file('p1') }, reads: { proof: read('p1', { monthly_php: 16_000 }) } }, 'pay').status).toBe(
         'checked'
      );
      const off = get({ answers: { ...JOB, proof: file('p1') }, reads: { proof: read('p1', { monthly_php: 8_000 }) } }, 'pay');
      expect(off.status).toBe('off');
      expect(off.flags[0]).toContain('₱8,000');
   });
   it('a read with no figure is not shown', () => {
      expect(get({ answers: { ...JOB, proof: file('p1') }, reads: { proof: read('p1', { monthly_php: null }) } }, 'pay').status).toBe(
         'said'
      );
   });
   it('a figure with nothing said is shown', () => {
      expect(get({ answers: { work: 'job', proof: file('p1') }, reads: { proof: read('p1') } }, 'pay').status).toBe('shown');
      expect(
         get(
            { incomeDocs: [{ doc_type: 'payslip', readable: true, monthly_php: 15_000, holder_match: null, created_at: '2026-11-01' }] },
            'pay'
         ).status
      ).toBe('shown');
   });
   it('an income document figure is checked against the band too', () => {
      const doc = { doc_type: 'payslip', readable: true, monthly_php: 6_000, holder_match: true, created_at: '2026-11-01' };
      expect(get({ answers: JOB, incomeDocs: [doc] }, 'pay').status).toBe('off');
      expect(get({ answers: JOB, incomeDocs: [{ ...doc, monthly_php: 15_000 }] }, 'pay').status).toBe('checked');
   });
});

describe('pay_lands', () => {
   const lands = (where: string) => evRow('pay_lands', 'pay_lands:where', { where });
   it('said → shown → checked by the matching app', () => {
      expect(get({ evidenceRows: [lands('gcash')] }, 'pay_lands')).toMatchObject({ status: 'said', said: 'GCash' });
      expect(get({ evidenceRows: [lands('gcash')], statements: [statement({ source_app: 'gcash' })] }, 'pay_lands').status).toBe('checked');
      expect(get({ evidenceRows: [lands('gcash')], statements: [statement({ source_app: 'maya' })] }, 'pay_lands').status).toBe('shown');
      expect(
         get({ evidenceRows: [lands('maya')], statements: [statement({ source_app: 'maya', status: 'partial' })] }, 'pay_lands').status
      ).toBe('checked');
      expect(get({ evidenceRows: [lands('bank')], statements: [statement({ source_app: 'bdo' })] }, 'pay_lands').status).toBe('checked');
      expect(get({ evidenceRows: [lands('bank')], statements: [statement({ source_app: 'gcash' })] }, 'pay_lands').status).toBe('shown');
      expect(get({ evidenceRows: [lands('cash')], statements: [statement()] }, 'pay_lands').status).toBe('shown');
   });
   it('an interview history read shows it (no app on it to match)', () => {
      expect(
         get({ answers: { work: 'job', gcash: file('g1') }, reads: { gcash: gcashHistory() }, evidenceRows: [lands('gcash')] }, 'pay_lands')
            .status
      ).toBe('shown');
   });
   it('an open or failed statement step shows nothing', () => {
      expect(
         get(
            { evidenceRows: [lands('gcash')], statements: [statement({ status: 'open' }), statement({ status: 'no_statement' })] },
            'pay_lands'
         ).status
      ).toBe('said');
   });
   it('an unknown place is said with no words', () => {
      expect(get({ evidenceRows: [lands('piggy bank')] }, 'pay_lands')).toMatchObject({ status: 'said', said: null });
   });
});

describe('payday', () => {
   it('said from the payday answer, shown when a read found the paydays', () => {
      expect(get({ answers: { work: 'job', payday: 'd1530' } }, 'payday')).toMatchObject({
         status: 'said',
         said: '15th and 30th',
         counts: true
      });
      expect(
         get(
            {
               answers: { work: 'job', payday: 'd1530', gcash: file('g1') },
               reads: { gcash: { ...gcashHistory(), payday_php: { d1530: 18_000 } } }
            },
            'payday'
         ).status
      ).toBe('shown');
      expect(
         get(
            {
               answers: { work: 'job', proof: file('p1') },
               reads: { proof: read('p1', { pay_halves: { got: ['Nov 1–15'], full: false, need: 'Nov 16–30' } }) }
            },
            'payday'
         ).status
      ).toBe('shown');
      expect(get({ answers: { work: 'job', proof: file('p1') }, reads: { proof: read('p1') } }, 'payday').status).toBe('none');
   });
   it('family money: said from "when", counts only for a job', () => {
      expect(get({ answers: { work: 'family', famwhen: 'd15' } }, 'payday')).toMatchObject({
         status: 'said',
         said: 'Around the 15th',
         counts: false
      });
      expect(get({ answers: { work: 'sell' } }, 'payday').counts).toBe(false);
   });
});

describe('business', () => {
   it('counts only for sellers or a named business; photos show it', () => {
      expect(get({ answers: JOB }, 'business')).toMatchObject({ status: 'none', counts: false });
      expect(get({ answers: { work: 'sell' } }, 'business')).toMatchObject({ status: 'said', counts: true });
      const named = get({ answers: JOB, evidenceRows: [evRow('business', 'business:type', { type: 'food' })] }, 'business');
      expect(named).toMatchObject({ status: 'said', said: 'Food', counts: true });
      const photo = get(
         {
            answers: JOB,
            evidenceRows: [
               evRow('business', 'business:type', { type: 'food' }),
               evRow('business', 'business:photo:0', {
                  photo: 'menu',
                  status: 'read',
                  matches_ask: true,
                  what_it_shows: 'A menu board',
                  numbers: { prices: [60, 80] }
               })
            ]
         },
         'business'
      );
      expect(photo.status).toBe('shown');
      expect(photo.reads[0]).toEqual({ by: 'Photo reader', summary: 'menu · A menu board · prices 60/80' });
      // A photo that was not what the card asked for, or a video, does not show it.
      const notIt = get(
         {
            answers: JOB,
            evidenceRows: [
               evRow('business', 'business:type', { type: 'other' }),
               evRow('business', 'business:photo:0', { photo: 'video', status: 'sent', matches_ask: false, shown_in_call_needed: true })
            ]
         },
         'business'
      );
      expect(notIt.status).toBe('said');
      expect(notIt.reads[0].by).toBe('Video (a person looks)');
      expect(notIt.reads[0].summary).toBe('video · video on file');
   });
   it('the "Something else" video read: what it shows on the team’s card, a person still looks, the status never moves', () => {
      const video = (extra: Record<string, unknown>) =>
         get(
            {
               answers: JOB,
               evidenceRows: [
                  evRow('business', 'business:type', { type: 'other' }),
                  evRow('business', 'business:photo:0', { photo: 'video', status: 'sent', shown_in_call_needed: true, ...extra }, 'system')
               ]
            },
            'business'
         );
      const seen = video({
         ai_read: 'read',
         what_it_shows: 'A man repairing a phone at a small table',
         video_read: {
            shows_work: true,
            work_kind: 'phone repair',
            place: 'shop',
            tools_or_stock_seen: true,
            people_or_customers_seen: false,
            quality: 'ok'
         }
      });
      expect(seen.status).toBe('said');
      expect(seen.reads[0]).toEqual({
         by: 'Video reader (a person looks too)',
         summary: 'video · A man repairing a phone at a small table, phone repair, shop, tools or stock seen'
      });
      expect(video({ ai_read: 'not_ok', video_read: { quality: 'too_dark' } }).reads[0].summary).toBe(
         'video · does not show the work (too_dark)'
      );
      expect(video({ ai_read: 'failed' }).reads[0].summary).toBe('video · video on file (the video read failed)');
   });
   it('a business row with no type, on someone with a job, is said with no words (never "I sell")', () => {
      expect(get({ answers: JOB, evidenceRows: [evRow('business', 'business:type', {})] }, 'business')).toMatchObject({
         status: 'said',
         said: null,
         counts: true
      });
   });
});

describe('business: answers, story checks and photo warnings (team notes only)', () => {
   const FOOD_SELLER: IntakeAnswers = { work: 'sell', sales: 30_000, band: 'b10' };
   it('menu × plates far from the sales they said is a flag; close is a note', () => {
      const rows = (plates: number) => [
         evRow('business', 'business:type', { type: 'food' }),
         evRow('business', 'business:photo:0', {
            photo: 'menu',
            status: 'read',
            matches_ask: true,
            numbers: { prices: [50, 60, 70] },
            warnings: []
         }),
         evRow('business', 'business:ask:plates', { n: plates })
      ];
      const far = get({ answers: FOOD_SELLER, evidenceRows: rows(80) }, 'business');
      // ₱60 × 80 plates × 26 days = ₱124,800 vs said ₱30,000.
      expect(far.flags).toEqual([
         'Menu × plates: about ₱124,800 a month in sales (₱60 a plate × 80 plates × 26 days); said sales a month ₱30,000'
      ]);
      const close = get({ answers: FOOD_SELLER, evidenceRows: rows(20) }, 'business');
      expect(close.flags).toEqual([]);
      expect(close.reads.map((r) => r.summary)).toContain('plates: 20');
      expect(close.reads.find((r) => r.by === 'Story check')?.summary).toContain('₱31,200');
   });
   it('a photo warning, a permit and a photo they could not send', () => {
      const c = get(
         {
            answers: FOOD_SELLER,
            evidenceRows: [
               evRow('business', 'business:type', { type: 'sari' }),
               evRow('business', 'business:photo:1', {
                  photo: 'receipt',
                  status: 'read',
                  matches_ask: true,
                  warnings: ['Photo carries a Midjourney tag (made with an AI image tool)']
               }),
               evRow('business', 'business:permit', { permit: 'barangay' }),
               evRow('business', 'business:call:2', { status: 'skip', shown_in_call_needed: true }),
               evRow('business', 'business:call:cash', { status: 'cant', shown_in_call_needed: true })
            ]
         },
         'business'
      );
      expect(c.flags).toEqual([
         'Photo carries a Midjourney tag (made with an AI image tool)',
         "Business photo 3: says they don't keep one",
         'Business sales notebook: not sent, ask in the call'
      ]);
      expect(c.reads.map((r) => r.summary)).toContain('Permit: Barangay');
   });
   it('the orders figure the server copied shows on the answer', () => {
      const c = get(
         {
            answers: { work: 'sell', sales: 20_000, band: 'b10' },
            evidenceRows: [
               evRow('business', 'business:type', { type: 'online' }),
               evRow('business', 'business:photo:0', {
                  photo: 'dashboard',
                  status: 'read',
                  matches_ask: true,
                  numbers: { orders_total: 18_500 }
               }),
               evRow('business', 'business:ask:keep', { n: 6000, orders_total: 18_500, from_slot: '0' })
            ]
         },
         'business'
      );
      expect(c.reads.map((r) => r.summary)).toContain('keep: 6000 (photo shows ₱18,500 in orders)');
      expect(c.reads.find((r) => r.by === 'Story check')?.summary).toBe(
         'Seller dashboard: ₱18,500 in orders this month; said sales a month ₱20,000'
      );
   });
});

describe('side income, bills, debts, need', () => {
   it('side income is said and never counts', () => {
      const c = get({ answers: { work: 'job', band: 'b10', side: { has: 'yes', from: ['ride'], amount: 3_000 } } }, 'side_income');
      expect(c).toMatchObject({ status: 'said', counts: false });
      expect(c.said).toBe('Delivery or rides · ₱3,000 a month');
      expect(get({ answers: { work: 'job', band: 'b10', side: { has: 'no', from: [], amount: null } } }, 'side_income').status).toBe(
         'none'
      );
   });
   it('bills: said from rent or bills, shown from the bill photo', () => {
      expect(get({ answers: { rent: { mode: 'none', amount: null } } }, 'bills')).toMatchObject({ status: 'said', counts: true });
      expect(get({ answers: { bills: { none: false, amount: 1_500 } } }, 'bills').said).toBe('Bills ₱1,500');
      expect(
         get(
            {
               answers: { bills: { none: true, amount: null }, bill: file('b1') },
               reads: { bill: read('b1', { doc_type: 'bill', amount_due: 1_200 }) }
            },
            'bills'
         ).status
      ).toBe('shown');
   });
   it('debts: said, late and noted debts are flags, never counts', () => {
      const c = get(
         {
            answers: { debts: { has: 'yes', who: ['app'], monthly: 2_000, late: 'yes' } },
            evidenceRows: [evRow('debts', 'deduct:1', { label: 'Salary loan' }), evRow('debts', 'cashin:1', {})]
         },
         'debts'
      );
      expect(c).toMatchObject({ status: 'said', counts: false });
      expect(c.flags).toEqual(['Late on a debt', 'Debt noted: Salary loan', 'Debt noted: cashin:1']);
      expect(get({ answers: { debts: { has: 'no', who: [], monthly: null, late: null } } }, 'debts')).toMatchObject({
         said: 'No debts',
         flags: []
      });
   });
   it('need: said from the purpose answer, never counts', () => {
      expect(get({ answers: { purpose: { v: 'food' } } }, 'need')).toMatchObject({ status: 'said', said: 'Food', counts: false });
      expect(get({ answers: { purpose: { v: 'other', other: 'Fix the roof' } } }, 'need').said).toBe('Fix the roof');
   });
});

describe('betting', () => {
   const withHistory = (betTotal: number): ClaimsInput => ({
      answers: { work: 'job', gcash: file('g1') },
      reads: { gcash: gcashHistory(betTotal) }
   });
   it('a month of history with no betting is checked', () => {
      expect(get(withHistory(0), 'betting')).toMatchObject({ status: 'checked', flags: [], counts: true });
      expect(get({ statements: [statement()] }, 'betting').status).toBe('checked');
   });
   it('betting in the history is off, with the total', () => {
      const c = get(withHistory(2_500), 'betting');
      expect(c.status).toBe('off');
      expect(c.flags[0]).toContain('₱2,500');
   });
   it('photos nobody could check for gambling: shown, not checked, and the line says so', () => {
      const shots = (...oks: Array<boolean | undefined>) =>
         oks.map((ok, i) => ({ path: `u/${i}.jpg`, mime: 'image/jpeg', ...(ok === undefined ? {} : { gambling: { ok } }) }));
      expect(get({ statements: [statement({ files: shots(true, true) })] }, 'betting')).toMatchObject({ status: 'checked', flags: [] });
      expect(get({ statements: [statement({ files: shots(true, false, undefined) })] }, 'betting')).toMatchObject({
         status: 'shown',
         flags: ['2 of 3 photos couldn’t be checked for gambling on gcash statement']
      });
   });
   it('a listed name on a photo is off without an amount; a name only the AI calls betting is only a line', () => {
      const photo = (gambling: { ok: boolean; names?: string[]; ai?: string[] }) => [{ path: 'u/1.jpg', mime: 'image/jpeg', gambling }];
      expect(get({ statements: [statement({ bet_names: ['ArionPlay'], files: photo({ ok: true, names: ['ArionPlay'] }) })] }, 'betting')).toMatchObject({
         status: 'off',
         flags: ['Betting on gcash statement: amount not read (ArionPlay)']
      });
      expect(get({ statements: [statement({ files: photo({ ok: true, ai: ['New Site'] }) })] }, 'betting')).toMatchObject({
         status: 'checked',
         flags: ['May be betting on gcash statement, please look: New Site']
      });
   });
   it('betting on a statement is off, with the names', () => {
      const c = get({ statements: [statement({ bet_total_php: 900, bet_names: ['SampleBet', 'OtherBet'] })] }, 'betting');
      expect(c.status).toBe('off');
      expect(c.flags).toEqual(['Betting on gcash statement: ₱900 (SampleBet, OtherBet)']);
   });
   it('only a partial statement is shown, not checked', () => {
      expect(get({ statements: [statement({ status: 'partial', days_covered: 12 })] }, 'betting').status).toBe('shown');
      expect(get({ statements: [statement({ status: 'complete', days_covered: 12 })] }, 'betting').status).toBe('shown');
   });
   it('a short history read is shown, not checked; a month of it is checked', () => {
      const short = read('g1', { doc_type: 'gcash_history', monthly_php: null, period_days: 10, history: { ...history(), span_days: 10 } });
      expect(get({ answers: { work: 'job', gcash: file('g1') }, reads: { gcash: short } }, 'betting').status).toBe('shown');
      const noHistory = read('g1', { doc_type: 'gcash_history', monthly_php: null, period_days: null });
      expect(get({ answers: { work: 'job', gcash: file('g1') }, reads: { gcash: noHistory } }, 'betting').status).toBe('shown');
      expect(
         get({ answers: { work: 'job', gcash: file('g1') }, reads: { gcash: { ...noHistory, period_days: 30 } } }, 'betting').status
      ).toBe('checked');
   });
   it('an old photo next to a new one is not a month: the days really shown decide', () => {
      const gap = read('g1', { doc_type: 'gcash_history', monthly_php: null, statement: true, period_days: 401, shown_days: 7, history: history() });
      const c = get({ answers: { work: 'job', gcash: file('g1') }, reads: { gcash: gap } }, 'betting');
      expect(c.status).toBe('shown');
      expect(JSON.stringify(c)).not.toContain('a month or more');
      expect(JSON.stringify(c)).toContain('7 days');
   });
   it('no history: nothing yet', () => {
      expect(get({ answers: JOB }, 'betting').status).toBe('none');
      expect(get({ statements: [statement({ status: 'open' })] }, 'betting').status).toBe('none');
   });
});

describe('gaming and apps never touch betting', () => {
   const gamingRows = [evRow('gaming', 'gaming_total', { total_php: 4_000, names: ['Mobile Legends', 'Codashop'] }, 'system')];
   const appsRow = evRow(
      'apps',
      'apps:recording',
      {
         via: 'recording',
         status: 'read',
         quality: 'ok',
         banks_wallets: ['GCash', 'Maya'],
         lending: [],
         betting: ['SampleBet'],
         games: ['Mobile Legends'],
         counts: { banks_wallets: 2, lending: 0, betting: 1, games: 1, other: 14 },
         path: 'tok/intake-apps-1.mp4'
      },
      'system'
   );
   it('gaming is its own informational count', () => {
      const c = get({ evidenceRows: gamingRows }, 'gaming');
      expect(c).toMatchObject({ status: 'shown', counts: false });
      expect(c.flags).toEqual(['Gaming: ₱4,000 (Mobile Legends, Codashop)']);
      expect(get({ evidenceRows: [evRow('gaming', 'games_said', {})] }, 'gaming').status).toBe('said');
   });
   it('gaming rows leave betting exactly as it was', () => {
      for (const base of [{}, { answers: { work: 'job' as const, gcash: file('g1') }, reads: { gcash: gcashHistory() } }]) {
         expect(get({ ...base, evidenceRows: gamingRows }, 'betting')).toEqual(get(base, 'betting'));
      }
   });
   it('the apps recording is shown, betting apps are a flag, and betting is unchanged', () => {
      const c = get({ evidenceRows: [appsRow] }, 'apps');
      expect(c).toMatchObject({ status: 'shown', counts: false });
      expect(c.flags).toEqual(['Betting app on phone: SampleBet']);
      expect(get({ evidenceRows: [appsRow] }, 'betting').status).toBe('none');
      expect(get({ evidenceRows: [evRow('apps', 'apps:recording', { status: 'read', betting: 'SampleBet' })] }, 'apps').flags).toEqual([]);
   });
   it('the apps read: one line per group, games apart from betting, the recording as its source', () => {
      const c = get({ evidenceRows: [appsRow] }, 'apps');
      expect(c.reads).toEqual([
         { by: 'Banks and wallets', summary: '2: GCash, Maya' },
         { by: 'Lending apps', summary: 'none seen' },
         { by: 'Betting apps', summary: '1: SampleBet' },
         { by: 'Games', summary: '1: Mobile Legends' },
         { by: 'Other apps', summary: '14' }
      ]);
      expect(c.sources).toEqual([{ kind: 'video', label: 'Apps screen recording', ref: 'tok/intake-apps-1.mp4' }]);
      expect(c.counts).toBe(false);
   });
   it('left for the call: said, no reads; a recording that could not be read: nothing shown, a flag to ask', () => {
      const call = get({ evidenceRows: [evRow('apps', 'apps:call', { status: 'call', shown_in_call_needed: true })] }, 'apps');
      expect(call).toMatchObject({ status: 'said', said: 'Will show their apps in the call', reads: [], flags: [] });
      const bad = get(
         {
            evidenceRows: [evRow('apps', 'apps:recording', { status: 'not_it', quality: 'looks_edited', betting: ['SampleBet'] }, 'system')]
         },
         'apps'
      );
      expect(bad.status).toBe('none');
      expect(bad.reads).toEqual([]);
      expect(bad.flags).toEqual(['Apps recording looks edited', 'Apps recording could not be read: ask to see the apps in the call']);
      const shots = get(
         {
            evidenceRows: [evRow('apps', 'apps:recording', { via: 'screenshots', status: 'read', paths: ['t/1.jpg', 't/2.jpg'] }, 'system')]
         },
         'apps'
      );
      expect(shots.sources).toEqual([{ kind: 'document', label: 'Apps screenshots', ref: 't/1.jpg' }]);
   });
});

describe('completeness', () => {
   it('counts only claims that count, and off is not shown', () => {
      const input: ClaimsInput = {
         identityVerified: true,
         answers: { ...JOB, proof: file('p1'), gcash: file('g1') },
         reads: { proof: read('p1', { monthly_php: 6_000 }), gcash: gcashHistory() },
         evidenceRows: [evRow('apps', 'apps:recording', { status: 'read' }, 'system'), evRow('gaming', 'g', { total_php: 100 }, 'system')]
      };
      const s = statuses(input);
      expect(s).toMatchObject({
         identity: 'checked',
         job: 'shown',
         pay: 'off',
         pay_lands: 'shown',
         betting: 'checked',
         apps: 'shown',
         gaming: 'shown'
      });
      // counting: identity, job, job_start, pay, pay_lands, payday (job), bills, betting = 8
      // shown or checked among them: identity, job, pay_lands, betting = 4 (pay is off; apps and gaming do not count)
      expect(completeness(buildClaims(input))).toEqual({ shown: 4, total: 8 });
   });
   it('empty input', () => {
      expect(completeness(buildClaims({}))).toEqual({ shown: 0, total: 7 });
      expect(completeness([])).toEqual({ shown: 0, total: 0 });
   });
});

describe('labels', () => {
   it('every claim and status has words', () => {
      for (const id of CLAIM_IDS) {
         expect(CLAIM_TEAM_LABEL[id]).toBeTruthy();
         expect(CLAIM_BORROWER_LABEL[id].en).toBeTruthy();
         expect(CLAIM_BORROWER_LABEL[id].fil).toBeTruthy();
      }
      expect(Object.values(CLAIM_STATUS_LABEL)).toEqual(['Nothing yet', 'Said', 'Shown', 'Checked', 'Doesn’t fit']);
   });
   it('borrower words never say what a borrower must not read', () => {
      const banned = /gambl|betting|score|tier|desperate|lying|loan shark/i;
      for (const id of CLAIM_IDS)
         for (const lang of ['en', 'fil'] as const) expect(CLAIM_BORROWER_LABEL[id][lang], `${id} ${lang}`).not.toMatch(banned);
      expect(CLAIM_BORROWER_LABEL.betting).toEqual({ en: 'A month of history', fil: 'Isang buwang history' });
   });
});

describe('pay: an income document that states it beats a sign-up wallet history', () => {
   const answers = { work: 'job', band: 'b25', proof: file('g1') } as IntakeAnswers;
   const wallet = { proof: read('g1', { doc_type: 'gcash_history', monthly_php: 60 }) };
   const slip = { doc_type: 'payslip', readable: true, monthly_php: 22_000, holder_match: null, created_at: '2026-11-20' };
   const pay = (input: ClaimsInput) => buildClaims(input).find((c) => c.id === 'pay') as Claim;

   it('the payslip is compared, not the wallet', () => {
      expect(pay({ answers, reads: wallet }).status).toBe('off');
      const c = pay({ answers, reads: wallet, incomeDocs: [slip] });
      expect(c.status).toBe('checked');
      expect(c.reads[0].summary).toBe('₱22,000 a month');
   });
   it('part of a month is shown, never checked and never off; a whole month is picked before it', () => {
      const half = { ...slip, monthly_php: null, pay_text: '₱10,000 for 15 days', created_at: '2026-11-30' };
      const c = pay({ answers, reads: wallet, incomeDocs: [half] });
      expect(c).toMatchObject({ status: 'shown', flags: [] });
      expect(c.reads[0].summary).toBe('₱10,000 for 15 days');
      expect(pay({ answers, reads: wallet, incomeDocs: [half, slip] }).status).toBe('checked');
   });
   it('a later history does not beat it, and a sign-up payslip keeps its place', () => {
      const later = { ...slip, doc_type: 'gcash_history', monthly_php: 100, created_at: '2026-12-01' };
      expect(pay({ answers, reads: wallet, incomeDocs: [slip, later] }).status).toBe('checked');
      expect(pay({ answers, reads: wallet, incomeDocs: [later] }).status).toBe('off');
      const own = { proof: read('g1', { monthly_php: 21_000 }) };
      expect(pay({ answers, reads: own, incomeDocs: [{ ...slip, monthly_php: 5_000 }] }).reads[0].summary).toBe('₱21,000 a month');
   });
   it('one half-month payslip from sign-up is not a month', () => {
      const halves = { proof: read('g1', { monthly_php: 10_000, pay_halves: { got: ['Nov 1–15'], full: false, need: 'Nov 16–30' } }) };
      expect(pay({ answers, reads: halves })).toMatchObject({ status: 'shown', flags: [] });
      expect(pay({ answers, reads: halves }).reads[0].summary).toBe('₱10,000 for Nov 1–15');
   });
});
